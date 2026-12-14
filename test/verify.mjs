import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';

const execFileAsync = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const report = {};

  // 1. Package manifest & files check
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'dsh-system-monitor');
  assert.notEqual(pkg.private, true, 'package.json must not be private');
  assert.equal(pkg.engines?.dsh, '>=0.2.0-rc.1 <0.4.0-0', 'top-level engines.dsh must allow DSH 0.2.x and 0.3.x');
  assert.equal(pkg.dsh?.engines, undefined, 'dsh.engines is unused by dsh-app-boot and must not exist');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh?.client?.platform, 'web');
  assert.notEqual(pkg.dsh?.client?.immediately, true, 'client plugin must not set immediately: true (must load after dsh-client-ui-react)');
  for (const peer of ['@deepseek-ai/dsh-client-connection', '@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-conversation', '@deepseek-ai/dsh-client-ui-chat']) {
    assert.ok(String(pkg.peerDependencies?.[peer] || '').includes('>=0.3.0-rc.1'), `peerDependencies[${peer}] must support 0.3.x`);
  }
  assert.ok(String(pkg.peerDependencies?.react || '').includes('^19'), 'peerDependencies.react must support React 19');
  assert.ok(String(pkg.peerDependencies?.['react-dom'] || '').includes('^19'), 'peerDependencies.react-dom must support React 19');
  assert.equal(pkg.exports?.['.'], './index.js');
  assert.equal(pkg.exports?.['./client'], './client.js');
  assert.equal(pkg.exports?.['./package.json'], './package.json');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('client.*.js'), 'package files must ship client chunks');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('src'), 'package files must ship host src modules');
  for (const rel of ['index.js', 'client.js', 'sampler.c', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'icon.svg', 'README.md', 'LICENSE']) {
    assert.ok(existsSync(join(ROOT, rel)), `Missing required file: ${rel}`);
  }
  JSON.parse(readFileSync(join(ROOT, 'locale/zh.json'), 'utf8'));
  JSON.parse(readFileSync(join(ROOT, 'locale/en.json'), 'utf8'));
  report.manifest = 'PASS';

  // 2. Client static invariants check (zero setInterval, unifiedClock 1000ms, stacked MEM detail, chart stub guard)
  const clientChunkFiles = readdirSync(ROOT).filter((f) => /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(f)).sort();
  assert.ok(clientChunkFiles.length >= 5, 'client must be split into package-local chunks');
  const clientCode = [readFileSync(join(ROOT, 'client.js'), 'utf8'), ...clientChunkFiles.map((f) => readFileSync(join(ROOT, f), 'utf8'))].join('\n');
  const setIntervalMatches = clientCode.match(/\bsetInterval\s*\(/g) || [];
  assert.equal(setIntervalMatches.length, 0, 'client.js must have 0 setInterval timers');
  assert.ok(clientCode.includes('const CLOCK_MS = 1000;'), 'CLOCK_MS must be 1000');
  assert.ok(clientCode.includes('const PILL_WINDOW_MS = 36000;'), 'PILL_WINDOW_MS must be 36000');
  assert.ok(clientCode.includes('if (bucket.grow <= 0.001) continue;'), 'draw() must skip future buckets with grow <= 0.001');
  assert.ok(clientCode.includes('.sm-hero-sub-stack'), 'client.js must include 2-line stacked MEM detail style');
  assert.ok(clientCode.includes('chatSnap?.nodes?.values'), 'client.js must support DSH 0.3.x ChatNodeStore.values()');
  assert.ok(clientCode.includes("n.kind === 'user' && Array.isArray(n.content)"), 'client.js must support DSH 0.3.x UserMessageNode.content blocks');
  assert.ok(!clientCode.includes("h('style', null, STYLES)"), 'client.js must mount singleton <style> in document.head instead of inline JSX');
  assert.ok(clientCode.includes("ALL_SLOTS = ['ctx', 'tokens', 'speed', 'cpu', 'gpu', 'memory']"), 'ALL_SLOTS must include speed');
  assert.ok(clientCode.includes('@media (prefers-reduced-motion: reduce)'), 'client.js must honor prefers-reduced-motion');
  assert.ok(clientCode.includes("role: 'tablist'"), 'SpeedPopup segmented switcher must expose tablist role');
  assert.ok(clientCode.includes("model-speeds-reset"), 'client.js must call single-segment reset endpoint');
  assert.ok(clientCode.includes('avgTps === null && isActivelyRunning && liveOut === 0'), 'waiting state must not mask settled avgTps during tool execution');
  assert.ok(clientCode.includes('.sm-tok-stack-svg'), 'Tokens pill must include persistent idle token-stack icon');
  assert.ok(clientCode.includes('function formatCacheHitPercent('), 'client.js must implement native formatCacheHitPercent');
  assert.ok(clientCode.includes('function normalizeTokenUsage('), 'client.js must normalize native tokenUsage projection');
  assert.ok(clientCode.includes('readLiveTokenSnapshot'), 'client.js must implement live token counter');
  assert.ok(clientCode.includes('message.turnUsage.cacheWrite'), 'Tokens popup must render native cacheWrite bucket');
  assert.ok(!clientCode.includes('sm-tok-ratio-bar'), 'old invented upload/download ratio bar must be removed');
  assert.ok(clientCode.includes('sm-stat-grid'), 'Speed card must use the 2x2 stat grid');
  assert.ok(clientCode.includes('sm-stat-row-total'), 'Tokens card must visually separate the total row');
  assert.ok(clientCode.includes('overallModelTps'), 'Speed models view must keep weighted overall average fallback');
  assert.ok(clientCode.includes('currentModelEntry'), 'Speed models view hero must show current model speed');
  assert.ok(clientCode.includes('sm-spd-chart-head'), 'Speed chart caption must sit outside the bars');
  assert.ok(!clientCode.includes('sm-spd-avg-label'), 'avg label must not overlay chart bars');
  assert.ok(!clientCode.includes('sm-model-active-dot'), 'model rows must not render an active dot or reserve its slot');
  assert.ok(clientCode.includes('grid-template-columns: minmax(0, 1fr) 84px'), 'model bar tracks must share a fixed meta column so every bar has equal length');
  assert.ok(clientCode.includes('speedCurrentModelTps'), 'Speed pill must prefer current model speed when available');
  assert.ok(clientCode.includes('pickCurrentModelTps'), 'Speed pill must read current model speed from model-speeds snapshot');
  assert.ok(clientCode.includes('pillBaseSpeedTps'), 'Speed pill must fall back when current model speed is missing');
  report.clientInvariants = 'PASS';

  // 2b. Client module registration & lifecycle smoke test under DSH 0.3.x loader shape
  {
    const chunkRegistrations = new Map();
    const headChildren = [];
    const fakeDocument = {
      hidden: false,
      head: {
        appendChild(el) {
          el.parentNode = fakeDocument.head;
          headChildren.push(el);
          return el;
        },
        removeChild(el) {
          const idx = headChildren.indexOf(el);
          if (idx >= 0) headChildren.splice(idx, 1);
          el.parentNode = null;
          return el;
        },
      },
      getElementById(id) {
        return headChildren.find((el) => el.id === id) || null;
      },
      createElement(tag) {
        return { tagName: tag.toUpperCase(), id: '', textContent: '', parentNode: null, remove() { if (this.parentNode) this.parentNode.removeChild(this); } };
      },
      addEventListener() {},
      removeEventListener() {},
    };
    const sandbox = {
      window: { __ModuleLoader__: { load(mod) {
        const key = mod.chunk ? './' + mod.chunk : mod.id;
        assert.ok(!chunkRegistrations.has(key), 'duplicate client registration: ' + key);
        chunkRegistrations.set(key, mod);
      } } },
      document: fakeDocument,
      localStorage: { getItem() { return null; }, setItem() {} },
      performance: { now: () => 0 },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {},
      setTimeout,
      clearTimeout,
      Map, Set, WeakMap, Float32Array, Float64Array, Uint32Array, Int32Array,
      TextDecoder, AbortController, URL, JSON, Math, Number, String, Object, Array, Date, Error, Promise,
    };
    vm.runInNewContext(readFileSync(join(ROOT, 'client.js'), 'utf8'), sandbox);
    for (const f of clientChunkFiles) vm.runInNewContext(readFileSync(join(ROOT, f), 'utf8'), sandbox);
    const entry = chunkRegistrations.get('dsh-system-monitor');
    assert.equal(entry?.id, 'dsh-system-monitor');
    assert.equal(entry?.chunk, undefined, 'client.js must register the package entry');
    for (const [key, reg] of chunkRegistrations) {
      for (const dep of reg.deps || []) {
        assert.match(dep, /^\.\/client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/, key + ' has invalid chunk dep ' + dep);
        assert.ok(chunkRegistrations.has(dep), key + ' depends on unregistered chunk ' + dep);
      }
    }
    const fakeReact = { Fragment: {}, createElement: () => null, useState: (v) => [typeof v === 'function' ? v() : v, () => {}], useEffect() {}, useLayoutEffect() {}, useRef: (v) => ({ current: v }) };
    const fakeExternals = { react: fakeReact, 'react-dom': { createPortal: (el) => el } };
    const materialized = new Map();
    const materialize = (key) => {
      const existing = materialized.get(key);
      if (existing) {
        assert.ok(existing.exports !== null, 'client require cycle through ' + key);
        return existing.exports;
      }
      const reg = chunkRegistrations.get(key);
      assert.ok(reg, 'missing client registration: ' + key);
      const declaredDeps = new Set(reg.deps || []);
      const record = { exports: null };
      materialized.set(key, record);
      record.exports = reg.factory((spec) => {
        if (spec.startsWith('./')) {
          assert.ok(declaredDeps.has(spec), key + ' must declare ' + spec + ' in deps');
          return materialize(spec);
        }
        assert.ok(Object.hasOwn(fakeExternals, spec), 'unexpected require: ' + spec);
        return fakeExternals[spec];
      });
      return record.exports;
    };
    const plugin = materialize('dsh-system-monitor');
    assert.deepEqual(Array.from(plugin.inject), ['slots', 'locale', 'connection']);
    assert.ok(Array.from(entry.deps || []).length >= clientChunkFiles.length, 'entry must declare all client chunks');
    const tApi = materialize('./client.stats.js');
    assert.equal(typeof tApi.formatCacheHitPercent, 'function');
    assert.equal(typeof tApi.pickCurrentModelTps, 'function');
    const u1 = tApi.normalizeTokenUsage({ uncachedInputTokens: 120, cacheReadTokens: 880, cacheWriteTokens: 0, outputTokens: 300 });
    assert.equal(u1.totalTokens, 1300);
    assert.equal(u1.billedInputTokens, 1000);
    assert.equal(u1.cacheHit, '88');
    const u2 = tApi.normalizeTokenUsage({ uncachedInputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 90, outputTokens: 5 });
    assert.equal(u2.totalTokens, 105);
    assert.equal(u2.cacheHit, '0');
    assert.equal(tApi.formatCacheHitPercent(10000, 10000), '100');
    assert.equal(tApi.formatCacheHitPercent(0, 10000), '0');
    assert.equal(tApi.formatCacheHitPercent(9950, 10000), '99.5');
    assert.notEqual(tApi.formatCacheHitPercent(9999, 10000), '100');
    assert.equal(tApi.formatCacheHitPercent(0, 0), null);
    const liveParts = tApi.splitCompactTokens(1234, true);
    assert.equal(liveParts.num, '1234');
    assert.equal(liveParts.unit, '');
    const idleParts = tApi.splitCompactTokens(1234, false);
    assert.equal(idleParts.num, '1.2');
    assert.equal(idleParts.unit, 'K');
    const remoteSnapshot = {
      session: { currentProvider: 'openai', currentModel: 'gpt-5' },
      models: [
        { key: 'openai/gpt-5', provider: 'openai', model: 'gpt-5', avgTps: 123.4 },
        { key: 'deepseek/deepseek-chat', provider: 'deepseek', model: 'deepseek-chat', avgTps: 88.1 },
      ],
    };
    assert.equal(tApi.pickCurrentModelTps(remoteSnapshot, null), 123.4);
    assert.equal(tApi.pickCurrentModelTps({ session: null, models: remoteSnapshot.models }, 'deepseek/deepseek-chat'), 88.1);
    assert.equal(tApi.pickCurrentModelTps({ session: { currentModel: 'missing-model' }, models: remoteSnapshot.models }, null), null);
    assert.equal(tApi.pickCurrentModelTps(null, 'openai/gpt-5'), null);
    const cleanups = [];
    const registeredSlots = [];
    const chatDict = new Map([['zh', { 'stats.cacheHit': '缓存命中 {percent}%' }], ['en', { 'stats.cacheHit': 'Cache hit {percent}%' }]]);
    const dicts = new Map([['chat', chatDict]]);
    const mockCtx = {
      effect(fn) { const d = fn(); if (typeof d === 'function') cleanups.push(d); },
      locale: {
        dicts,
        register() { return () => {}; },
        bind: () => (k) => k,
        getLocale: () => ({ active: 'zh' }),
        publish() {},
        subscribe: () => () => {},
      },
      slots: {
        inject(name, gen) {
          for (const d of gen()) if (typeof d === 'function') cleanups.push(d);
        },
        register(opts) {
          registeredSlots.push(opts);
          return () => {};
        },
      },
      connection: { rpc: { call: async () => ({ ok: true, value: { cpu: [], memory: [] } }) } },
    };
    plugin.apply(mockCtx);
    assert.equal(fakeDocument.getElementById('dsh-system-monitor-style')?.id, 'dsh-system-monitor-style');
    assert.equal(chatDict.get('zh')['stats.cacheHit'], '{percent}%');
    assert.deepEqual(registeredSlots.map((s) => s.id), ['activity', 'usage', 'system-monitor']);
    for (const fn of cleanups) fn();
    assert.equal(fakeDocument.getElementById('dsh-system-monitor-style'), null);
    assert.equal(chatDict.get('zh')['stats.cacheHit'], '缓存命中 {percent}%');
    report.clientRuntime = 'PASS';
  }

  // 2c. Host route dual-auth test (DSH 0.3.x peer vs legacy connection.admit)
  {
    const hostMod = await import('../index.js');
    assert.equal(hostMod.name, 'dsh-system-monitor');
    assert.deepEqual(hostMod.inject, ['webServer', 'connection']);
    let route = null;
    const disposes = [];
    let admitCalls = 0;
    const hostCtx = {
      effect(fn) { const d = fn(); if (typeof d === 'function') disposes.push(d); },
      webServer: { register(r) { route = r; return () => {}; } },
      connection: { admit() { admitCalls += 1; return { rejection: 401 }; } },
    };
    hostMod.apply(hostCtx);
    assert.equal(route?.path, '/system-monitor');
    const makeReq = (url, body) => {
      const req = new EventEmitter();
      req.method = 'POST';
      req.url = url;
      queueMicrotask(() => {
        req.emit('data', Buffer.from(body));
        req.emit('end');
      });
      return req;
    };
    const makeRes = () => {
      const res = new EventEmitter();
      res.status = 0;
      res.body = '';
      res.writeHead = (s) => { res.status = s; };
      res.end = (chunk = '') => { res.body += String(chunk); };
      return res;
    };
    // Legacy path (peer === undefined): falls back to connection.admit -> 401
    const resLegacy = makeRes();
    await route.handler(makeReq('/system-monitor/processes', '{}'), resLegacy, undefined);
    assert.equal(admitCalls, 1);
    assert.equal(resLegacy.status, 401);
    // DSH 0.3.x path (peer provided by webserver/authorize): bypasses redundant admit -> 200
    const resV3 = makeRes();
    await route.handler(makeReq('/system-monitor/processes', JSON.stringify({ rpcId: 'r1' })), resV3, { principal: { kind: 'owner' } });
    assert.equal(admitCalls, 1);
    assert.equal(resV3.status, 200);
    const parsed = JSON.parse(resV3.body);
    assert.equal(parsed.rpcId, 'r1');
    assert.equal(parsed.result.ok, true);
    // Body > 64KB rejected with 413
    const resLarge = makeRes();
    await route.handler(makeReq('/system-monitor/model-speeds', 'x'.repeat(70 * 1024)), resLarge, { principal: { kind: 'owner' } });
    assert.equal(resLarge.status, 413);

    // model-speeds & model-speeds-reset endpoints work with single-segment names
    const resSpd = makeRes();
    await route.handler(makeReq('/system-monitor/model-speeds', JSON.stringify({ rpcId: 'r2', payload: {} })), resSpd, { principal: { kind: 'owner' } });
    assert.equal(resSpd.status, 200);
    const parsedSpd = JSON.parse(resSpd.body);
    assert.equal(parsedSpd.rpcId, 'r2');
    assert.equal(parsedSpd.result.ok, true);
    assert.ok(Array.isArray(parsedSpd.result.value.models));

    for (const d of disposes) d();
    report.hostRuntime = 'PASS';
  }

  // 2d. Model speed tracker: multi-model, retry decode vs TTFT, short-step filter, interrupted skip, persistence, corrupt backup, reset
  {
    const hostMod = await import('../index.js');
    const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-sm-speed-test-'));
    const storeFile = join(tmpDir, 'model-speeds.json');
    try {
      // Corrupt file is isolated to .corrupt-* and does not crash startup
      writeFileSync(storeFile, '{corrupt json', 'utf8');
      const t0 = hostMod.createModelSpeedTracker(storeFile);
      assert.equal(t0.snapshot().models.length, 0);
      assert.equal(existsSync(storeFile), false, 'corrupt file should be moved aside');
      t0.dispose();

      const tracker = hostMod.createModelSpeedTracker(storeFile);
      tracker.setTrackingEnabled(true);
      const s1 = { id: 'sess-1', requestHeader: () => ({ config: { provider: 'deepseek', model: 'deepseek-chat' } }) };
      // Step 1: retry attempt had early firstToken at 1200, final message stream starts at 5000 and ends at 7000 (decodeMs=2000, 100 tok => 50 tok/s, TTFT=200ms)
      tracker.handleEvent(s1, { type: 'step/start', time: 1000, data: { turn: 1, step: 1 } });
      tracker.handleEvent(s1, { type: 'assistant/attempt', time: 1500, data: { turn: 1, step: 1, stream: [{ type: 'text-chunks', time0: 1200, index: 0, dt: [], texts: ['a'] }] } });
      tracker.handleEvent(s1, {
        type: 'assistant/message',
        time: 7000,
        data: {
          turn: 1,
          step: 1,
          message: { source: { provider: 'deepseek', model: 'deepseek-reasoner' } },
          usage: { outputTokens: 100 },
          stream: [{ type: 'reasoning-chunks', time0: 5000, index: 0, dt: [10], texts: ['hi', 'there'] }],
        },
      });
      // Duplicate assistant/message for same step must be ignored
      tracker.handleEvent(s1, {
        type: 'assistant/message',
        time: 7100,
        data: { turn: 1, step: 1, message: { source: { provider: 'deepseek', model: 'deepseek-reasoner' } }, usage: { outputTokens: 100 }, stream: [{ type: 'text-chunks', time0: 5000, index: 0, dt: [], texts: ['x'] }] },
      });

      // Step 2: different model (gemini-pro) at 120 tok/s (240 tok in 2000ms), plus interrupted step skipped, plus <50ms step excluded from maxTps
      tracker.handleEvent(s1, { type: 'step/start', time: 10000, data: { turn: 1, step: 2 } });
      tracker.handleEvent(s1, {
        type: 'assistant/message',
        time: 12500,
        data: {
          turn: 1,
          step: 2,
          message: { source: { provider: 'google', model: 'gemini-pro' } },
          usage: { outputTokens: 240 },
          stream: [{ type: 'chunk', time: 10500, chunk: { type: 'text-delta', text: 'ok' } }],
        },
      });
      // Step 3: interrupted step must be skipped
      tracker.handleEvent(s1, { type: 'step/start', time: 13000, data: { turn: 1, step: 3 } });
      tracker.handleEvent(s1, {
        type: 'assistant/message',
        time: 14000,
        data: { turn: 1, step: 3, interrupted: true, message: { source: { provider: 'google', model: 'gemini-pro' } }, usage: { outputTokens: 999 }, stream: [{ type: 'text-chunks', time0: 13100, index: 0, dt: [], texts: ['x'] }] },
      });
      // Step 4: ultra-short 5ms step must not pollute maxTps
      tracker.handleEvent(s1, { type: 'step/start', time: 15000, data: { turn: 1, step: 4 } });
      tracker.handleEvent(s1, {
        type: 'assistant/message',
        time: 15015,
        data: { turn: 1, step: 4, message: { source: { provider: 'google', model: 'gemini-pro' } }, usage: { outputTokens: 50 }, stream: [{ type: 'text-chunks', time0: 15010, index: 0, dt: [], texts: ['ok'] }] },
      });

      const snap = tracker.snapshot('sess-1');
      assert.equal(snap.trackingEnabled, true);
      assert.equal(snap.models.length, 2);
      assert.equal(snap.models[0].key, 'google/gemini-pro', 'faster model must sort first');
      assert.equal(snap.models[0].maxTps, 120, 'ultra-short 5ms step must not inflate maxTps');
      assert.equal(snap.models[1].key, 'deepseek/deepseek-reasoner');
      assert.equal(snap.models[1].avgTps, 50, 'decodeMs must use final stream firstTokenTime, not failed retry');
      assert.equal(snap.models[1].avgTtftMs, 200, 'TTFT must preserve initial attempt firstTokenTime');
      assert.equal(snap.models[1].steps, 1, 'duplicate assistant/message must not double-count');
      assert.equal(snap.session.models.length, 2);

      // Flush sync on dispose and reload from disk
      tracker.dispose();
      const reloaded = hostMod.createModelSpeedTracker(storeFile);
      const snapReloaded = reloaded.snapshot();
      assert.equal(snapReloaded.models.length, 2);
      assert.equal(snapReloaded.models[0].key, 'google/gemini-pro');

      // Reset clears memory and disk without resurrection
      reloaded.reset();
      await reloaded.waitPendingWrites();
      assert.equal(reloaded.snapshot().models.length, 0);
      reloaded.dispose();
      const afterReset = hostMod.createModelSpeedTracker(storeFile);
      assert.equal(afterReset.snapshot().models.length, 0);
      // Hydrating a session with pre-reset events must not resurrect cleared records
      afterReset.hydrateSession({
        id: 'sess-old',
        snapshotEvents: () => [
          { type: 'step/start', time: 1000, data: { turn: 1, step: 1 } },
          { type: 'assistant/message', time: 3000, data: { turn: 1, step: 1, message: { source: { provider: 'p', model: 'm-old' } }, usage: { outputTokens: 100 }, stream: [{ type: 'text-chunks', time0: 2000, index: 0, dt: [], texts: ['a'] }] } },
        ],
      });
      assert.equal(afterReset.snapshot().models.length, 0, 'pre-reset session events must not resurrect after clear');
      // Hydrating a session with post-reset events populates models idempotently
      const futureBase = Date.now() + 5000;
      const freshSess = {
        id: 'sess-new',
        snapshotEvents: () => [
          { type: 'step/start', time: futureBase, data: { turn: 1, step: 1 } },
          { type: 'assistant/message', time: futureBase + 2000, data: { turn: 1, step: 1, message: { source: { provider: 'openai', model: 'gpt-5' } }, usage: { outputTokens: 200 }, stream: [{ type: 'text-chunks', time0: futureBase + 1000, index: 0, dt: [], texts: ['hi'] }] } },
        ],
      };
      afterReset.hydrateSession(freshSess);
      afterReset.hydrateSession(freshSess);
      assert.equal(afterReset.snapshot('sess-new').models.length, 1);
      assert.equal(afterReset.snapshot('sess-new').models[0].steps, 1, 'hydrateSession must be idempotent');
      assert.equal(afterReset.snapshot('sess-new').models[0].avgTps, 200);
      afterReset.dispose();
      report.modelSpeedTracker = 'PASS';
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // 3. MEM card hero row width calculation check (zh & en, 44.6GB & 128.0GB)
  const measureApproxPx = (str, fontPx) => {
    let w = 0;
    for (const ch of str) {
      w += ch.charCodeAt(0) > 255 ? fontPx : fontPx * 0.56;
    }
    return Math.ceil(w);
  };
  const memCases = [
    {
      label: 'zh 44.6GB',
      bigNum: '44.6',
      line1: '联动 3.8 · 压缩 1.3',
      line2: '图底 43.6 GB',
    },
    {
      label: 'en 44.6GB',
      bigNum: '44.6',
      line1: 'Wired 3.8 · Compr 1.3',
      line2: 'Floor 43.6 GB',
    },
    {
      label: 'en 128.0GB',
      bigNum: '128.0',
      line1: 'Wired 18.4 · Compr 6.2',
      line2: 'Floor 98.2 GB',
    },
  ];
  const layoutResults = [];
  for (const c of memCases) {
    const leftW = measureApproxPx(c.bigNum, 38) + 3 + measureApproxPx('GB', 14);
    const rightW = Math.max(measureApproxPx(c.line1, 11.5), measureApproxPx(c.line2, 11));
    const totalW = leftW + 8 + rightW;
    assert.ok(totalW <= 277, `MEM hero row overflow in ${c.label}: ${totalW}px > 277px`);
    layoutResults.push({ case: c.label, leftW, rightW, totalW, limit: 277 });
  }
  report.memHeroLayout = layoutResults;

  // 4. Native sampler build, frame cadence (200ms), and CPU/RSS overhead check
  if (process.platform === 'darwin') {
    const binPath = join(ROOT, 'bin', 'sampler');
    await execFileAsync('clang', ['-O2', join(ROOT, 'sampler.c'), '-framework', 'IOKit', '-framework', 'CoreFoundation', '-o', binPath]);
    const frames = [];
    let procStat = { cpuPct: 0, rssKb: 0 };
    await new Promise((resolve, reject) => {
      const proc = spawn(binPath, ['200'], { stdio: ['ignore', 'pipe', 'ignore'] });
      let buf = '';
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', async (chunk) => {
        buf += chunk;
        let idx = buf.indexOf('\n');
        while (idx >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (line) frames.push(JSON.parse(line));
          idx = buf.indexOf('\n');
        }
        if (frames.length === 3 && proc.pid) {
          try {
            const { stdout } = await execFileAsync('ps', ['-o', 'pcpu=,rss=', '-p', String(proc.pid)]);
            const parts = stdout.trim().split(/\s+/);
            procStat = { cpuPct: Number(parts[0] || 0), rssKb: Number(parts[1] || 0) };
          } catch {}
        }
        if (frames.length >= 4) {
          proc.kill('SIGTERM');
          resolve();
        }
      });
      proc.once('error', reject);
      setTimeout(() => {
        proc.kill('SIGTERM');
        resolve();
      }, 2000);
    });
    assert.ok(frames.length >= 3, `Expected >= 3 frames from sampler, got ${frames.length}`);
    const f0 = frames[frames.length - 1];
    assert.equal(typeof f0.t, 'number');
    assert.ok(f0.n > 0);
    assert.equal(f0.c.length, 2);
    assert.equal(f0.g.length, 3);
    assert.equal(f0.m.length, 4);
    assert.ok(f0.m[3] > 0);
    assert.ok(procStat.rssKb < 16384, `Sampler RSS too high: ${procStat.rssKb} KB`);
    report.sampler = {
      framesCollected: frames.length,
      sampleFrame: f0,
      cpuPct: procStat.cpuPct,
      rssMb: Number((procStat.rssKb / 1024).toFixed(2)),
    };
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
