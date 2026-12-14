window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.system-cards.js',
  deps: ['./client.runtime.js', './client.morph.js'],
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const { useState, useEffect, useRef } = React;
    const h = React.createElement;
    const { METRICS, WINDOW_MS, unifiedClock, draw, useTextUpdate, extent, fmtValue, Chart, store } = require('./client.runtime.js');
    const { useUnifiedMorph, PILL_WINDOW_MS, DENSE_GRID_W } = require('./client.morph.js');
    function MetricButton(props) {
      const key = props.metric;
      const text = useTextUpdate((f) => (f === null ? '–' : fmtValue(key, METRICS[key].value(f))));
      return h('button', {
        ref: props.btnRef,
        className: 'sm-btn' + (props.hidden ? ' sm-btn-hidden' : ''),
        'data-metric': key,
        type: 'button',
        'aria-haspopup': 'dialog',
        'aria-expanded': props.hidden,
        onPointerDown: props.onPointerDown,
        onClick: props.onClick,
        'aria-label': props.label,
      },
        h(Chart, { metric: key, windowMs: PILL_WINDOW_MS, opts: { step: 3, bar: 2, cap: key === 'memory' ? 0.7 : 1 } }),
        h('span', { className: 'sm-btn-text' },
          h('span', { className: 'sm-btn-label' }, props.label),
          h('span', { className: 'sm-btn-value' }, text, h('span', { className: 'sm-btn-unit' }, METRICS[key].unit))
        )
      );
    }

    function Popup(props) {
      const key = props.metric;
      const t = props.t;
      const metric = METRICS[key];
      const [procs, setProcs] = useState(null);
      const echoCanvasRef = useRef(null);
      const mainCanvasRef = useRef(null);
      const keyRef = useRef(key);
      keyRef.current = key;
      const peakTextRef = useRef(t('peak'));
      peakTextRef.current = t('peak');

      const alphaRef = useRef(0);
      const paintMainChart = () => {
        const curKey = keyRef.current;
        if (mainCanvasRef.current && alphaRef.current > 0.001) {
          const fixedBucketMs = WINDOW_MS / (DENSE_GRID_W / 3);
          draw(mainCanvasRef.current, curKey, WINDOW_MS, {
            step: 3,
            bar: 2,
            fixedBucketMs,
            statWindowMs: WINDOW_MS,
            absMix: 1,
            cap: curKey === 'memory' ? 0.55 : 1,
            grid: true,
            peak: true,
            extraAlpha: alphaRef.current,
            peakText: peakTextRef.current,
          });
        }
      };

      const { popupRef, clipRef, echoRef, bodyRef, triggerClose } = useUnifiedMorph({
        activeKey: key,
        getBtnEl: props.getBtnEl,
        onClosed: props.onClosed,
        deps: [procs, key],
        onFrame: (prog, contentAlpha) => {
          alphaRef.current = contentAlpha;
          const curKey = keyRef.current;
          if (echoCanvasRef.current && prog < 0.3) {
            draw(echoCanvasRef.current, curKey, PILL_WINDOW_MS, {
              step: 3,
              bar: 2,
              cap: curKey === 'memory' ? 0.7 : 1,
            });
          }
          paintMainChart();
        },
      });

      useEffect(() => unifiedClock.subscribeTween(paintMainChart), []);

      useEffect(() => {
        let cancelled = false;
        const tick = async () => {
          try {
            const result = await props.connection.rpc.call('/system-monitor', 'processes', {});
            if (!cancelled && result.ok) setProcs(result.value);
          } catch {
            // 保持上一次的榜单。
          }
        };
        void tick();
        const unsub = unifiedClock.subscribeProc(tick);
        return () => {
          cancelled = true;
          unsub();
        };
      }, [props.connection]);

      const frame = useTextUpdate((f) => f);
      const list = procs === null ? [] : procs[metric.procList] ?? [];
      const valText = frame === null ? '–' : fmtValue(key, metric.value(frame));
      const detailVal = frame === null ? '' : metric.detail(frame, t, extent(key, WINDOW_MS));
      const isStackedDetail = Array.isArray(detailVal);
      const originW = key === 'memory' ? 84 : 72;

      const popupEl = h('div', {
        ref: popupRef,
        className: 'sm-popup',
        role: 'dialog',
        'aria-modal': false,
        'aria-label': t(key),
      },
        h('div', { ref: clipRef, className: 'sm-popup-clip' },
          h('div', { ref: echoRef, className: 'sm-pill-echo', style: { width: originW + 'px' }, 'aria-hidden': true },
            h('canvas', { ref: echoCanvasRef, style: { position: 'absolute', left: 0, right: 0, top: '3px', bottom: '3px', width: '100%', height: 'calc(100% - 6px)', display: 'block' } }),
            h('span', { className: 'sm-btn-text' },
              h('span', { className: 'sm-btn-label' }, t(key)),
              h('span', { className: 'sm-btn-value' }, valText, h('span', { className: 'sm-btn-unit' }, metric.unit))
            )
          ),
          h('div', { ref: bodyRef, className: 'sm-popup-body' },
            h('div', { className: 'sm-head-row' },
              h('span', { className: 'sm-title' }, t(key)),
              h('button', { className: 'sm-close', type: 'button', onClick: triggerClose, 'aria-label': t('close') }, '×')
            ),
            h('div', { className: 'sm-hero-row', 'data-stacked': isStackedDetail ? 'true' : 'false' },
              h('div', { className: 'sm-big' },
                h('span', { className: 'sm-big-num' }, valText),
                h('span', { className: 'sm-big-unit' }, metric.unit)
              ),
              isStackedDetail
                ? h('div', { className: 'sm-hero-sub-stack' },
                    h('span', { className: 'sm-hero-sub-primary' }, detailVal[0]),
                    h('span', { className: 'sm-hero-sub-secondary' }, detailVal[1])
                  )
                : h('span', { className: 'sm-hero-sub' }, detailVal)
            ),
            h('div', { className: 'sm-sys-chart-box' },
              h('canvas', { ref: mainCanvasRef, 'aria-hidden': true })
            ),
            h('div', { className: 'sm-axis' }, h('span', null, '-60s'), h('span', null, '-30s'), h('span', null, '0')),
            h('div', { className: 'sm-procs' },
              h('div', { className: 'sm-procs-title' }, t('process')),
              list.length > 0
                ? list.map((p, i) => h('div', { key: p.pid, className: 'sm-row' },
                    h('span', { className: 'sm-row-i' }, String(i + 1)),
                    h('span', { className: 'sm-row-n' }, p.name),
                    h('span', { className: 'sm-row-v' }, p[metric.procKey].toFixed(1) + '%')
                  ))
                : h('div', { className: 'sm-empty' }, t('noProcess'))
            )
          )
        )
      );

      return ReactDOM.createPortal(popupEl, document.body);
    }

    function LowBadge(props) {
      const low = useTextUpdate(() => store.low);
      return low ? h('span', { className: 'sm-low', title: props.t('lowHint') }, props.t('low')) : null;
    }
    return { MetricButton, Popup, LowBadge };
  },
});
