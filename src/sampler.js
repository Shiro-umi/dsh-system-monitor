/** 原生采样器编译定位与订阅驱动的采样来源。 */
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { FALLBACK_MS, IDLE_STOP_MS, LOCAL_BIN, SAMPLE_MS, SRC, TMP_BIN } from './config.js';
import { fallbackFrame } from './system-info.js';

const execFileAsync = promisify(execFile);
let resolvedBinPath = null;

/**
 * 确保采样器二进制存在且不比源码旧，必要时用 clang 编译。
 * 若插件安装目录只读，自动回退编译到系统临时目录。
 *
 * @returns {Promise<string|null>} 可执行的采样器路径，失败或非 macOS 返回 null。
 */
async function ensureSampler() {
  if (process.platform !== 'darwin' || !existsSync(SRC)) return null;
  const srcMtime = statSync(SRC).mtimeMs;
  if (resolvedBinPath && existsSync(resolvedBinPath) && statSync(resolvedBinPath).mtimeMs >= srcMtime) {
    return resolvedBinPath;
  }
  for (const candidate of [LOCAL_BIN, TMP_BIN]) {
    try {
      if (existsSync(candidate) && statSync(candidate).mtimeMs >= srcMtime) {
        resolvedBinPath = candidate;
        return candidate;
      }
      mkdirSync(dirname(candidate), { recursive: true });
      await execFileAsync(
        'clang',
        ['-O2', SRC, '-framework', 'IOKit', '-framework', 'CoreFoundation', '-o', candidate],
        { timeout: 60000 }
      );
      resolvedBinPath = candidate;
      return candidate;
    } catch {
      // 当前候选路径不可写或 clang 不可用，尝试下一个候选路径。
    }
  }
  return null;
}

/**
 * 管理采样来源：有订阅者才跑，最后一个订阅者走后 5 秒停。
 *
 * @param {Function} onFrame - 每帧回调，参数是一行 JSON 文本。
 * @returns {object} subscribe 返回取消函数，dispose 立即停止。
 */
function createSource(onFrame) {
  let subscribers = 0;
  let child = null;
  let timer = null;
  let stopTimer = null;
  let starting = false;

  const stop = () => {
    if (child !== null) {
      child.kill('SIGTERM');
      child = null;
    }
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const start = async () => {
    if (child !== null || timer !== null || starting) return;
    starting = true;
    const binPath = await ensureSampler();
    starting = false;
    if (subscribers === 0) return;
    if (binPath !== null) {
      const proc = spawn(binPath, [String(SAMPLE_MS)], { stdio: ['ignore', 'pipe', 'ignore'] });
      child = proc;
      let pending = '';
      let gotFrame = false;
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk) => {
        gotFrame = true;
        pending += chunk;
        let index = pending.indexOf('\n');
        while (index >= 0) {
          onFrame(pending.slice(0, index));
          pending = pending.slice(index + 1);
          index = pending.indexOf('\n');
        }
      });
      proc.once('error', () => {
        resolvedBinPath = null;
      });
      proc.once('exit', () => {
        if (child === proc) child = null;
        if (!gotFrame) resolvedBinPath = null;
        if (subscribers > 0) setTimeout(() => void start(), 1000);
      });
      return;
    }
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        onFrame(JSON.stringify(await fallbackFrame()));
      } catch {
        // 单次失败保持上一帧。
      } finally {
        busy = false;
      }
    };
    void tick();
    timer = setInterval(() => void tick(), FALLBACK_MS);
  };

  return {
    subscribe() {
      subscribers += 1;
      if (stopTimer !== null) {
        clearTimeout(stopTimer);
        stopTimer = null;
      }
      void start();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        subscribers -= 1;
        if (subscribers === 0) stopTimer = setTimeout(stop, IDLE_STOP_MS);
      };
    },
    dispose() {
      subscribers = 0;
      if (stopTimer !== null) clearTimeout(stopTimer);
      stop();
    },
  };
}

export { createSource };
