/** 进程查询与无 clang 时的系统数据兜底采集。 */
import { execFile } from 'node:child_process';
import { cpus, freemem, totalmem } from 'node:os';
import { promisify } from 'node:util';
import { GIB, MAX_PROCESSES } from './config.js';

const execFileAsync = promisify(execFile);

/**
 * 解析 ps 输出，取前若干个进程。
 *
 * @param {string} stdout - ps 标准输出。
 * @returns {object[]} 进程数组。
 */
function parseProcesses(stdout) {
  const out = [];
  for (const line of stdout.split('\n').slice(1, 1 + MAX_PROCESSES)) {
    const match = /^\s*(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/.exec(line);
    if (match === null) continue;
    const command = match[4].trim();
    out.push({
      pid: Number(match[1]),
      cpu: Number.parseFloat(match[2]),
      memory: Number.parseFloat(match[3]),
      name: command.slice(command.lastIndexOf('/') + 1),
    });
  }
  return out;
}

/**
 * 取占用 CPU 与内存最高的进程。
 *
 * @returns {Promise<object>} cpu 与 memory 两个数组。
 */
async function collectProcesses() {
  if (process.platform === 'win32') return { cpu: [], memory: [] };
  const ps = (flag) =>
    execFileAsync('ps', ['-Ao', 'pid,pcpu,pmem,comm', flag], { timeout: 4000, maxBuffer: 4 * 1024 * 1024 }).then((r) => r.stdout);
  if (process.platform === 'darwin') {
    const [byCpu, byMemory] = await Promise.all([ps('-r'), ps('-m')]);
    return { cpu: parseProcesses(byCpu), memory: parseProcesses(byMemory) };
  }
  const [byCpu, byMemory] = await Promise.all([ps('--sort=-pcpu'), ps('--sort=-pmem')]);
  return { cpu: parseProcesses(byCpu), memory: parseProcesses(byMemory) };
}

let prevCpuTimes = null;

function nodeOsFallbackFrame() {
  const list = cpus();
  let u = 0;
  let s = 0;
  let idle = 0;
  for (const core of list) {
    u += core.times.user + core.times.nice;
    s += core.times.sys + core.times.irq;
    idle += core.times.idle;
  }
  const total = u + s + idle;
  let userPct = 0;
  let sysPct = 0;
  if (prevCpuTimes && total > prevCpuTimes.total) {
    const dt = total - prevCpuTimes.total;
    userPct = Number(((100 * (u - prevCpuTimes.u)) / dt).toFixed(1));
    sysPct = Number(((100 * (s - prevCpuTimes.s)) / dt).toFixed(1));
  }
  prevCpuTimes = { u, s, total };
  const totG = totalmem() / GIB;
  const usedG = Math.max(0, totG - freemem() / GIB);
  return {
    t: Date.now(),
    n: list.length,
    low: true,
    c: [userPct, sysPct],
    g: [0, 0, 0],
    m: [Number(usedG.toFixed(3)), 0, 0, Number(totG.toFixed(3))],
  };
}

/**
 * 退回方案：在 macOS 无 clang 时用 top 与 ioreg 拼出一帧，非 macOS 退回 node:os。
 *
 * @returns {Promise<object>} 一帧数据，带 low:true。
 */
async function fallbackFrame() {
  if (process.platform !== 'darwin') {
    return nodeOsFallbackFrame();
  }
  try {
    const [top, ioreg, memsize] = await Promise.all([
      execFileAsync('top', ['-l', '1', '-n', '0', '-s', '0'], { timeout: 8000 }).then((r) => r.stdout),
      execFileAsync('ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1', '-w0'], { timeout: 4000 }).then((r) => r.stdout).catch(() => ''),
      execFileAsync('sysctl', ['-n', 'hw.memsize'], { timeout: 2000 }).then((r) => Number(r.stdout.trim())),
    ]);
    const cpu = /CPU usage:\s*([\d.]+)%\s*user,\s*([\d.]+)%\s*sys/.exec(top);
    const mem = /PhysMem:\s*([\d.]+)([GM])\s*used\s*\(([\d.]+)([GM])\s*wired,\s*([\d.]+)([GM])\s*compressor/.exec(top);
    const toG = (v, u) => (u === 'G' ? Number(v) : Number(v) / 1024);
    const pick = (re) => {
      const m = re.exec(ioreg);
      return m === null ? 0 : Number(m[1]);
    };
    return {
      t: Date.now(),
      n: 0,
      low: true,
      c: [cpu ? Number(cpu[1]) : 0, cpu ? Number(cpu[2]) : 0],
      g: [pick(/"Device Utilization %"=(\d+)/), pick(/"Renderer Utilization %"=(\d+)/), pick(/"Tiler Utilization %"=(\d+)/)],
      m: mem ? [toG(mem[1], mem[2]), toG(mem[3], mem[4]), toG(mem[5], mem[6]), memsize / GIB] : [0, 0, 0, memsize / GIB],
    };
  } catch {
    return nodeOsFallbackFrame();
  }
}

export { parseProcesses, collectProcesses, fallbackFrame };
