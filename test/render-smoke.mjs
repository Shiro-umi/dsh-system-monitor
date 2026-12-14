/**
 * 客户端分包渲染冒烟：用模拟模块加载器和最小 React 运行时直接调用关键组件，
 * 捕获分包后函数体内部的漏引变量或调用期错误。
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const chunkFiles = readdirSync(ROOT).filter((f) => /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(f)).sort();
const headChildren = [];
const fakeDocument = {
  hidden: false, body: {},
  head: { appendChild(el) { el.parentNode = fakeDocument.head; headChildren.push(el); return el; }, removeChild(el) { const i = headChildren.indexOf(el); if (i >= 0) headChildren.splice(i, 1); el.parentNode = null; return el; } },
  getElementById(id) { return headChildren.find((el) => el.id === id) || null; },
  createElement(tag) { return { tagName: tag.toUpperCase(), id: "", textContent: "", parentNode: null, remove() { if (this.parentNode) this.parentNode.removeChild(this); } }; },
  addEventListener() {}, removeEventListener() {},
};
const chunkRegistrations = new Map();
const sandbox = {
  window: { __ModuleLoader__: { load(mod) { const key = mod.chunk ? "./" + mod.chunk : mod.id; chunkRegistrations.set(key, mod); } } },
  document: fakeDocument,
  localStorage: { getItem() { return null; }, setItem() {} },
  performance: { now: () => 0 },
  requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setTimeout, clearTimeout,
  Map, Set, WeakMap, Float32Array, Float64Array, Uint32Array, Int32Array,
  TextDecoder, AbortController, URL, JSON, Math, Number, String, Object, Array, Date, Error, Promise,
};
vm.runInNewContext(readFileSync(ROOT + "/client.js", "utf8"), sandbox);
for (const f of chunkFiles) vm.runInNewContext(readFileSync(ROOT + "/" + f, "utf8"), sandbox);
const FRAG = Symbol("Fragment");
let hookStack = [];
let hookPos = 0;
let stateOverrides = {};
const fakeReact = {
  Fragment: FRAG,
  createElement(type, props, ...children) {
    if (typeof type === "function") {
      const savedStack = hookStack, savedPos = hookPos;
      hookStack = []; hookPos = 0;
      try { return type({ ...(props || {}), children: children.length <= 1 ? children[0] : children }); }
      finally { hookStack = savedStack; hookPos = savedPos; }
    }
    if (type === FRAG) return children;
    return { type, props: props || {}, children };
  },
  useState(init) {
    const i = hookPos++;
    let v = Object.prototype.hasOwnProperty.call(stateOverrides, i) ? stateOverrides[i] : (typeof init === "function" ? init() : init);
    return [v, () => {}];
  },
  useEffect() {}, useLayoutEffect() {},
  useRef(v) { hookPos++; return { current: v }; },
};
const fakeExternals = { react: fakeReact, "react-dom": { createPortal: (el) => el } };
const renderComponent = (fn, props) => {
  const savedStack = hookStack, savedPos = hookPos;
  hookStack = []; hookPos = 0;
  try { return fn(props); }
  finally { hookStack = savedStack; hookPos = savedPos; }
};
const materialized = new Map();
function materialize(key) {
  if (materialized.has(key)) return materialized.get(key);
  const reg = chunkRegistrations.get(key);
  assert.ok(reg, "missing " + key);
  const exp = reg.factory((spec) => {
    if (spec.startsWith("./")) return materialize(spec);
    if (Object.hasOwn(fakeExternals, spec)) return fakeExternals[spec];
    throw new Error("unexpected require " + spec);
  });
  materialized.set(key, exp);
  return exp;
}
const stats = materialize("./client.stats.js");
const dock = materialize("./client.dock.js");
const usage = materialize("./client.usage-cards.js");
const speed = materialize("./client.speed-card.js");
const sys = materialize("./client.system-cards.js");
const session = materialize("./client.session.js");
const compA = materialize("./client.speed-card.js");
const t = (k) => k;
const tChat = (k) => k;
const tConv = (k) => k;
const connection = { rpc: { call: async () => ({ ok: true, value: { cpu: [], memory: [] } }) } };
const baseProps = { t, tChat, tConv, connection, sessionId: "s1", useProjection: () => undefined, useChat: () => undefined, useSession: () => false };
const dockTree = renderComponent(dock.DockEntry, baseProps);
assert.ok(dockTree && typeof dockTree === "object");
const emptyUsage = stats.normalizeTokenUsage({ uncachedInputTokens: 10, cacheReadTokens: 90, cacheWriteTokens: 0, outputTokens: 20 });
const tokTree = renderComponent(usage.TokenTrafficPopup, { usageStats: emptyUsage, streaming: false, direction: "down", t, tChat, getBtnEl: () => null, onClosed: () => {} });
assert.ok(tokTree);
const ctxTree = renderComponent(usage.ContextCachePopup, { ctxPct: 10, usedCtx: 100, winCtx: 1000, hasCtx: true, breakdown: { systemTokens: 20, toolsTokens: 30, messageTokens: 50 }, tConv, coarseCells: [], denseCells: [], getBtnEl: () => null, onClosed: () => {} });
assert.ok(ctxTree);
const speedProps = { sessionId: "s1", connection, avgTps: 100, liveTps: null, waiting: false, peakTps: 120, avgTtftMs: 200, decodeMs: 1000, decodeTokens: 100, stepsCount: 1, recentSteps: [{ t: 1, turn: 1, step: 1, model: "m", provider: "p", tps: 100, tokens: 100, decodeMs: 1000, ttftMs: 200 }], localModels: [], latestModel: "p/m", streaming: false, t, tChat, getBtnEl: () => null, onClosed: () => {} };
const spModels = renderComponent(speed.SpeedPopup, speedProps);
assert.ok(spModels);
stateOverrides = { 0: "session" };
const spSession = renderComponent(speed.SpeedPopup, speedProps);
stateOverrides = {};
assert.ok(spSession);
const cpuTree = renderComponent(sys.Popup, { metric: "cpu", connection, t, getBtnEl: () => null, onClosed: () => {} });
assert.ok(cpuTree);
const metricTree = renderComponent(sys.MetricButton, { metric: "cpu", label: "CPU", hidden: false, btnRef: () => {}, onPointerDown: () => {}, onClick: () => {} });
assert.ok(metricTree);
const lowTree = renderComponent(sys.LowBadge, { t });
assert.equal(lowTree, null);
const modelsSnapshot = {
  trackingEnabled: true,
  updatedAt: 1,
  models: [
    { key: "deepseek/deepseek-flash", provider: "deepseek", model: "deepseek-flash", avgTps: 336, avgTtftMs: 1800, steps: 112, decodeTokens: 33600, decodeMs: 100000, lastUsedAt: 2, recentSteps: [] },
    { key: "minimax/MiniMax-M4", provider: "minimax", model: "MiniMax-M4", avgTps: 108, avgTtftMs: 1200, steps: 38, decodeTokens: 10800, decodeMs: 100000, lastUsedAt: 1, recentSteps: [] },
  ],
  session: { currentModel: "deepseek-flash", currentProvider: "deepseek", models: [], steps: [] },
};
stateOverrides = { 0: "models", 1: modelsSnapshot, 2: false, 3: null, 4: false, 5: false, 6: "", 7: 0 };
const spModelsData = renderComponent(speed.SpeedPopup, speedProps);
assert.ok(spModelsData);
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : (node && typeof node === 'object' ? (node.children || []).map(textOf).join('') : String(node ?? '')));
const collectByClass = (node, cls, out = []) => {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const child of node) collectByClass(child, cls, out); return out; }
  const cn = (node.props && node.props.className) || '';
  if (typeof cn === 'string' && cn.split(/\s+/).includes(cls)) out.push(node);
  for (const child of node.children || []) collectByClass(child, cls, out);
  return out;
};
const heroNums = collectByClass(spModelsData, 'sm-big-num').map(textOf);
assert.ok(heroNums.includes('336'), 'models view hero must show current model speed 336, got ' + heroNums.join(','));
assert.equal(collectByClass(spModelsData, 'sm-model-active-dot').length, 0, 'model rows must not render a dot');
assert.ok(!heroNums.includes('222'), 'models view hero must not show weighted overall speed when current model exists');
stateOverrides = {};
const tokStream = renderComponent(usage.TokenTrafficPopup, { usageStats: stats.normalizeTokenUsage({ uncachedInputTokens: 10, cacheReadTokens: 90, cacheWriteTokens: 5, outputTokens: 20 }), streaming: true, direction: "down", t, tChat, getBtnEl: () => null, onClosed: () => {} });
assert.ok(tokStream);
console.log("RENDER_SMOKE_OK", { chunks: chunkFiles.length, registrations: chunkRegistrations.size, dockRoot: dockTree.type || typeof dockTree, modelsRendered: true });