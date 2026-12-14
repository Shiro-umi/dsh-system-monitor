window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.dock.js',
  deps: ['./client.runtime.js', './client.morph.js', './client.stats.js', './client.session.js', './client.system-cards.js', './client.usage-cards.js', './client.speed-card.js'],
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useRef } = React;
    const h = React.createElement;
    const { hub } = require('./client.runtime.js');
    const { popupGuard } = require('./client.morph.js');
    const { buildBrickCells, splitCompactTokens, pickCurrentModelTps } = require('./client.stats.js');
    const { liveTokAnim, LiveDataSink, useUnifiedClockSessionView } = require('./client.session.js');
    const { MetricButton, Popup, LowBadge } = require('./client.system-cards.js');
    const { ContextCachePopup, CtxPillButton, TokPillButton, TokenTrafficPopup } = require('./client.usage-cards.js');
    const { SpeedPillButton, SpeedPopup } = require('./client.speed-card.js');
    const SLOT_ORDER_KEY = 'dsh-system-monitor:slot-order-v3';
    const ALL_SLOTS = ['ctx', 'tokens', 'speed', 'cpu', 'gpu', 'memory'];
    const SLOT_GAP = 4;

    function loadSlotOrder() {
      try {
        const raw = localStorage.getItem(SLOT_ORDER_KEY)
          || localStorage.getItem('dsh-system-monitor:slot-order-v2')
          || localStorage.getItem('dsh-system-monitor:slot-order-v1');
        if (!raw) return [...ALL_SLOTS];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((k) => ALL_SLOTS.includes(k));
          for (const k of ALL_SLOTS) {
            if (!valid.includes(k)) {
              if (k === 'tokens') {
                const ctxIdx = valid.indexOf('ctx');
                if (ctxIdx >= 0) valid.splice(ctxIdx + 1, 0, k);
                else valid.push(k);
              } else if (k === 'speed') {
                const tokIdx = valid.indexOf('tokens');
                if (tokIdx >= 0) valid.splice(tokIdx + 1, 0, k);
                else valid.push(k);
              } else {
                valid.push(k);
              }
            }
          }
          if (valid.length === ALL_SLOTS.length) return valid;
        }
      } catch {
        // 忽略存储异常
      }
      return [...ALL_SLOTS];
    }

    function saveSlotOrder(order) {
      try {
        localStorage.setItem(SLOT_ORDER_KEY, JSON.stringify(order));
      } catch {
        // 忽略存储异常
      }
    }

    /**
     * 统一承载 6 个胶囊（ctx, tokens, speed, cpu, gpu, memory）的网格槽位容器：
     * - 支持按住拖动任意胶囊；
     * - 拖放过程中其余槽位上的胶囊自动平滑避让；
     * - 松手后按网格槽位自动吸附落位并持久化顺序。
     */
    function DockEntry(props) {
      const t = props.t;
      const tChat = props.tChat;
      const tConv = props.tConv;

      // 卡片与系统胶囊结构刷新由 unifiedClock (1000ms) 驱动；Tokens 流式数字由 rAF 帧循环直接写 DOM 平滑递增
      const { cur: curView } = useUnifiedClockSessionView();
      const {
        hasUsage,
        usageStats,
        usedCtx,
        winCtx,
        hasCtx,
        ctxPct,
        breakdown,
        direction: tokDirection,
        streaming,
        liveTokenDelta,
        speedAvgTps,
        speedCurrentModelTps,
        speedLiveTps,
        speedWaiting,
        speedPeakTps,
        speedAvgTtftMs,
        speedDecodeMs,
        speedDecodeTokens,
        speedStepsCount,
        speedRecentSteps,
        speedLocalModels,
        speedLatestModel,
      } = curView;

      const pillTokenValue = streaming
        ? (liveTokAnim.initialized ? liveTokAnim.display : (usageStats.totalTokens + (liveTokenDelta || 0)))
        : usageStats.totalTokens;
      const activeTokParts = splitCompactTokens(pillTokenValue, streaming);

      const showCtxPill = hasCtx || hasUsage;
      const showTokPill = usageStats.hasUsage || streaming || (liveTokenDelta || 0) > 0 || hasCtx;
      const showSpeedPill = true;

      const coarseCells = buildBrickCells(ctxPct, breakdown, 15);
      const denseCells = buildBrickCells(ctxPct, breakdown, 100);

      const [order, setOrder] = useState(loadSlotOrder);
      const [open, setOpen] = useState(null);
      const [remoteSpeeds, setRemoteSpeeds] = useState(null);
      const btnRefs = useRef({});
      const suppressClickRef = useRef(false);
      const snapTimerRef = useRef(0);

      useEffect(() => hub.retain(props.connection), [props.connection]);
      useEffect(() => () => clearTimeout(snapTimerRef.current), []);

      // 胶囊默认显示当前模型速度，与分模型卡片同源为首选；拿不到时再回退到本会话模型均速与会话均速。
      useEffect(() => {
        const conn = props.connection;
        if (!conn || !conn.rpc || typeof conn.rpc.call !== 'function') return undefined;
        let cancelled = false;
        conn.rpc.call('/system-monitor', 'model-speeds', props.sessionId ? { sessionId: props.sessionId } : {})
          .then((result) => {
            if (!cancelled && result && result.ok && result.value) setRemoteSpeeds(result.value);
          })
          .catch(() => {});
        return () => { cancelled = true; };
      }, [props.connection, props.sessionId, speedStepsCount]);
      const remoteCurrentModelTps = pickCurrentModelTps(remoteSpeeds, speedLatestModel);
      const pillBaseSpeedTps = remoteCurrentModelTps !== null
        ? remoteCurrentModelTps
        : (speedCurrentModelTps !== null ? speedCurrentModelTps : speedAvgTps);
      const pillSpeedTps = streaming && speedLiveTps !== null ? speedLiveTps : pillBaseSpeedTps;

      const getBtnEl = (k) => btnRefs.current[k] || null;
      const visibleOrder = order.filter((k) => {
        if (k === 'ctx') return showCtxPill;
        if (k === 'tokens') return showTokPill;
        if (k === 'speed') return showSpeedPill;
        return true;
      });

      const startSlotDrag = (dragKey, downEvent) => {
        if (downEvent.button !== 0) return;
        if (popupGuard.activeClose) return;
        const dragEl = btnRefs.current[dragKey];
        if (!dragEl) return;

        clearTimeout(snapTimerRef.current);
        for (const k of visibleOrder) {
          const el = btnRefs.current[k];
          if (el) {
            el.removeAttribute('data-dragging');
            el.removeAttribute('data-dodging');
            el.removeAttribute('data-snapping');
            el.style.transform = '';
          }
        }

        const startX = downEvent.clientX;
        const startY = downEvent.clientY;
        const baseRects = {};
        const widths = {};
        for (const k of visibleOrder) {
          const el = btnRefs.current[k];
          if (!el) return;
          const r = el.getBoundingClientRect();
          baseRects[k] = r;
          widths[k] = r.width;
        }
        const rowLeft = baseRects[visibleOrder[0]].left;
        let previewOrder = [...visibleOrder];
        let dragging = false;

        const computeSlotLefts = (ord) => {
          const map = {};
          let cursor = rowLeft;
          for (const k of ord) {
            map[k] = cursor;
            cursor += widths[k] + SLOT_GAP;
          }
          return map;
        };

        const onMove = (moveEvent) => {
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;
          if (!dragging) {
            if (Math.hypot(dx, dy) < 4) return;
            dragging = true;
            suppressClickRef.current = true;
            dragEl.setAttribute('data-dragging', 'true');
            for (const k of visibleOrder) {
              if (k !== dragKey && btnRefs.current[k]) {
                btnRefs.current[k].setAttribute('data-dodging', 'true');
              }
            }
          }

          const clampedDy = Math.max(-28, Math.min(28, dy * 0.55));
          dragEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${clampedDy.toFixed(1)}px, 0)`;

          const dragCenterX = baseRects[dragKey].left + dx + widths[dragKey] * 0.5;
          const others = previewOrder.filter((k) => k !== dragKey);
          let insertIdx = 0;
          let accX = rowLeft;
          for (let i = 0; i < others.length; i += 1) {
            const ok = others[i];
            const mid = accX + widths[ok] * 0.5;
            if (dragCenterX > mid) {
              insertIdx = i + 1;
              accX += widths[ok] + SLOT_GAP;
            } else {
              break;
            }
          }
          const nextOrder = [...others];
          nextOrder.splice(insertIdx, 0, dragKey);
          previewOrder = nextOrder;

          const slotLefts = computeSlotLefts(previewOrder);
          for (const k of others) {
            const el = btnRefs.current[k];
            if (el) {
              const shiftX = slotLefts[k] - baseRects[k].left;
              el.style.transform = shiftX ? `translate3d(${shiftX.toFixed(1)}px, 0, 0)` : '';
            }
          }
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onUp, true);
          if (!dragging) return;

          const slotLefts = computeSlotLefts(previewOrder);
          const snapX = slotLefts[dragKey] - baseRects[dragKey].left;
          dragEl.removeAttribute('data-dragging');
          dragEl.setAttribute('data-snapping', 'true');
          dragEl.style.transform = `translate3d(${snapX.toFixed(1)}px, 0, 0)`;

          // 保留隐藏槽位原来的相对位置，可见槽位按拖拽后的 previewOrder 顺序依次填回
          const visibleSet = new Set(previewOrder);
          let visCursor = 0;
          const finalOrder = order.map((k) => (visibleSet.has(k) ? previewOrder[visCursor++] : k));
          for (const k of ALL_SLOTS) {
            if (!finalOrder.includes(k)) finalOrder.push(k);
          }

          snapTimerRef.current = setTimeout(() => {
            for (const k of visibleOrder) {
              const el = btnRefs.current[k];
              if (el) {
                el.removeAttribute('data-dodging');
                el.removeAttribute('data-snapping');
                el.style.transform = '';
              }
            }
            setOrder(finalOrder);
            saveSlotOrder(finalOrder);
          }, 300);
        };

        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onUp, true);
      };

      const handlePillClick = (key, event) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          event.stopPropagation();
          event.preventDefault();
          return;
        }
        if (popupGuard.activeClose) {
          event.stopPropagation();
          event.preventDefault();
          return;
        }
        setOpen(key);
      };

      return h('div', { className: 'sm-dock' },
        h(LiveDataSink, { sessionId: props.sessionId, useSession: props.useSession, useProjection: props.useProjection, useChat: props.useChat }),
        visibleOrder.map((key) => {
          if (key === 'ctx') {
            return h(CtxPillButton, {
              key: 'ctx',
              ctxPct,
              coarseCells,
              hidden: open === 'ctx',
              btnRef: (el) => { btnRefs.current.ctx = el; },
              onPointerDown: (e) => startSlotDrag('ctx', e),
              onClick: (e) => handlePillClick('ctx', e),
            });
          }
          if (key === 'tokens') {
            return h(TokPillButton, {
              key: 'tokens',
              direction: tokDirection,
              idle: !streaming,
              num: activeTokParts.num,
              unit: activeTokParts.unit,
              hidden: open === 'tokens',
              btnRef: (el) => { btnRefs.current.tokens = el; },
              onPointerDown: (e) => startSlotDrag('tokens', e),
              onClick: (e) => handlePillClick('tokens', e),
            });
          }
          if (key === 'speed') {
            return h(SpeedPillButton, {
              key: 'speed',
              tps: pillSpeedTps,
              live: streaming && speedLiveTps !== null,
              waiting: speedWaiting,
              hidden: open === 'speed',
              t,
              btnRef: (el) => { btnRefs.current.speed = el; },
              onPointerDown: (e) => startSlotDrag('speed', e),
              onClick: (e) => handlePillClick('speed', e),
            });
          }
          return h(MetricButton, {
            key,
            metric: key,
            label: t(key),
            hidden: open === key,
            btnRef: (el) => { btnRefs.current[key] = el; },
            onPointerDown: (e) => startSlotDrag(key, e),
            onClick: (e) => handlePillClick(key, e),
          });
        }),
        h(LowBadge, { t }),
        open === 'ctx' ? h(ContextCachePopup, {
          ctxPct,
          usedCtx,
          winCtx,
          hasCtx,
          breakdown,
          tConv,
          coarseCells,
          denseCells,
          getBtnEl: () => btnRefs.current.ctx,
          onClosed: () => setOpen(null),
        }) : null,
        open === 'tokens' ? h(TokenTrafficPopup, {
          usageStats,
          direction: tokDirection,
          streaming,
          t,
          tChat,
          getBtnEl: () => btnRefs.current.tokens,
          onClosed: () => setOpen(null),
        }) : null,
        open === 'speed' ? h(SpeedPopup, {
          sessionId: props.sessionId,
          connection: props.connection,
          avgTps: speedAvgTps,
          liveTps: speedLiveTps,
          waiting: speedWaiting,
          peakTps: speedPeakTps,
          avgTtftMs: speedAvgTtftMs,
          decodeMs: speedDecodeMs,
          decodeTokens: speedDecodeTokens,
          stepsCount: speedStepsCount,
          recentSteps: speedRecentSteps,
          localModels: speedLocalModels,
          latestModel: speedLatestModel,
          streaming,
          t,
          tChat,
          getBtnEl: () => btnRefs.current.speed,
          onClosed: () => setOpen(null),
        }) : null,
        open !== null && open !== 'ctx' && open !== 'tokens' && open !== 'speed' ? h(Popup, {
          metric: open,
          connection: props.connection,
          t,
          getBtnEl,
          onClosed: () => setOpen(null),
        }) : null
      );
    }
    return { ALL_SLOTS, loadSlotOrder, saveSlotOrder, DockEntry };
  },
});
