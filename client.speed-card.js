window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.speed-card.js',
  deps: ['./client.morph.js', './client.stats.js'],
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const { useState, useEffect } = React;
    const h = React.createElement;
    const { useUnifiedMorph } = require('./client.morph.js');
    const { formatSpeedNum, formatDurationShort, shortModelName, formatStepsLabel, formatModelsCountLabel, formatCompactTokens, formatExactNum } = require('./client.stats.js');
    function SpeedGlyph(props) {
      return h('svg', {
        viewBox: '0 0 12 12',
        className: 'sm-spd-icon',
        'data-live': props.live ? 'true' : 'false',
        'aria-hidden': true,
      },
        h('path', {
          d: 'M7.2 1.4L2.6 6.7h3.1l-.9 3.9 4.6-5.3H6.3l.9-3.9z',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: '1.25',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        })
      );
    }

    function SpeedPillButton(props) {
      const { tps, live, waiting, hidden, t, btnRef, onPointerDown, onClick } = props;
      const showWaiting = Boolean(waiting && tps === null);
      const isEst = Boolean(live && tps !== null);
      const numText = tps !== null ? formatSpeedNum(tps) : (showWaiting ? '…' : '–');
      const ariaLabel = tps !== null
        ? t(isEst ? 'speedAriaLive' : 'speedAriaIdle', { val: numText })
        : (showWaiting ? t('speedAriaWait') : t('speedAriaEmpty'));
      return h('button', {
        ref: btnRef,
        type: 'button',
        className: 'sm-spd-pill' + (hidden ? ' sm-spd-pill-hidden' : ''),
        'aria-haspopup': 'dialog',
        'aria-expanded': hidden,
        'aria-label': ariaLabel,
        onPointerDown,
        onClick,
      },
        h('span', { className: 'sm-spd-pill-inner' },
          h(SpeedGlyph, { live: live || waiting }),
          h('span', { className: 'sm-tok-reading' },
            h('span', { className: 'sm-spd-num', 'data-est': isEst ? 'true' : 'false' }, numText),
            tps !== null ? h('span', { className: 'sm-spd-unit' }, 't/s') : null
          )
        )
      );
    }

    function ModelRankList(props) {
      const { list, currentModel, compact, t } = props;
      let topTps = 1;
      for (const item of list) {
        if (item.avgTps > topTps) topTps = item.avgTps;
      }
      const curShort = shortModelName(currentModel || '');
      return h('div', { className: 'sm-model-list' + (compact ? ' sm-model-list-compact' : '') },
        list.map((item, idx) => {
          const shortName = shortModelName(item.model || item.key);
          const isCurrent = Boolean(currentModel && (item.key === currentModel || item.model === currentModel || (curShort && shortName === curShort)));
          const pct = Math.max(4, Math.min(100, Math.round((item.avgTps / topTps) * 100)));
          const ttftText = item.avgTtftMs !== null ? `TTFT ${formatDurationShort(item.avgTtftMs)}` : 'TTFT –';
          const stepsText = formatStepsLabel(item.steps, t);
          const fullTitle = `${item.key} · ${formatSpeedNum(item.avgTps)} tok/s · ${ttftText} · ${stepsText}`;
          return h('div', { key: item.key, className: 'sm-model-item', title: fullTitle },
            h('div', { className: 'sm-model-top' },
              h('span', { className: 'sm-model-rank' }, String(idx + 1)),
              h('span', {
                className: 'sm-model-active-dot',
                'data-active': isCurrent ? 'true' : 'false',
                'aria-hidden': isCurrent ? undefined : true,
                'aria-label': isCurrent ? t('speedCurrent') : undefined,
              }),
              h('span', { className: 'sm-model-name' }, shortName || item.key),
              h('span', { className: 'sm-model-tps' },
                formatSpeedNum(item.avgTps),
                h('span', { className: 'sm-model-tps-unit' }, 'tok/s')
              )
            ),
            h('div', { className: 'sm-model-sub' },
              h('div', { className: 'sm-model-bar-track', 'aria-hidden': true },
                h('div', { className: 'sm-model-bar-fill', style: { width: pct + '%' } })
              ),
              h('span', { className: 'sm-model-meta' }, `${ttftText} · ${stepsText}`)
            )
          );
        })
      );
    }

    /**
     * Token 速度详情浮窗：
     * - 本会话视图：以 sessionStats projection 为权威，配合近 16 步速度柱图与均值虚线；
     * - 分模型视图：以宿主端 /system-monitor/model-speeds 为单一事实源（跨会话持久化），旧宿主失败时降级展示本会话分模型。
     */
    function SpeedPopup(props) {
      const {
        sessionId,
        connection,
        avgTps,
        liveTps,
        waiting,
        peakTps,
        avgTtftMs,
        decodeMs,
        decodeTokens,
        stepsCount,
        recentSteps,
        localModels,
        latestModel,
        streaming,
        t,
        tChat,
        getBtnEl,
        onClosed,
      } = props;

      const hasSessionSpeed = avgTps !== null || liveTps !== null || waiting;
      const [tab, setTab] = useState('models');
      const [remote, setRemote] = useState(null);
      const [loading, setLoading] = useState(true);
      const [loadError, setLoadError] = useState(null);
      const [confirmClear, setConfirmClear] = useState(false);
      const [clearing, setClearing] = useState(false);
      const [liveNotice, setLiveNotice] = useState('');
      const [fetchSeq, setFetchSeq] = useState(0);

      const fetchModelSpeeds = async (cancelledRef) => {
        if (!connection || !connection.rpc || typeof connection.rpc.call !== 'function') {
          if (!cancelledRef.current) {
            setLoading(false);
            setLoadError('generic');
          }
          return;
        }
        try {
          const result = await connection.rpc.call('/system-monitor', 'model-speeds', sessionId ? { sessionId } : {});
          if (cancelledRef.current) return;
          if (result && result.ok && result.value) {
            setRemote(result.value);
            setLoadError(null);
          } else {
            setLoadError('generic');
          }
        } catch (err) {
          if (!cancelledRef.current) {
            const msg = String(err || '');
            setLoadError(/HTTP\s*404\b/.test(msg) ? 'outdated' : 'generic');
          }
        } finally {
          if (!cancelledRef.current) setLoading(false);
        }
      };

      useEffect(() => {
        const cancelledRef = { current: false };
        void fetchModelSpeeds(cancelledRef);
        return () => { cancelledRef.current = true; };
      }, [connection, sessionId, stepsCount, fetchSeq]);

      const remoteModels = Array.isArray(remote?.models) ? remote.models : [];
      const useFallbackModels = loadError !== null || (remote !== null && remote.trackingEnabled === false);
      const displayModels = useFallbackModels ? localModels : remoteModels;
      const sessionModelsFromHost = Array.isArray(remote?.session?.models) && remote.session.models.length > 0
        ? remote.session.models
        : localModels;
      const effectiveRecentSteps = recentSteps.length > 0
        ? recentSteps
        : (Array.isArray(remote?.session?.steps) ? remote.session.steps : []);
      const currentModelFull = remote?.session?.currentModel
        ? (remote.session.currentProvider ? `${remote.session.currentProvider}/${remote.session.currentModel}` : remote.session.currentModel)
        : latestModel;
      const currentModelShort = shortModelName(currentModelFull || '');

      const { popupRef, clipRef, echoRef, bodyRef, triggerClose } = useUnifiedMorph({
        activeKey: 'speed',
        getBtnEl: () => getBtnEl(),
        onClosed,
        onEscape: () => {
          if (confirmClear) {
            setConfirmClear(false);
            return true;
          }
          return false;
        },
        deps: [tab, displayModels.length, sessionModelsFromHost.length, effectiveRecentSteps.length, loading, loadError, confirmClear, hasSessionSpeed],
      });

      const handleClear = async () => {
        if (clearing || !connection?.rpc) return;
        setClearing(true);
        try {
          const result = await connection.rpc.call('/system-monitor', 'model-speeds-reset', {});
          if (result && result.ok) {
            setRemote((prev) => ({ trackingEnabled: prev?.trackingEnabled ?? true, updatedAt: Date.now(), models: [], session: null }));
            setConfirmClear(false);
            setLiveNotice(t('speedCleared'));
          } else {
            setLiveNotice(t('speedLoadFailed'));
          }
        } catch {
          setLiveNotice(t('speedLoadFailed'));
        } finally {
          setClearing(false);
        }
      };

      const onTabKeyDown = (event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          setTab((prev) => (prev === 'session' ? 'models' : 'session'));
          setConfirmClear(false);
        }
      };

      const sepChar = tChat('number.groupSeparator') === 'number.groupSeparator' ? ',' : tChat('number.groupSeparator');
      const heroTps = streaming && liveTps !== null ? liveTps : avgTps;
      const showWaiting = Boolean(waiting && heroTps === null);
      const echoTps = heroTps;
      const echoNum = echoTps !== null ? formatSpeedNum(echoTps) : (showWaiting ? '…' : '–');

      // 16 步速度柱图数据与均值线位置
      let maxBarTps = avgTps || 1;
      let effectivePeak = peakTps;
      for (const st of effectiveRecentSteps) {
        if (st.tps > maxBarTps) maxBarTps = st.tps;
        if (effectivePeak === null || st.tps > effectivePeak) effectivePeak = st.tps;
      }
      if (liveTps !== null && liveTps > maxBarTps) maxBarTps = liveTps;
      // 防极值压扁纵轴：以 2500 tok/s 为绘图缩放封顶
      const chartCeil = Math.max(10, Math.min(2500, maxBarTps * 1.12));
      const paddedBars = new Array(16).fill(null);
      const barOffset = Math.max(0, 16 - effectiveRecentSteps.length);
      for (let i = 0; i < effectiveRecentSteps.length && barOffset + i < 16; i += 1) {
        paddedBars[barOffset + i] = effectiveRecentSteps[i];
      }
      const avgLinePct = avgTps !== null && chartCeil > 0 ? Math.max(6, Math.min(96, (avgTps / chartCeil) * 100)) : null;

      // 分模型视图：跨会话整体均速（按各模型累计输出与解码耗时加权）与模型总数、总步数
      let totalModelSteps = 0;
      let totalModelTokens = 0;
      let totalModelDecodeMs = 0;
      for (const m of displayModels) {
        totalModelSteps += m.steps || 0;
        totalModelTokens += m.decodeTokens || 0;
        totalModelDecodeMs += m.decodeMs || 0;
      }
      const overallModelTps = totalModelDecodeMs > 0 && totalModelTokens > 0
        ? totalModelTokens / (totalModelDecodeMs / 1000)
        : null;

      // 分模型大字优先显示当前模型（列表里带圆点那行）的速度；找不到当前模型时回退到跨会话均速。
      const curShortForHero = shortModelName(currentModelFull || '');
      const currentModelEntry = currentModelFull
        ? displayModels.find((m) => m && (
          m.key === currentModelFull
          || (m.provider && `${m.provider}/${m.model}` === currentModelFull)
          || m.model === currentModelFull
          || (curShortForHero && shortModelName(m.model || m.key) === curShortForHero)
        ))
        : null;
      const modelsHeroTps = currentModelEntry && typeof currentModelEntry.avgTps === 'number' && currentModelEntry.avgTps > 0
        ? currentModelEntry.avgTps
        : overallModelTps;

      const popupEl = h('div', {
        ref: popupRef,
        className: 'sm-popup',
        role: 'dialog',
        'aria-modal': false,
        'aria-label': t('speed'),
        onClick: (e) => e.stopPropagation(),
      },
        h('div', { ref: clipRef, className: 'sm-popup-clip' },
          h('div', { ref: echoRef, className: 'sm-pill-echo sm-pill-echo-spd', 'aria-hidden': true },
            h(SpeedGlyph, { live: streaming || waiting }),
            h('span', { className: 'sm-tok-reading' },
              h('span', { className: 'sm-spd-num', 'data-est': streaming && liveTps !== null ? 'true' : 'false' }, echoNum),
              echoTps !== null ? h('span', { className: 'sm-spd-unit' }, 't/s') : null
            )
          ),
          h('div', { ref: bodyRef, className: 'sm-popup-body' },
            h('div', { className: 'sm-head-row sm-head-row-spd' },
              h('span', { className: 'sm-title' }, t('speed')),
              h('div', { className: 'sm-head-right' },
                h('div', { className: 'sm-seg', role: 'tablist', 'aria-label': t('speed'), onKeyDown: onTabKeyDown },
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    className: 'sm-seg-tab',
                    'aria-selected': tab === 'session',
                    tabIndex: tab === 'session' ? 0 : -1,
                    onClick: () => { setTab('session'); setConfirmClear(false); },
                  }, t('speedTabSession')),
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    className: 'sm-seg-tab',
                    'aria-selected': tab === 'models',
                    tabIndex: tab === 'models' ? 0 : -1,
                    onClick: () => { setTab('models'); setConfirmClear(false); },
                  }, t('speedTabModels'))
                ),
                h('button', { className: 'sm-close', type: 'button', onClick: () => triggerClose(true), 'aria-label': t('close') }, '×')
              )
            ),
            tab === 'session' ? (
              hasSessionSpeed ? h(React.Fragment, null,
                h('div', { className: 'sm-hero-row', 'data-stacked': 'true' },
                  h('div', { className: 'sm-big' },
                    h('span', { className: 'sm-big-num' }, showWaiting ? '…' : formatSpeedNum(heroTps)),
                    heroTps !== null ? h('span', { className: 'sm-big-unit' }, 'tok/s') : null
                  ),
                  h('div', { className: 'sm-hero-sub-stack' },
                    h('span', { className: 'sm-hero-sub-primary', title: currentModelFull || undefined },
                      currentModelShort || (showWaiting ? t('speedWaiting') : t('speedSessionAvg'))
                    ),
                    (streaming && liveTps !== null) || showWaiting
                      ? h('span', { className: 'sm-hero-sub-secondary' }, showWaiting ? t('speedWaiting') : t('speedLiveEst'))
                      : (currentModelShort ? h('span', { className: 'sm-hero-sub-secondary' }, t('speedSessionAvg')) : null)
                  )
                ),
                h('div', { className: 'sm-spd-chart-head' },
                  h('span', null, t('speedChartTitle')),
                  avgTps !== null ? h('strong', null, `${t('speedAvg')} ${formatSpeedNum(avgTps)} tok/s`) : null
                ),
                h('div', {
                  className: 'sm-spd-chart-wrap',
                  role: 'img',
                  'aria-label': `${t('speedAvg')} ${formatSpeedNum(avgTps)} tok/s, ${formatStepsLabel(effectiveRecentSteps.length, t)}`,
                },
                  h('div', { className: 'sm-spd-bars', 'aria-hidden': true },
                    paddedBars.map((st, idx) => {
                      if (!st) {
                        return h('div', { key: idx, className: 'sm-spd-bar-col' },
                          h('span', { className: 'sm-spd-bar-empty' })
                        );
                      }
                      const ratio = Math.min(1, st.tps / chartCeil);
                      const barH = Math.max(4, Math.round(ratio * 48));
                      const isLatest = idx === 15;
                      const tip = `${shortModelName(st.model) || 'model'} · ${formatSpeedNum(st.tps)} tok/s · TTFT ${formatDurationShort(st.ttftMs)} · ${st.tokens} tok`;
                      return h('div', { key: idx, className: 'sm-spd-bar-col', title: tip },
                        h('span', { className: 'sm-spd-bar', 'data-latest': isLatest ? 'true' : 'false', style: { height: barH + 'px' } })
                      );
                    })
                  ),
                  avgLinePct !== null ? h('div', { className: 'sm-spd-avg-line', style: { bottom: avgLinePct.toFixed(1) + '%' }, 'aria-hidden': true }) : null
                ),
                h('div', { className: 'sm-stat-grid' },
                  h('div', { className: 'sm-stat-cell' },
                    h('span', { className: 'sm-stat-label' }, t('speedPeak')),
                    h('span', { className: 'sm-stat-value' },
                      effectivePeak !== null ? formatSpeedNum(effectivePeak) : '–',
                      effectivePeak !== null ? h('span', { className: 'sm-stat-unit' }, 'tok/s') : null
                    )
                  ),
                  h('div', { className: 'sm-stat-cell' },
                    h('span', { className: 'sm-stat-label' }, t('speedTtft')),
                    h('span', { className: 'sm-stat-value' }, formatDurationShort(avgTtftMs))
                  ),
                  h('div', { className: 'sm-stat-cell' },
                    h('span', { className: 'sm-stat-label' }, `${t('speedOutput')} · ${formatStepsLabel(stepsCount, t)}`),
                    h('span', { className: 'sm-stat-value', title: decodeTokens > 0 ? tChat('message.turnUsage.count', { count: formatExactNum(decodeTokens, sepChar) }) : undefined },
                      decodeTokens > 0 ? formatCompactTokens(decodeTokens) : '–',
                      decodeTokens > 0 ? h('span', { className: 'sm-stat-unit' }, 'tok') : null
                    )
                  ),
                  h('div', { className: 'sm-stat-cell' },
                    h('span', { className: 'sm-stat-label' }, t('speedDecode')),
                    h('span', { className: 'sm-stat-value' }, formatDurationShort(decodeMs))
                  )
                ),
                sessionModelsFromHost.length > 1 ? h('div', { className: 'sm-model-section' },
                  h('div', { className: 'sm-model-section-head' },
                    h('span', { className: 'sm-model-section-title' }, t('speedSessionModels'))
                  ),
                  h(ModelRankList, { list: sessionModelsFromHost, currentModel: currentModelFull, compact: true, t })
                ) : null
              ) : h('div', { className: 'sm-spd-state' }, h('span', null, t('speedNoData')))
            ) : (
              loading ? h('div', { className: 'sm-spd-state' }, h('span', null, t('speedLoading')))
              : displayModels.length > 0 ? h(React.Fragment, null,
                  h('div', { className: 'sm-hero-row', 'data-stacked': 'true' },
                    h('div', { className: 'sm-big' },
                      h('span', { className: 'sm-big-num' }, modelsHeroTps !== null ? formatSpeedNum(modelsHeroTps) : '–'),
                      modelsHeroTps !== null ? h('span', { className: 'sm-big-unit' }, 'tok/s') : null
                    ),
                    h('div', { className: 'sm-hero-sub-stack' },
                      currentModelEntry ? h(React.Fragment, null,
                        h('span', { className: 'sm-hero-sub-primary', title: currentModelFull || undefined }, shortModelName(currentModelEntry.model || currentModelEntry.key)),
                        h('span', { className: 'sm-hero-sub-secondary' }, `${t('speedCurrent')} · ${formatStepsLabel(currentModelEntry.steps, t)}`)
                      ) : h(React.Fragment, null,
                        h('span', { className: 'sm-hero-sub-primary' }, `${formatModelsCountLabel(displayModels.length, t)} · ${formatStepsLabel(totalModelSteps, t)}`),
                        h('span', { className: 'sm-hero-sub-secondary' }, t('speedOverallAvg'))
                      )
                    )
                  ),
                  h('div', { className: 'sm-card-section' },
                    h(ModelRankList, { list: displayModels, currentModel: currentModelFull, compact: false, t })
                  )
                ) : h(React.Fragment, null,
                  h('div', { className: 'sm-spd-state' },
                    h('span', null, loadError === 'outdated' ? t('speedNeedRestart') : (loadError ? t('speedLoadFailed') : t('speedNoModels'))),
                    loadError ? h('button', { type: 'button', className: 'sm-spd-link', onClick: () => { setLoading(true); setFetchSeq((n) => n + 1); } }, t('speedRetry')) : null
                  ),
                  h('div', { className: 'sm-spd-footer' },
                    h('span', null, useFallbackModels ? t('speedFallbackNote') : t('speedCrossSession')),
                    !useFallbackModels && displayModels.length > 0 ? (
                      confirmClear
                        ? h('div', { className: 'sm-spd-actions' },
                            h('button', { type: 'button', className: 'sm-spd-link sm-spd-link-danger', disabled: clearing, onClick: handleClear }, t('speedConfirmClear')),
                            h('button', { type: 'button', className: 'sm-spd-link', disabled: clearing, onClick: () => setConfirmClear(false) }, t('speedCancel'))
                          )
                        : h('button', { type: 'button', className: 'sm-spd-link', onClick: () => setConfirmClear(true) }, t('speedClear'))
                    ) : null
                  )
                )
            ),
            h('div', { className: 'sm-sr-only', 'aria-live': 'polite' }, liveNotice)
          )
        )
      );

      return ReactDOM.createPortal(popupEl, document.body);
    }
    return { SpeedGlyph, SpeedPillButton, ModelRankList, SpeedPopup };
  },
});
