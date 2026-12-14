window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.session.js',
  deps: ['./client.runtime.js', './client.stats.js'],
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useRef } = React;
    const { unifiedClock } = require('./client.runtime.js');
    const { normalizeTokenUsage, extractCurrentTurnTokenStats, extractSessionSpeedStats, liveSpeedState } = require('./client.stats.js');
    /**
     * 零 DOM 渲染的数据桥：隔离 useChat 与 useProjection 的高频不规则事件推送，
     * 只把最新快照写入 liveBridge 引用，绝不直接触发任何胶囊或大卡片重渲染。
     */

    const liveBridge = {
      sessionId: undefined,
      sessionRunning: undefined,
      usage: undefined,
      pressure: undefined,
      breakdown: undefined,
      sessionStats: undefined,
      chatSnap: undefined,
      primed: false,
    };

    /** Claude Code 风格实时 token 计数器：流式期间每帧平滑追赶目标值，空闲时直接落到原生精确值。 */
    const liveTokAnim = {
      initialized: false,
      display: 0,
      snapRef: null,
      runningRef: null,
      delta: 0,
      running: false,
    };

    function readLiveTokenSnapshot() {
      const snap = liveBridge.chatSnap;
      const sessionRunning = liveBridge.sessionRunning;
      if (liveTokAnim.snapRef !== snap || liveTokAnim.runningRef !== sessionRunning) {
        liveTokAnim.snapRef = snap;
        liveTokAnim.runningRef = sessionRunning;
        if (snap) {
          const tok = extractCurrentTurnTokenStats(snap, 0);
          liveTokAnim.delta = Math.max(0, (tok.downloadTokens || 0) - (tok.settledTurnDown || 0));
          liveTokAnim.running = Boolean(tok.streaming) || Boolean(sessionRunning);
        } else {
          liveTokAnim.delta = 0;
          liveTokAnim.running = Boolean(sessionRunning);
        }
      }
      return { usageStats: normalizeTokenUsage(liveBridge.usage), delta: liveTokAnim.delta, running: liveTokAnim.running };
    }

    function LiveDataSink(props) {
      const { sessionId, useSession, useProjection, useChat } = props;
      const sessionRunning = typeof useSession === 'function' ? Boolean(useSession((s) => s.running)) : undefined;
      const usage = typeof useProjection === 'function' ? useProjection('tokenUsage') : undefined;
      const pressure = typeof useProjection === 'function' ? useProjection('contextPressure') : undefined;
      const breakdown = typeof useProjection === 'function' ? useProjection('contextBreakdown') : undefined;
      const sessionStats = typeof useProjection === 'function' ? useProjection('sessionStats') : undefined;
      const chatSnap = typeof useChat === 'function' ? useChat((s) => s) : undefined;

      const switched = sessionId !== liveBridge.sessionId;
      if (switched) {
        liveBridge.sessionId = sessionId;
        liveBridge.primed = false;
        liveSpeedState.stepKey = null;
        liveSpeedState.firstTokenAt = null;
        liveSpeedState.emaTps = null;
        liveTokAnim.initialized = false;
        liveTokAnim.display = 0;
        liveTokAnim.snapRef = null;
        liveTokAnim.runningRef = null;
        liveTokAnim.delta = 0;
        liveTokAnim.running = false;
      }
      liveBridge.sessionRunning = sessionRunning;
      liveBridge.usage = usage;
      liveBridge.pressure = pressure;
      liveBridge.breakdown = breakdown;
      liveBridge.sessionStats = sessionStats;
      liveBridge.chatSnap = chatSnap;

      useEffect(() => {
        const hasData = usage !== undefined || pressure !== undefined || sessionStats !== undefined || chatSnap !== undefined;
        if (hasData && !liveBridge.primed) {
          liveBridge.primed = true;
          unifiedClock.primeSessionView();
        } else if (switched) {
          unifiedClock.primeSessionView();
        }
      }, [sessionId, sessionRunning, usage, pressure, sessionStats, chatSnap]);

      return null;
    }

    function computeClockedSessionView() {
      const { sessionId, sessionRunning, usage, pressure, breakdown, sessionStats, chatSnap } = liveBridge;
      const usageStats = normalizeTokenUsage(usage);
      const hasUsage = usageStats.hasUsage;

      const usedCtx = pressure?.projectedTokens ?? pressure?.pressureTokens;
      const winCtx = pressure?.contextWindow;
      const hasCtx = usedCtx !== undefined && winCtx !== undefined && winCtx > 0;
      const ctxPct = hasCtx ? Math.min(100, Math.round((usedCtx / winCtx) * 100)) : 0;

      const tokStats = extractCurrentTurnTokenStats(chatSnap, usedCtx);
      const liveDelta = Math.max(0, (tokStats.downloadTokens || 0) - (tokStats.settledTurnDown || 0));
      const liveRunning = Boolean(tokStats.streaming) || Boolean(sessionRunning);
      liveTokAnim.snapRef = chatSnap;
      liveTokAnim.runningRef = sessionRunning;
      liveTokAnim.delta = liveDelta;
      liveTokAnim.running = liveRunning;
      const pillTarget = usageStats.totalTokens + liveDelta;
      if (!liveTokAnim.initialized) {
        liveTokAnim.display = pillTarget;
        liveTokAnim.initialized = true;
      }
      const speedStats = extractSessionSpeedStats(chatSnap, sessionStats, tokStats, sessionId, sessionRunning);
      return {
        usage,
        usageStats,
        pressure,
        breakdown,
        hasUsage,
        usedCtx: usedCtx || 0,
        winCtx: winCtx || 0,
        hasCtx,
        ctxPct,
        liveTokenDelta: liveDelta,
        liveTokenRunning: liveRunning,
        ...tokStats,
        ...speedStats,
      };
    }

    /**
     * 严格只订阅全局唯一的 unifiedClock.subscribeTick，返回当前时钟周期的目标快照 cur 与上一周期起点快照 prev。
     */
    function useUnifiedClockSessionView() {
      const [, setTick] = useState(0);
      if (unifiedClock.sessionView === null) {
        const init = computeClockedSessionView();
        unifiedClock.prevSessionView = init;
        unifiedClock.sessionView = init;
      }
      useEffect(() => unifiedClock.subscribeTick((tickId) => {
        setTick(tickId);
      }), []);
      return {
        cur: unifiedClock.sessionView,
        prev: unifiedClock.prevSessionView || unifiedClock.sessionView,
      };
    }

    unifiedClock.computeSessionView = computeClockedSessionView;
    return { liveBridge, liveTokAnim, readLiveTokenSnapshot, LiveDataSink, computeClockedSessionView, useUnifiedClockSessionView };
  },
});
