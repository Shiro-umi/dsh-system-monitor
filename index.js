/**
 * macOS 系统监控插件的宿主端入口。
 *
 * 原生采样器（sampler.c）每 200ms（5Hz）输出一行 CPU、GPU、内存 JSON。宿主端把这些行
 * 原样转成 NDJSON 长流，推给所有订阅的客户端。没有订阅者 5 秒后采样器自动退出。
 *
 * 路由：
 *   POST /system-monitor/stream              NDJSON 流，每行一帧
 *   POST /system-monitor/processes           占用最高的进程（CPU 与内存各 5 个）
 *   POST /system-monitor/model-speeds        按模型聚合的跨会话与单会话吐字速度统计
 *   POST /system-monitor/model-speeds-reset  清空持久化的跨会话模型速度统计
 * 认证复用 connection.admit；新版 DSH 由 webServer 统一鉴权并传入 peer。
 * 实现拆分在 src/ 下的配置、请求、模型追踪、系统信息与采样源模块。
 */
import { CHANNEL } from './src/config.js';
import { readBody } from './src/http-utils.js';
import { createModelSpeedTracker, extractStreamFirstTokenTime } from './src/model-speed-tracker.js';
import { createSource } from './src/sampler.js';
import { collectProcesses } from './src/system-info.js';

export { createModelSpeedTracker, extractStreamFirstTokenTime };
export const name = 'dsh-system-monitor';
export const inject = ['webServer', 'connection'];

/**
 * 插件入口。
 *
 * @param {object} ctx - 宿主端插件上下文。
 */
export function apply(ctx) {
  const speedTracker = createModelSpeedTracker();
  ctx.effect(() => () => speedTracker.dispose(), 'system-monitor: 模型速度落盘');
  if (typeof ctx.on === 'function') {
    ctx.effect(() => {
      speedTracker.setTrackingEnabled(true);
      const offEvent = ctx.on('session/event', (session, event) => {
        try {
          speedTracker.handleEvent(session, event);
        } catch {
          // 单条事件异常不影响宿主会话。
        }
      });
      const offDisposed = ctx.on('session/disposed', (session) => {
        try {
          speedTracker.handleDisposed(session);
        } catch {
          // 忽略清理异常。
        }
      });
      return () => {
        speedTracker.setTrackingEnabled(false);
        if (typeof offEvent === 'function') offEvent();
        if (typeof offDisposed === 'function') offDisposed();
      };
    }, 'system-monitor: 会话速度追踪');
  }

  const clients = new Map();
  const source = createSource((line) => {
    for (const [res, cleanup] of clients) {
      if (res.destroyed || res.writableEnded) {
        cleanup();
        continue;
      }
      if (res.writableLength > 64 * 1024) continue;
      try {
        res.write(line + '\n');
      } catch {
        cleanup();
      }
    }
  });
  ctx.effect(() => () => source.dispose(), 'system-monitor: 采样器');

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: CHANNEL,
    handler: async (req, res, peer) => {
      // DSH >=0.3.0 由 webServer 的 webserver/authorize 统一鉴权并传入 peer；旧版仍回退 connection.admit。
      if (peer === undefined) {
        const admission = ctx.connection.admit(req);
        if ('rejection' in admission) {
          res.writeHead(admission.rejection);
          res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden');
          return;
        }
      }
      const endpoint = new URL(req.url || '/', 'http://localhost').pathname.slice(CHANNEL.length + 1);
      if (req.method !== 'POST') {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      let message;
      try {
        message = JSON.parse((await readBody(req)) || '{}');
      } catch (err) {
        if (err && err.code === 'BODY_TOO_LARGE') {
          res.writeHead(413);
          res.end('body too large');
          return;
        }
        res.writeHead(400);
        res.end('body is not JSON');
        return;
      }
      if (endpoint === 'stream') {
        res.writeHead(200, {
          'content-type': 'application/x-ndjson',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
        });
        res.socket?.setNoDelay(true);
        res.flushHeaders?.();
        const release = source.subscribe();
        let cleaned = false;
        const cleanup = () => {
          if (cleaned) return;
          cleaned = true;
          clients.delete(res);
          release();
        };
        clients.set(res, cleanup);
        res.once('close', cleanup);
        res.once('error', cleanup);
        return;
      }
      if (endpoint === 'processes') {
        try {
          json(res, 200, {
            type: 'server-response',
            rpcId: message.rpcId,
            result: { ok: true, value: await collectProcesses() },
          });
        } catch (error) {
          json(res, 200, {
            type: 'server-response',
            rpcId: message.rpcId,
            result: { ok: false, error: { code: 'system-monitor/ps-failed', message: String(error), details: {} } },
          });
        }
        return;
      }
      if (endpoint === 'model-speeds') {
        const sessionId = typeof message?.payload?.sessionId === 'string' ? message.payload.sessionId : undefined;
        if (sessionId) {
          try {
            const sessionsSvc = typeof ctx.get === 'function' ? ctx.get('sessions') : ctx.sessions;
            const activeSess = sessionsSvc && typeof sessionsSvc.get === 'function' ? sessionsSvc.get(sessionId) : null;
            if (activeSess) speedTracker.hydrateSession(activeSess);
          } catch {
            // 忽略内存会话回放异常。
          }
        }
        json(res, 200, {
          type: 'server-response',
          rpcId: message.rpcId,
          result: { ok: true, value: speedTracker.snapshot(sessionId) },
        });
        return;
      }
      if (endpoint === 'model-speeds-reset') {
        json(res, 200, {
          type: 'server-response',
          rpcId: message.rpcId,
          result: { ok: true, value: speedTracker.reset() },
        });
        return;
      }
      res.writeHead(404);
      res.end('not found');
    },
  }), 'system-monitor: 路由');
}
