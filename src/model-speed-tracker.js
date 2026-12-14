/** 按模型聚合吐字速度并持久化跨会话统计。 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  DEFAULT_SPEED_STORE,
  MODEL_SPEED_FLUSH_MS,
  MIN_STEP_DECODE_MS,
  MAX_RECENT_STEPS,
  MAX_SESSION_STATES,
  SESSION_STATE_TTL_MS,
} from './config.js';

/** 判断单个流式 chunk 是否构成首 token 增量（与 @deepseek-ai/dsh-llm isTokenDelta 同口径）。 */
function isTokenDeltaChunk(chunk) {
  if (!chunk || typeof chunk !== 'object') return false;
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
    return typeof chunk.text === 'string' && chunk.text !== '';
  }
  if (chunk.type === 'tool-call-delta') {
    return (typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '') || chunk.name !== undefined;
  }
  return false;
}

/** 从压缩后的 AssistantStreamRecord[] 提取首个有效 token 到达时间。 */
export function extractStreamFirstTokenTime(stream) {
  if (!Array.isArray(stream)) return null;
  for (const rec of stream) {
    if (!rec || typeof rec !== 'object') continue;
    if (rec.type === 'chunk') {
      if (isTokenDeltaChunk(rec.chunk) && typeof rec.time === 'number' && Number.isFinite(rec.time)) {
        return rec.time;
      }
      continue;
    }
    if (rec.type === 'text-chunks' || rec.type === 'reasoning-chunks') {
      if (typeof rec.time0 !== 'number' || !Number.isFinite(rec.time0) || !Array.isArray(rec.texts)) continue;
      let t = rec.time0;
      const dt = Array.isArray(rec.dt) ? rec.dt : [];
      for (let i = 0; i < rec.texts.length; i += 1) {
        if (i > 0 && typeof dt[i - 1] === 'number' && Number.isFinite(dt[i - 1])) t += dt[i - 1];
        if (typeof rec.texts[i] === 'string' && rec.texts[i] !== '') return t;
      }
      continue;
    }
    if (rec.type === 'tool-call-chunks') {
      if (typeof rec.time0 !== 'number' || !Number.isFinite(rec.time0)) continue;
      if (typeof rec.name === 'string' && rec.name !== '') return rec.time0;
      if (!Array.isArray(rec.args)) continue;
      let t = rec.time0;
      const dt = Array.isArray(rec.dt) ? rec.dt : [];
      for (let i = 0; i < rec.args.length; i += 1) {
        if (i > 0 && typeof dt[i - 1] === 'number' && Number.isFinite(dt[i - 1])) t += dt[i - 1];
        if (typeof rec.args[i] === 'string' && rec.args[i] !== '') return t;
      }
    }
  }
  return null;
}

function normalizeModelIdentity(provider, model) {
  const cleanModel = typeof model === 'string' ? model.trim() : '';
  const cleanProvider = typeof provider === 'string' ? provider.trim() : '';
  if (!cleanModel) return { key: 'unknown', provider: cleanProvider, model: 'unknown' };
  const key = cleanProvider && !cleanModel.startsWith(cleanProvider + '/') ? `${cleanProvider}/${cleanModel}` : cleanModel;
  return { key, provider: cleanProvider, model: cleanModel };
}

function createEmptyBucket(identity) {
  return {
    key: identity.key,
    provider: identity.provider,
    model: identity.model,
    decodeTokens: 0,
    decodeMs: 0,
    ttftMs: 0,
    ttftSteps: 0,
    steps: 0,
    minTps: null,
    maxTps: null,
    lastTps: null,
    lastUsedAt: 0,
    recentSteps: [],
  };
}

function formatBucketView(bucket) {
  const avgTps = bucket.decodeMs > 0 ? Number((bucket.decodeTokens / (bucket.decodeMs / 1000)).toFixed(2)) : 0;
  const avgTtftMs = bucket.ttftSteps > 0 ? Math.round(bucket.ttftMs / bucket.ttftSteps) : null;
  return {
    key: bucket.key,
    provider: bucket.provider,
    model: bucket.model,
    decodeTokens: bucket.decodeTokens,
    decodeMs: bucket.decodeMs,
    avgTps,
    avgTtftMs,
    ttftMs: bucket.ttftMs,
    ttftSteps: bucket.ttftSteps,
    steps: bucket.steps,
    minTps: bucket.minTps,
    maxTps: bucket.maxTps,
    lastTps: bucket.lastTps,
    lastUsedAt: bucket.lastUsedAt,
    recentSteps: bucket.recentSteps.slice(-MAX_RECENT_STEPS),
  };
}

function sanitizeStoredBucket(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.key !== 'string' || !raw.key) return null;
  const decodeTokens = typeof raw.decodeTokens === 'number' && Number.isFinite(raw.decodeTokens) && raw.decodeTokens >= 0 ? raw.decodeTokens : 0;
  const decodeMs = typeof raw.decodeMs === 'number' && Number.isFinite(raw.decodeMs) && raw.decodeMs >= 0 ? raw.decodeMs : 0;
  const steps = typeof raw.steps === 'number' && Number.isFinite(raw.steps) && raw.steps >= 0 ? Math.floor(raw.steps) : 0;
  if (steps === 0 || decodeMs === 0) return null;
  const recentSteps = Array.isArray(raw.recentSteps) ? raw.recentSteps.filter((s) => s && typeof s.tps === 'number' && Number.isFinite(s.tps) && s.tps >= 0).slice(-MAX_RECENT_STEPS) : [];
  return {
    key: raw.key,
    provider: typeof raw.provider === 'string' ? raw.provider : '',
    model: typeof raw.model === 'string' && raw.model ? raw.model : raw.key,
    decodeTokens,
    decodeMs,
    ttftMs: typeof raw.ttftMs === 'number' && Number.isFinite(raw.ttftMs) && raw.ttftMs >= 0 ? raw.ttftMs : 0,
    ttftSteps: typeof raw.ttftSteps === 'number' && Number.isFinite(raw.ttftSteps) && raw.ttftSteps >= 0 ? Math.floor(raw.ttftSteps) : 0,
    steps,
    minTps: typeof raw.minTps === 'number' && Number.isFinite(raw.minTps) ? raw.minTps : null,
    maxTps: typeof raw.maxTps === 'number' && Number.isFinite(raw.maxTps) ? raw.maxTps : null,
    lastTps: typeof raw.lastTps === 'number' && Number.isFinite(raw.lastTps) ? raw.lastTps : null,
    lastUsedAt: typeof raw.lastUsedAt === 'number' && Number.isFinite(raw.lastUsedAt) ? raw.lastUsedAt : 0,
    recentSteps,
  };
}

/**
 * 跨会话与单会话的按模型吐字速度追踪器：
 * - 监听 session/event，以 assistant/message 的 message.source.{provider,model} 为模型主源，O(1) 回退 session.requestHeader；
 * - decodeMs 优先用最终 assistant/message 自身 stream 的首字时间，避免重试退避拉低测速；TTFT 保留首次 attempt；
 * - 持久化采用 writeEpoch + 唯一临时文件原子 rename，dispose 时同步落盘。
 */
export function createModelSpeedTracker(storePath = DEFAULT_SPEED_STORE) {
  const models = new Map();
  const sessionStates = new Map();
  const hydratedSessions = new Set();
  const seenSteps = new Set();
  let updatedAt = 0;
  let resetAt = 0;
  let dirty = false;
  let flushTimer = null;
  let writeEpoch = 0;
  let tmpSeq = 0;
  let writeChain = Promise.resolve();
  let trackingEnabled = false;

  // 启动加载持久化统计，损坏文件自动隔离备份为 .corrupt
  if (storePath && existsSync(storePath)) {
    try {
      const parsed = JSON.parse(readFileSync(storePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.models && typeof parsed.models === 'object') {
        for (const raw of Object.values(parsed.models)) {
          const clean = sanitizeStoredBucket(raw);
          if (clean) models.set(clean.key, clean);
        }
        if (typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)) {
          updatedAt = parsed.updatedAt;
        }
        if (typeof parsed.resetAt === 'number' && Number.isFinite(parsed.resetAt)) {
          resetAt = parsed.resetAt;
        }
        if (Array.isArray(parsed.seenSteps)) {
          for (const k of parsed.seenSteps.slice(-4000)) {
            if (typeof k === 'string' && k) seenSteps.add(k);
          }
        }
      }
    } catch {
      try {
        renameSync(storePath, `${storePath}.corrupt-${Date.now()}`);
      } catch {
        // 忽略隔离失败，保持空状态启动。
      }
    }
  }

  const serializeState = () => JSON.stringify({
    version: 1,
    updatedAt,
    resetAt,
    seenSteps: [...seenSteps].slice(-4000),
    models: Object.fromEntries(models.entries()),
  });

  const flushAsync = (epoch) => {
    if (!storePath) return;
    const payload = serializeState();
    writeChain = writeChain.then(async () => {
      if (epoch !== writeEpoch) return;
      tmpSeq += 1;
      const tmpPath = `${storePath}.${process.pid}.${tmpSeq}.tmp`;
      try {
        await mkdir(dirname(storePath), { recursive: true });
        if (epoch !== writeEpoch) return;
        await writeFile(tmpPath, payload, 'utf8');
        if (epoch !== writeEpoch) {
          await unlink(tmpPath).catch(() => {});
          return;
        }
        await rename(tmpPath, storePath);
        if (epoch === writeEpoch) dirty = false;
      } catch {
        await unlink(tmpPath).catch(() => {});
      }
    });
  };

  const scheduleFlush = () => {
    dirty = true;
    if (!storePath || flushTimer !== null) return;
    const epoch = writeEpoch;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (dirty && epoch === writeEpoch) flushAsync(epoch);
    }, MODEL_SPEED_FLUSH_MS);
  };

  const flushSync = () => {
    if (!storePath || !dirty) return;
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    tmpSeq += 1;
    const tmpPath = `${storePath}.${process.pid}.${tmpSeq}.tmp`;
    try {
      mkdirSync(dirname(storePath), { recursive: true });
      writeFileSync(tmpPath, serializeState(), 'utf8');
      renameSync(tmpPath, storePath);
      dirty = false;
    } catch {
      // 退出时同步落盘失败不抛异常。
    }
  };

  const pruneSessions = (now) => {
    for (const [sid, st] of sessionStates) {
      if (now - st.updatedAt > SESSION_STATE_TTL_MS) sessionStates.delete(sid);
    }
    while (sessionStates.size > MAX_SESSION_STATES) {
      const oldest = sessionStates.keys().next().value;
      if (oldest === undefined) break;
      sessionStates.delete(oldest);
    }
  };

  const getSessionState = (sid, now) => {
    let st = sessionStates.get(sid);
    if (!st) {
      st = {
        provider: '',
        model: '',
        openStep: null,
        models: new Map(),
        steps: [],
        updatedAt: now,
      };
      sessionStates.set(sid, st);
      if (sessionStates.size > MAX_SESSION_STATES) pruneSessions(now);
    } else {
      st.updatedAt = now;
    }
    return st;
  };

  const recordStepToBucket = (map, identity, sample) => {
    let bucket = map.get(identity.key);
    if (!bucket) {
      bucket = createEmptyBucket(identity);
      map.set(identity.key, bucket);
    }
    bucket.decodeTokens += sample.outputTokens;
    bucket.decodeMs += sample.decodeMs;
    bucket.steps += 1;
    if (sample.ttftMs !== null) {
      bucket.ttftMs += sample.ttftMs;
      bucket.ttftSteps += 1;
    }
    if (sample.tps !== null) {
      bucket.minTps = bucket.minTps === null ? sample.tps : Math.min(bucket.minTps, sample.tps);
      bucket.maxTps = bucket.maxTps === null ? sample.tps : Math.max(bucket.maxTps, sample.tps);
      bucket.lastTps = sample.tps;
      bucket.recentSteps.push({
        t: sample.time,
        tps: sample.tps,
        tokens: sample.outputTokens,
        decodeMs: sample.decodeMs,
        ttftMs: sample.ttftMs,
      });
      if (bucket.recentSteps.length > MAX_RECENT_STEPS) {
        bucket.recentSteps.splice(0, bucket.recentSteps.length - MAX_RECENT_STEPS);
      }
    }
    bucket.lastUsedAt = sample.time;
  };

  const handleEvent = (session, event) => {
    if (!event || typeof event !== 'object') return;
    const sid = typeof session === 'string' ? session : (session?.id || '');
    if (!sid) return;
    const now = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : Date.now();
    const st = getSessionState(sid, now);
    const data = event.data;
    if (event.type === 'request/header') {
      const cfg = data?.header?.config;
      if (cfg && typeof cfg.model === 'string' && cfg.model) {
        st.provider = typeof cfg.provider === 'string' ? cfg.provider : '';
        st.model = cfg.model;
      }
      return;
    }
    if (event.type === 'step/start') {
      if (typeof data?.turn === 'number' && typeof data?.step === 'number') {
        st.openStep = {
          turn: data.turn,
          step: data.step,
          startTime: now,
          firstTokenTime: null,
        };
      }
      return;
    }
    if (event.type === 'assistant/attempt') {
      const open = st.openStep;
      if (!open || open.turn !== data?.turn || open.step !== data?.step) return;
      if (open.firstTokenTime !== null) return;
      const first = extractStreamFirstTokenTime(data?.stream);
      if (first !== null) open.firstTokenTime = first;
      return;
    }
    if (event.type === 'assistant/message') {
      const open = st.openStep;
      if (!open || open.turn !== data?.turn || open.step !== data?.step) return;
      // 每步只结算一次，立即关闭 openStep 避免重复事件串步
      st.openStep = null;
      if (data?.interrupted === true) return;
      if (resetAt > 0 && now <= resetAt) return;
      const stepKey = `${sid}:${data.turn}:${data.step}`;
      if (seenSteps.has(stepKey)) return;
      seenSteps.add(stepKey);
      if (seenSteps.size > 5000) {
        const oldestKey = seenSteps.values().next().value;
        if (oldestKey !== undefined) seenSteps.delete(oldestKey);
      }
      const usage = data?.usage;
      const outputTokens = typeof usage?.outputTokens === 'number' && Number.isFinite(usage.outputTokens) && usage.outputTokens > 0
        ? usage.outputTokens
        : null;
      if (outputTokens === null) return;
      const streamFirst = extractStreamFirstTokenTime(data?.stream);
      const ttftAnchor = open.firstTokenTime ?? streamFirst;
      const decodeAnchor = streamFirst ?? open.firstTokenTime;
      if (decodeAnchor === null) return;
      const decodeMs = Math.max(0, now - decodeAnchor);
      if (decodeMs <= 0) return;
      const ttftMs = ttftAnchor !== null ? Math.max(0, ttftAnchor - open.startTime) : null;
      const msgSource = data?.message?.source;
      const hdrCfg = typeof session?.requestHeader === 'function' ? session.requestHeader()?.config : undefined;
      const provider = msgSource?.provider || hdrCfg?.provider || st.provider || '';
      const model = msgSource?.model || hdrCfg?.model || st.model || '';
      const identity = normalizeModelIdentity(provider, model);
      st.provider = identity.provider;
      st.model = identity.model;
      // 极短步 (<50ms) 不污染单步极值与走势柱图，仍计入加权总量
      const tps = decodeMs >= MIN_STEP_DECODE_MS ? Number((outputTokens / (decodeMs / 1000)).toFixed(2)) : null;
      const sample = { time: now, outputTokens, decodeMs, ttftMs, tps };
      recordStepToBucket(models, identity, sample);
      recordStepToBucket(st.models, identity, sample);
      if (tps !== null) {
        st.steps.push({
          t: now,
          turn: data.turn,
          step: data.step,
          model: identity.model,
          provider: identity.provider,
          key: identity.key,
          tps,
          tokens: outputTokens,
          decodeMs,
          ttftMs,
        });
        if (st.steps.length > MAX_RECENT_STEPS) {
          st.steps.splice(0, st.steps.length - MAX_RECENT_STEPS);
        }
      }
      updatedAt = now;
      scheduleFlush();
      return;
    }
    if (event.type === 'step/end') {
      st.openStep = null;
    }
  };

  const handleDisposed = (session) => {
    const sid = typeof session === 'string' ? session : session?.id;
    if (sid) {
      sessionStates.delete(sid);
      hydratedSessions.delete(sid);
    }
  };

  /** 对已打开但重启前产生的内存会话做一次幂等回放，跳过 resetAt 之前和已入账的步骤。 */
  const hydrateSession = (session) => {
    const sid = session?.id;
    if (typeof sid !== 'string' || !sid || hydratedSessions.has(sid)) return;
    hydratedSessions.add(sid);
    if (typeof session.snapshotEvents !== 'function') return;
    let events;
    try {
      events = session.snapshotEvents();
    } catch {
      return;
    }
    if (!Array.isArray(events) || events.length === 0) return;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.type === 'request/header' || ev.type === 'step/start' || ev.type === 'assistant/attempt' || ev.type === 'assistant/message' || ev.type === 'step/end') {
        handleEvent(session, ev);
      }
    }
  };

  const snapshot = (sessionId) => {
    const list = [...models.values()]
      .map(formatBucketView)
      .sort((a, b) => (b.avgTps - a.avgTps) || (b.lastUsedAt - a.lastUsedAt));
    let sessionView = null;
    if (typeof sessionId === 'string' && sessionId && sessionStates.has(sessionId)) {
      const st = sessionStates.get(sessionId);
      sessionView = {
        currentModel: st.model || null,
        currentProvider: st.provider || null,
        models: [...st.models.values()]
          .map(formatBucketView)
          .sort((a, b) => (b.avgTps - a.avgTps) || (b.lastUsedAt - a.lastUsedAt)),
        steps: st.steps.slice(-MAX_RECENT_STEPS),
      };
    }
    return {
      trackingEnabled,
      updatedAt,
      models: list,
      session: sessionView,
    };
  };

  const reset = () => {
    models.clear();
    seenSteps.clear();
    for (const st of sessionStates.values()) {
      st.models.clear();
      st.steps.length = 0;
    }
    const now = Date.now();
    updatedAt = now;
    resetAt = now;
    writeEpoch += 1;
    if (flushTimer !== null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    dirty = true;
    flushAsync(writeEpoch);
    return { updatedAt };
  };

  return {
    setTrackingEnabled(enabled) { trackingEnabled = Boolean(enabled); },
    handleEvent,
    handleDisposed,
    hydrateSession,
    snapshot,
    reset,
    flushSync,
    waitPendingWrites: () => writeChain,
    dispose() { flushSync(); sessionStates.clear(); },
  };
}
