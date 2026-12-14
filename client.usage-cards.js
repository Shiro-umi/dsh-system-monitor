window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.usage-cards.js',
  deps: ['./client.runtime.js', './client.morph.js', './client.session.js', './client.stats.js'],
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const { useState, useEffect, useRef } = React;
    const h = React.createElement;
    const { unifiedClock } = require('./client.runtime.js');
    const { useUnifiedMorph, useSmoothPillWidth } = require('./client.morph.js');
    const { liveTokAnim, readLiveTokenSnapshot } = require('./client.session.js');
    const { formatCompactTokens, formatExactNum, splitCompactTokens } = require('./client.stats.js');
    function ContextCachePopup(props) {
      const { ctxPct, usedCtx, winCtx, hasCtx, breakdown, tConv, coarseCells, denseCells, getBtnEl, onClosed } = props;

      const { popupRef, clipRef, echoRef, bodyRef, triggerClose } = useUnifiedMorph({
        activeKey: 'ctx',
        getBtnEl: () => getBtnEl(),
        onClosed,
        deps: [ctxPct, usedCtx],
      });

      const bdTotal = breakdown ? (breakdown.systemTokens + breakdown.toolsTokens + breakdown.messageTokens) : 0;
      const rows = hasCtx && breakdown && bdTotal > 0 ? [
        { key: 'sys', cls: 'sm-brick-sys', label: tConv('context.system'), tokens: breakdown.systemTokens, pct: Math.round((breakdown.systemTokens / winCtx) * 100) },
        { key: 'tools', cls: 'sm-brick-tools', label: tConv('context.tools'), tokens: breakdown.toolsTokens, pct: Math.round((breakdown.toolsTokens / winCtx) * 100) },
        { key: 'msg', cls: 'sm-brick-msg', label: tConv('context.messages'), tokens: breakdown.messageTokens, pct: Math.round((breakdown.messageTokens / winCtx) * 100) },
      ] : [];

      const popupEl = h('div', {
        ref: popupRef,
        className: 'sm-popup',
        role: 'dialog',
        'aria-modal': false,
        'aria-label': 'Context',
        onClick: (e) => e.stopPropagation(),
      },
        h('div', { ref: clipRef, className: 'sm-popup-clip' },
          h('div', { ref: echoRef, className: 'sm-pill-echo sm-pill-echo-ctx', 'aria-hidden': true },
            h('span', { className: 'sm-brick-grid' },
              coarseCells.map((cls, idx) => h('span', { key: idx, className: cls }))
            ),
            h('span', { className: 'sm-ctx-pct' },
              String(ctxPct),
              h('span', { className: 'sm-ctx-unit' }, '%')
            )
          ),
          h('div', { ref: bodyRef, className: 'sm-popup-body' },
            h('div', { className: 'sm-head-row' },
              h('span', { className: 'sm-title' }, 'Context'),
              h('button', { className: 'sm-close', type: 'button', onClick: triggerClose, 'aria-label': 'Close' }, '×')
            ),
            h('div', { className: 'sm-hero-row' },
              h('div', { className: 'sm-big' },
                h('span', { className: 'sm-big-num' }, String(ctxPct)),
                h('span', { className: 'sm-big-unit' }, '%')
              ),
              hasCtx ? h('span', { className: 'sm-hero-sub' }, `~${formatCompactTokens(usedCtx)} / ${formatCompactTokens(winCtx)}`) : null
            ),
            h('div', { className: 'sm-bricks-dense', 'aria-hidden': true },
              denseCells.map((cls, idx) => h('span', { key: idx, className: cls }))
            ),
            rows.length > 0 ? h('dl', { className: 'sm-merged-dl' },
              rows.map((r) => h(React.Fragment, { key: r.key },
                h('dt', null, h('span', { className: 'sm-merged-dot ' + r.cls }), r.label),
                h('dd', null,
                  '~' + formatCompactTokens(r.tokens),
                  h('span', { className: 'sm-merged-pct-sub' }, r.pct + '%')
                )
              ))
            ) : null,
            null
          )
        )
      );

      return ReactDOM.createPortal(popupEl, document.body);
    }

    function RotatingArrow(props) {
      const collapse = Boolean(props.idle && props.hideWhenIdle);
      return h('span', {
        ref: props.wrapRef,
        className: 'sm-tok-arrow-wrap',
        'data-idle': props.idle ? 'true' : 'false',
        'data-collapse': collapse ? 'true' : 'false',
        'aria-hidden': true,
      },
        props.hideWhenIdle ? null : h('svg', {
          viewBox: '0 0 12 12',
          className: 'sm-tok-stack-svg',
        },
          h('ellipse', {
            cx: '6', cy: '3.1', rx: '3.7', ry: '1.55',
            fill: 'none', stroke: 'currentColor', strokeWidth: '1.2',
          }),
          h('path', {
            d: 'M2.3 6c0 .86 1.66 1.55 3.7 1.55S9.7 6.86 9.7 6M2.3 3.1v5.8c0 .86 1.66 1.55 3.7 1.55s3.7-.69 3.7-1.55V3.1',
            fill: 'none', stroke: 'currentColor', strokeWidth: '1.2',
            strokeLinecap: 'round', strokeLinejoin: 'round',
          })
        ),
        h('svg', {
          ref: props.arrowRef,
          viewBox: '0 0 12 12',
          className: 'sm-tok-arrow-svg',
          'data-dir': props.direction,
        },
          h('path', {
            d: 'M6 9.75V2.25M6 2.25L2.75 5.5M6 2.25L9.25 5.5',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: '1.5',
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          })
        )
      );
    }

    /**
     * Token 用量详情浮窗：严格对齐 DSH 原生 tokenUsage 投影。
     * 四个互斥计费桶（未缓存输入、缓存读取、缓存写入、输出）之和等于总计，缓存命中率按原生整数四舍五入且部分命中不虚报 100%。
     */

    function TokenTrafficPopup(props) {
      const { usageStats, streaming, direction, t, tChat, getBtnEl, onClosed } = props;

      const { popupRef, clipRef, echoRef, bodyRef, triggerClose } = useUnifiedMorph({
        activeKey: 'tokens',
        getBtnEl: () => getBtnEl(),
        onClosed,
        deps: [
          usageStats.totalTokens,
          usageStats.uncachedInputTokens,
          usageStats.cacheReadTokens,
          usageStats.cacheWriteTokens,
          usageStats.outputTokens,
          streaming,
        ],
      });

      const sepChar = tChat('number.groupSeparator') === 'number.groupSeparator' ? ',' : tChat('number.groupSeparator');
      const fmtExact = (v) => tChat('message.turnUsage.count', { count: formatExactNum(v, sepChar) });
      const totalParts = splitCompactTokens(usageStats.totalTokens, false);
      const echoParts = splitCompactTokens(liveTokAnim.initialized ? liveTokAnim.display : usageStats.totalTokens, streaming);
      const cacheHit = usageStats.cacheHit;

      const popupEl = h('div', {
        ref: popupRef,
        className: 'sm-popup',
        role: 'dialog',
        'aria-modal': false,
        'aria-label': 'Tokens',
        onClick: (e) => e.stopPropagation(),
      },
        h('div', { ref: clipRef, className: 'sm-popup-clip' },
          h('div', { ref: echoRef, className: 'sm-pill-echo sm-pill-echo-tok', 'aria-hidden': true },
            h(RotatingArrow, { direction, idle: !streaming }),
            h('span', { className: 'sm-tok-reading' },
              h('span', { className: 'sm-tok-num' }, echoParts.num),
              echoParts.unit ? h('span', { className: 'sm-tok-unit' }, echoParts.unit) : null
            )
          ),
          h('div', { ref: bodyRef, className: 'sm-popup-body' },
            h('div', { className: 'sm-head-row sm-head-row-tok' },
              h('span', { className: 'sm-title' }, 'Tokens'),
              h('button', { className: 'sm-close', type: 'button', onClick: triggerClose, 'aria-label': t('close') }, '×')
            ),
            h('div', { className: 'sm-hero-row', 'data-stacked': 'true' },
              h('div', { className: 'sm-big', style: { display: 'inline-flex', alignItems: 'baseline', gap: streaming ? '6px' : '0px' } },
                h('span', { style: { display: 'inline-flex', alignSelf: 'center' } },
                  h(RotatingArrow, { direction, idle: !streaming, hideWhenIdle: true })
                ),
                h('span', { className: 'sm-big-num' }, totalParts.num),
                h('span', { className: 'sm-big-unit' }, totalParts.unit || 'tok')
              ),
              h('div', { className: 'sm-hero-sub-stack' },
                cacheHit !== null ? h('span', { className: 'sm-hero-sub-primary' }, `${tChat('message.turnUsage.cacheHit')} ${cacheHit}%`) : null,
                h('span', { className: 'sm-hero-sub-secondary' }, fmtExact(usageStats.totalTokens))
              )
            ),
            h('div', { className: 'sm-card-section' },
              h('dl', { className: 'sm-stat-dl' },
                h('div', { className: 'sm-stat-row' },
                  h('dt', null, tChat('message.turnUsage.input')),
                  h('dd', null, fmtExact(usageStats.uncachedInputTokens))
                ),
                h('div', { className: 'sm-stat-row' },
                  h('dt', null, tChat('message.turnUsage.cacheRead')),
                  h('dd', null, fmtExact(usageStats.cacheReadTokens))
                ),
                usageStats.cacheWriteTokens !== 0 ? h('div', { className: 'sm-stat-row' },
                  h('dt', null, tChat('message.turnUsage.cacheWrite')),
                  h('dd', null, fmtExact(usageStats.cacheWriteTokens))
                ) : null,
                h('div', { className: 'sm-stat-row sm-stat-row-split' },
                  h('dt', null, tChat('message.turnUsage.output')),
                  h('dd', null, fmtExact(usageStats.outputTokens))
                ),
                h('div', { className: 'sm-stat-row sm-stat-row-total' },
                  h('dt', null, t('total')),
                  h('dd', null, fmtExact(usageStats.totalTokens))
                )
              )
            )
          )
        )
      );

      return ReactDOM.createPortal(popupEl, document.body);
    }

    function CtxPillButton(props) {
      const { setBtnRef, textElRef } = useSmoothPillWidth(props.btnRef, 41, [props.ctxPct]);
      return h('button', {
        ref: setBtnRef,
        type: 'button',
        className: 'sm-ctx-pill' + (props.hidden ? ' sm-ctx-pill-hidden' : ''),
        'aria-haspopup': 'dialog',
        'aria-expanded': props.hidden,
        onPointerDown: props.onPointerDown,
        onClick: props.onClick,
      },
        h('span', { className: 'sm-pill-inner', style: { gap: '6px', padding: '0 7px' } },
          h('span', { className: 'sm-brick-grid', 'aria-hidden': true },
            props.coarseCells.map((cls, idx) => h('span', { key: idx, className: cls }))
          ),
          h('span', { ref: textElRef, className: 'sm-ctx-pct' },
            String(props.ctxPct),
            h('span', { className: 'sm-ctx-unit' }, '%')
          )
        )
      );
    }

    function TokPillButton(props) {
      const extraW = 31.5;
      const { setBtnRef, textElRef, syncWidth } = useSmoothPillWidth(props.btnRef, extraW, [props.num, props.unit, props.idle]);
      const btnNodeRef = useRef(null);
      const numElRef = useRef(null);
      const unitElRef = useRef(null);
      const syncWidthRef = useRef(syncWidth);
      syncWidthRef.current = syncWidth;
      const liveRef = useRef({ lastNum: null, lastUnit: null, lastTs: 0 });
      const setCombinedRef = (el) => {
        btnNodeRef.current = el;
        setBtnRef(el);
      };

      useEffect(() => {
        const state = liveRef.current;
        return unifiedClock.subscribeTween(() => {
          const now = performance.now();
          const dt = state.lastTs > 0 ? Math.min(0.1, (now - state.lastTs) / 1000) : 0.016;
          state.lastTs = now;
          const snap = readLiveTokenSnapshot();
          const target = snap.usageStats.totalTokens + (snap.running ? snap.delta : 0);
          if (!liveTokAnim.initialized) {
            liveTokAnim.display = target;
            liveTokAnim.initialized = true;
          } else if (snap.running) {
            const diff = target - liveTokAnim.display;
            if (Math.abs(diff) < 0.4) liveTokAnim.display = target;
            else liveTokAnim.display += diff * (1 - Math.exp(-dt / 0.11));
          } else {
            liveTokAnim.display = target;
          }
          const parts = splitCompactTokens(liveTokAnim.display, snap.running);
          const unit = parts.unit || '';
          if (parts.num !== state.lastNum || unit !== state.lastUnit) {
            state.lastNum = parts.num;
            state.lastUnit = unit;
            if (numElRef.current) numElRef.current.textContent = parts.num;
            if (unitElRef.current) {
              unitElRef.current.textContent = unit;
              unitElRef.current.style.display = unit ? '' : 'none';
            }
            if (btnNodeRef.current) btnNodeRef.current.setAttribute('aria-label', `Tokens ${parts.num}${unit}`);
            if (syncWidthRef.current) syncWidthRef.current(true);
          }
        });
      }, []);

      return h('button', {
        ref: setCombinedRef,
        type: 'button',
        className: 'sm-tok-pill' + (props.hidden ? ' sm-tok-pill-hidden' : ''),
        'aria-haspopup': 'dialog',
        'aria-expanded': props.hidden,
        'aria-label': `Tokens ${props.num}${props.unit || ''}`,
        onPointerDown: props.onPointerDown,
        onClick: props.onClick,
      },
        h('span', { className: 'sm-pill-inner', style: { padding: '0 8px' } },
          h(RotatingArrow, { direction: props.direction, idle: props.idle }),
          h('span', { ref: textElRef, className: 'sm-tok-reading' },
            h('span', { ref: numElRef, className: 'sm-tok-num' }, props.num),
            h('span', { ref: unitElRef, className: 'sm-tok-unit' }, props.unit || '')
          )
        )
      );
    }
    return { ContextCachePopup, RotatingArrow, TokenTrafficPopup, CtxPillButton, TokPillButton };
  },
});
