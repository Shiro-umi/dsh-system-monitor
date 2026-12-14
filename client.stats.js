window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.stats.js',
  deps: [],
  factory(require) {

    /** 对齐 DSH 原生 formatCacheHitPercent：整数百分比四舍五入，部分命中不虚报为 100%。 */
    function formatCacheHitPercent(cacheReadTokens, promptTokens, decimalPlaces = 0) {
      if (!Number.isFinite(promptTokens) || promptTokens <= 0) return null;
      const read = Math.max(0, Number(cacheReadTokens) || 0);
      if (read >= promptTokens) return '100';
      const factorOfTwo = 2;
      const unitsPerPercent = decimalPlaces === 0 ? 1 : 10;
      const scale = unitsPerPercent * 100;
      const doubledScale = scale * factorOfTwo;
      const denominatorQuotient = Math.floor(promptTokens / doubledScale);
      const denominatorRemainder = promptTokens % doubledScale;
      let lower = 0;
      let upper = scale;
      while (lower < upper) {
        const candidate = Math.floor((lower + upper + 1) / 2);
        const factor = candidate * 2 - 1;
        const threshold = factor * denominatorQuotient + Math.ceil(factor * denominatorRemainder / doubledScale);
        if (read >= threshold) lower = candidate;
        else upper = candidate - 1;
      }
      const fullHitUnits = decimalPlaces === 0 ? 100 : 1000;
      if (lower < fullHitUnits) {
        if (decimalPlaces === 0) return String(lower);
        const whole = Math.floor(lower / 10);
        const tenths = lower % 10;
        return tenths === 0 ? String(whole) : `${whole}.${tenths}`;
      }
      const missedInputTokens = promptTokens - read;
      let distinguishingPlaces = 1;
      let scaledDoubleGap = missedInputTokens * 200;
      const denominatorTens = Math.floor(promptTokens / 10);
      while (scaledDoubleGap <= denominatorTens) {
        scaledDoubleGap *= 10;
        distinguishingPlaces += 1;
      }
      const denominatorOnes = promptTokens % 10;
      let roundedLoss = 5;
      for (let loss = 1; loss < 5; loss += 1) {
        const factor = loss * 2 + 1;
        const threshold = factor * denominatorTens + Math.floor(factor * denominatorOnes / 10);
        if (scaledDoubleGap <= threshold) {
          roundedLoss = loss;
          break;
        }
      }
      return `99.${'9'.repeat(distinguishingPlaces - 1)}${10 - roundedLoss}`;
    }

    function formatCacheHit(cacheRead, promptTotal) {
      return formatCacheHitPercent(cacheRead, promptTotal, 0);
    }

    /** 对齐 DSH 原生 tokenUsage 投影：四个互斥计费桶之和等于总计。 */
    function normalizeTokenUsage(usage) {
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
      const uncachedInputTokens = num(usage?.uncachedInputTokens);
      const cacheReadTokens = num(usage?.cacheReadTokens);
      const cacheWriteTokens = num(usage?.cacheWriteTokens);
      const outputTokens = num(usage?.outputTokens);
      const billedInputTokens = uncachedInputTokens + cacheReadTokens + cacheWriteTokens;
      const totalTokens = billedInputTokens + outputTokens;
      return {
        uncachedInputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        outputTokens,
        billedInputTokens,
        totalTokens,
        cacheHit: formatCacheHitPercent(cacheReadTokens, billedInputTokens, 0),
        hasUsage: totalTokens > 0,
      };
    }

    function formatCompactTokens(v) {
      if (!Number.isFinite(v)) return '0';
      if (v < 1000) return String(v);
      const scale = (n) => (n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
      if (v < 1e6) return scale(v / 1e3) + 'K';
      return scale(v / 1e6) + 'M';
    }

    function formatExactNum(v, sep) {
      const d = String(Math.round(v || 0));
      const out = [];
      for (let e = d.length; e > 0; e -= 3) out.unshift(d.slice(Math.max(0, e - 3), e));
      return out.join(sep || ',');
    }

    function buildBrickCells(ctxPct, breakdown, totalCells) {
      const pct = Math.max(0, Math.min(100, ctxPct || 0));
      const isCardGrid = totalCells === 100;
      const sysT = breakdown?.systemTokens || 0;
      const toolT = breakdown?.toolsTokens || 0;
      const msgT = breakdown?.messageTokens || 0;
      const sumT = sysT + toolT + msgT;

      const minCardFilled = isCardGrid
        ? Math.max(1, (sysT > 0 ? 1 : 0) + 1 + (msgT > 0 ? 1 : 0))
        : 0;
      const rawFilled = pct > 0 ? Math.max(1, Math.min(totalCells, Math.round((pct / 100) * totalCells))) : 0;
      const filled = isCardGrid ? Math.min(totalCells, Math.max(rawFilled, minCardFilled)) : rawFilled;

      const cells = new Array(totalCells).fill('sm-brick-cell');
      if (filled === 0) return cells;

      if (sumT <= 0) {
        for (let i = 0; i < filled; i += 1) {
          cells[i] = (isCardGrid && i === 0) ? 'sm-brick-cell sm-brick-tools' : 'sm-brick-cell sm-brick-used';
        }
        return cells;
      }

      const raw = [
        { cls: 'sm-brick-cell sm-brick-sys', val: (sysT / sumT) * filled },
        { cls: 'sm-brick-cell sm-brick-tools', val: (toolT / sumT) * filled },
        { cls: 'sm-brick-cell sm-brick-msg', val: (msgT / sumT) * filled },
      ];
      const counts = raw.map((r) => Math.floor(r.val));
      let rem = filled - (counts[0] + counts[1] + counts[2]);
      const order = raw
        .map((r, idx) => ({ idx, frac: r.val - counts[idx] }))
        .sort((a, b) => b.frac - a.frac);
      for (let k = 0; k < rem; k += 1) counts[order[k].idx] += 1;

      // Context 卡片 (20x5 = 100 格) 中至少保底分配 1 个工具定义颜色方格 (.sm-brick-tools)
      if (isCardGrid) {
        const ensureMinOne = (targetIdx) => {
          if (counts[targetIdx] >= 1) return;
          let donorIdx = -1;
          let maxCount = 1;
          for (let i = 0; i < 3; i += 1) {
            if (i !== targetIdx && counts[i] > maxCount) {
              maxCount = counts[i];
              donorIdx = i;
            }
          }
          if (donorIdx >= 0) {
            counts[donorIdx] -= 1;
            counts[targetIdx] = 1;
          }
        };
        ensureMinOne(1);
        if (sysT > 0) ensureMinOne(0);
        if (msgT > 0) ensureMinOne(2);
      }

      let cursor = 0;
      for (let g = 0; g < 3; g += 1) {
        for (let c = 0; c < counts[g] && cursor < filled; c += 1) {
          cells[cursor] = raw[g].cls;
          cursor += 1;
        }
      }
      return cells;
    }

    /**
     * 把数字拆分为主数值与单位后缀：
     * - 当 live=true（正在上传或下载流式进行中）时：
     *   < 10,000 直接显示精确整数（如 842、3418），>= 10,000 显示两位小数 K（如 61.42K），使每几个 token 的实时增长都肉眼可见；
     * - 当 live=false（空闲已结算）时：使用简洁的 1 位小数 K/M。
     */
    function splitCompactTokens(v, live = false) {
      if (!Number.isFinite(v) || v <= 0) return { num: '0', unit: '' };
      const rounded = Math.round(v);
      if (live) {
        if (rounded < 10000) return { num: String(rounded), unit: '' };
        if (rounded < 1e6) return { num: (rounded / 1e3).toFixed(2), unit: 'K' };
        return { num: (rounded / 1e6).toFixed(2), unit: 'M' };
      }
      if (rounded < 1000) return { num: String(rounded), unit: '' };
      const scale = (n) => (n >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
      if (rounded < 1e6) return { num: scale(rounded / 1e3), unit: 'K' };
      return { num: scale(rounded / 1e6), unit: 'M' };
    }



    function estimateTextTokens(str) {
      if (typeof str !== 'string' || str.length === 0) return 0;
      let cjk = 0;
      for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        if (code >= 0x2e80 && code <= 0x9fff) cjk += 1;
      }
      const other = str.length - cjk;
      return Math.max(1, Math.round(cjk * 0.6 + other * 0.28));
    }

    /**
     * 从 PartialArguments 或工具块中提取所有已到达的流式参数字符数（含 preparing 阶段原地追加的 args.chunks）。
     */
    function extractToolBlockStreamingTokens(block) {
      if (!block || typeof block !== 'object') return 0;
      let tok = 0;
      if (block.args && Array.isArray(block.args.chunks) && block.args.chunks.length > 0) {
        for (const ch of block.args.chunks) {
          if (typeof ch === 'string') tok += estimateTextTokens(ch);
        }
      } else if (typeof block.argsRaw === 'string' && block.argsRaw.length > 0) {
        tok += estimateTextTokens(block.argsRaw);
      }
      if (Array.isArray(block.subCalls)) {
        for (const sub of block.subCalls) {
          tok += extractToolBlockStreamingTokens(sub);
        }
      }
      return tok;
    }

    /**
     * 从块数组（text / reasoning / tool-call）中累加流式字符估算的 Token 数。
     */
    function sumBlocksTokens(blocks) {
      if (!Array.isArray(blocks)) return 0;
      let tok = 0;
      for (const b of blocks) {
        if (!b || typeof b !== 'object') continue;
        if (typeof b.text === 'string' && b.text.length > 0) tok += estimateTextTokens(b.text);
        if (typeof b.thinking === 'string' && b.thinking.length > 0) tok += estimateTextTokens(b.thinking);
        if (typeof b.content === 'string' && b.content.length > 0) tok += estimateTextTokens(b.content);
        tok += extractToolBlockStreamingTokens(b);
      }
      return tok;
    }

    /**
     * 计算当轮实时上传/下载 Token 与当前对话真实总 Token 数：
     *
     * 核心口径修正（彻底杜绝跨步重复累加历史上下文）：
     * 1) 在多步工具调用中，第 k 步发给模型的 prompt (P_k = input + cacheRead + cacheWrite) 包含了前一步结束时的全部历史 (P_{k-1} + O_{k-1})。
     *    因此第 k 步实际新增上传的 Token 数（用户新消息或工具返回结果）为：
     *      stepNetUp_k = max(0, P_k - (P_{k-1} + O_{k-1}))
     * 2) 当轮上传（turnUpload）：当轮内各步净新增上传 stepNetUp_k 之和（若第 1 步刚发起尚未结算，则取当轮用户消息估算值）。
     * 3) 当轮下载（turnDownload）：当轮内各步已结算输出 O_k 之和 + 当前正在流式下行的实时字符估算增量 liveDownDelta。
     * 4) 当前对话总计（sessionTotalTokens）：直接取当前对话实际占用的上下文总大小（优先取 contextPressure 的 usedCtx，或最新一步的 P_last + O_last + liveDownDelta），
     *    绝不使用把几百步历史 cacheRead 重复相加出来的 129M 计费累加值。
     */
    function extractCurrentTurnTokenStats(chatSnap, usedCtx) {
      let currentTurn = null;
      let streaming = false;
      let liveDownDelta = 0;

      const legacy = chatSnap?.legacy;
      const timeline = chatSnap?.timeline;

      if (legacy?.partial && typeof legacy.partial.turn === 'number') {
        currentTurn = legacy.partial.turn;
      } else if (Array.isArray(timeline?.turnOrder) && timeline.turnOrder.length > 0) {
        currentTurn = timeline.turnOrder[timeline.turnOrder.length - 1];
      } else if (Array.isArray(legacy?.nodes)) {
        for (let i = legacy.nodes.length - 1; i >= 0; i -= 1) {
          const n = legacy.nodes[i];
          if (n && typeof n.turn === 'number') {
            currentTurn = n.turn;
            break;
          }
        }
      }

      // 遍历已结算的 assistant 节点，按步计算净新增上传 stepNetUp 与输出 stepOut
      let prevStepTotal = 0;
      let turnNetUp = 0;
      let turnSettledOut = 0;
      let settledStepCount = 0;
      let latestPrompt = 0;
      let latestCacheRead = 0;
      let latestUncached = 0;
      let latestStepTotal = 0;
      const allSteps = [];
      const turnSteps = [];

      if (Array.isArray(legacy?.nodes)) {
        for (const node of legacy.nodes) {
          if (!node || node.kind !== 'assistant' || !node.usage) continue;
          const u = node.usage;
          const uIn = u.inputTokens || 0;
          const uRead = u.cacheReadTokens || 0;
          const uWrite = u.cacheWriteTokens || 0;
          const uOut = u.outputTokens || 0;
          const stepPrompt = uIn + uRead + uWrite;
          const stepUncached = uIn + uWrite;

          // 本步相对于上一步结束时的净新增上传 Token 数（若遇到压缩或首步，则用未缓存输入或差值）
          let stepNetUp;
          if (prevStepTotal === 0) {
            stepNetUp = stepUncached > 0 && uRead > 0 ? stepUncached : stepPrompt;
          } else if (stepPrompt >= prevStepTotal) {
            const delta = stepPrompt - prevStepTotal;
            stepNetUp = delta > 0 ? delta : Math.min(stepUncached, 2000);
          } else {
            stepNetUp = Math.min(stepUncached > 0 ? stepUncached : stepPrompt, 4000);
          }

          prevStepTotal = stepPrompt + uOut;
          latestPrompt = stepPrompt;
          latestCacheRead = uRead;
          latestUncached = stepUncached;
          latestStepTotal = prevStepTotal;

          if (stepNetUp > 0 || uOut > 0) {
            allSteps.push({ up: stepNetUp, down: uOut });
          }

          if (currentTurn !== null && node.turn === currentTurn) {
            turnNetUp += stepNetUp;
            turnSettledOut += uOut;
            settledStepCount += 1;
            if (stepNetUp > 0 || uOut > 0) {
              turnSteps.push({ up: stepNetUp, down: uOut });
            }
          }
        }
      }

      // 实时流式下行提取（覆盖全部 3 条路径：legacy.partial、timeline.turns.steps、chatSnap.nodes.byKey）
      if (legacy?.partial && Array.isArray(legacy.partial.blocks)) {
        streaming = true;
        liveDownDelta = Math.max(liveDownDelta, sumBlocksTokens(legacy.partial.blocks));
      }

      let turnOpen = false;
      let openStepWaitingFirstToken = false;
      if (currentTurn !== null && timeline?.turns && typeof timeline.turns.get === 'function') {
        const turnObj = timeline.turns.get(currentTurn);
        if (turnObj) {
          if (turnObj.end === undefined) turnOpen = true;
          const stepsList = Array.isArray(turnObj.steps)
            ? turnObj.steps
            : (turnObj.steps && typeof turnObj.steps.values === 'function' ? [...turnObj.steps.values()] : []);
          for (const st of stepsList) {
            if (!st) continue;
            const aData = st.data && typeof st.data.get === 'function' ? st.data.get('assistant-step') : undefined;
            if (aData && aData.status === 'running') {
              streaming = true;
              const stepTok = sumBlocksTokens(aData.blocks);
              if (stepTok > liveDownDelta) liveDownDelta = stepTok;
            }
            if (st.status === 'open' || st.end === undefined) {
              if (liveDownDelta === 0) openStepWaitingFirstToken = true;
            }
          }
        }
      }

      if (Array.isArray(legacy?.runningCalls) && legacy.runningCalls.length > 0) {
        for (const rc of legacy.runningCalls) {
          if (rc && rc.phase === 'preparing') {
            streaming = true;
            liveDownDelta += extractToolBlockStreamingTokens(rc);
          }
        }
      }
      // DSH >=0.3.0 中 ChatNodeStore 直接暴露 nodes.values()，旧版暴露 nodes.byKey.values()
      const nodeValues = typeof chatSnap?.nodes?.values === 'function'
        ? chatSnap.nodes.values()
        : (typeof chatSnap?.nodes?.byKey?.values === 'function' ? chatSnap.nodes.byKey.values() : null);
      if (nodeValues) {
        let preparingSum = 0;
        for (const node of nodeValues) {
          if (!node) continue;
          if (node.kind === 'assistant-step' && node.data?.status === 'running' && (currentTurn === null || node.data.turn === currentTurn)) {
            streaming = true;
            const aTok = sumBlocksTokens(node.data.blocks);
            if (aTok > liveDownDelta) liveDownDelta = aTok;
          } else if (node.kind === 'tool-call' && node.data?.root?.phase === 'preparing' && (currentTurn === null || node.data.root.turn === currentTurn)) {
            streaming = true;
            preparingSum += extractToolBlockStreamingTokens(node.data.root);
          }
        }
        if (preparingSum > liveDownDelta) liveDownDelta = preparingSum;
      }

      // 估算当轮用户输入的文本 Token 数，用于当轮第 1 步刚发起尚未结算时的上传显示
      let userTurnInputEst = 0;
      if (currentTurn !== null && Array.isArray(legacy?.nodes)) {
        for (let i = legacy.nodes.length - 1; i >= 0; i -= 1) {
          const n = legacy.nodes[i];
          if (!n) continue;
          if (n.kind === 'assistant' && typeof n.turn === 'number' && n.turn < currentTurn) break;
          if (n.turn !== undefined && n.turn !== currentTurn) continue;
          if (n.kind === 'assistant') continue;
          if (typeof n.text === 'string' && n.text.length > 0) {
            userTurnInputEst += estimateTextTokens(n.text);
          } else if (n.kind === 'user' && Array.isArray(n.content)) {
            for (const block of n.content) {
              if (block && typeof block.text === 'string' && block.text.length > 0) {
                userTurnInputEst += estimateTextTokens(block.text);
              }
            }
          }
        }
      }

      const isRunning = streaming || turnOpen;
      const pendingStepUpEst = Math.max(userTurnInputEst, 180);
      const uploadingNow = isRunning && liveDownDelta === 0 && (openStepWaitingFirstToken || settledStepCount === 0);
      const targetTurnUp = turnNetUp > 0
        ? (uploadingNow ? turnNetUp + pendingStepUpEst : turnNetUp)
        : (isRunning ? pendingStepUpEst : 0);
      const targetTurnDown = turnSettledOut + liveDownDelta;

      const direction = (liveDownDelta > 0 || (targetTurnDown > 0 && !uploadingNow)) ? 'down' : 'up';

      let chartSteps = turnSteps.length > 0 ? [...turnSteps] : [...allSteps];
      if (isRunning && (liveDownDelta > 0 || uploadingNow)) {
        chartSteps.push({ up: pendingStepUpEst, down: liveDownDelta });
      }

      // 当前对话真实总 Token 数：优先取 contextPressure 的 usedCtx（加上当前正在流式尚未结算的增量），否则取最新一步的上下文总量
      const baseSessionTotal = (Number.isFinite(usedCtx) && usedCtx > 0) ? usedCtx : latestStepTotal;
      const sessionTotalTokens = Math.max(baseSessionTotal + liveDownDelta, targetTurnUp + targetTurnDown);
      const cacheHitPct = latestPrompt > 0 && latestCacheRead > 0
        ? formatCacheHit(latestCacheRead, latestPrompt)
        : null;

      return {
        currentTurn,
        settledStepCount,
        direction,
        isRunning,
        settledTurnUp: turnNetUp,
        settledTurnDown: turnSettledOut,
        uploadTokens: targetTurnUp,
        downloadTokens: targetTurnDown,
        sessionTotalTokens,
        latestPrompt,
        latestCacheRead,
        latestUncached,
        cacheHitPct,
        streaming: isRunning,
        recentSteps: chartSteps.slice(-16),
      };
    }

    /** 格式化吐字速度（Hero 与卡片：>=100 取整，<100 保留 1 位小数；胶囊用同口径保持稳定）。 */
    function formatSpeedNum(tps) {
      if (typeof tps !== 'number' || !Number.isFinite(tps) || tps <= 0) return '–';
      if (tps >= 100) return String(Math.round(tps));
      if (tps >= 10) return (Math.round(tps * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return (Math.round(tps * 10) / 10).toFixed(1);
    }

    function formatDurationShort(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '–';
      if (ms < 1000) return Math.round(ms) + 'ms';
      const s = ms / 1000;
      if (s < 60) return (s >= 10 ? s.toFixed(0) : s.toFixed(1)) + 's';
      const whole = Math.round(s);
      return `${Math.floor(whole / 60)}m${whole % 60}s`;
    }

    function shortModelName(rawModel) {
      if (typeof rawModel !== 'string' || !rawModel) return '';
      const slash = rawModel.indexOf('/');
      return slash >= 0 ? rawModel.slice(slash + 1) : rawModel;
    }

    function formatStepsLabel(count, t) {
      if (count === 1) return t('speedStepOne');
      return t('speedSteps', { n: count });
    }

    function formatModelsCountLabel(count, t) {
      if (count === 1) return t('speedModelOne');
      return t('speedModelsCount', { n: count });
    }

    /** 从分模型接口快照中取当前模型的均速，数据缺失或为 0 时返回 null 交给调用方回退。 */
    function pickCurrentModelTps(remoteSpeeds, latestModel) {
      if (!remoteSpeeds || typeof remoteSpeeds !== 'object') return null;
      const sess = remoteSpeeds.session;
      const full = sess && sess.currentModel
        ? (sess.currentProvider ? `${sess.currentProvider}/${sess.currentModel}` : sess.currentModel)
        : latestModel;
      if (!full) return null;
      const list = Array.isArray(remoteSpeeds.models) ? remoteSpeeds.models : [];
      const short = shortModelName(full);
      const hit = list.find((m) => m && (
        m.key === full
        || (m.provider && `${m.provider}/${m.model}` === full)
        || m.model === full
        || (short && shortModelName(m.model || m.key) === short)
      ));
      return hit && typeof hit.avgTps === 'number' && hit.avgTps > 0 ? hit.avgTps : null;
    }

    /** 流式实时速度锚点，严格绑定 sessionId:turn:settledStepCount 复合键防止多步或切会话漂移。 */
    const liveSpeedState = {
      stepKey: null,
      firstTokenAt: null,
      emaTps: null,
    };

    function extractSessionSpeedStats(chatSnap, sessionStats, tokStats, sessionId, sessionRunning) {
      const legacyNodes = Array.isArray(chatSnap?.legacy?.nodes) ? chatSnap.legacy.nodes : [];
      let fallbackDecodeMs = 0;
      let fallbackDecodeTokens = 0;
      let fallbackTtftMs = 0;
      let fallbackTtftSteps = 0;
      let fallbackSteps = 0;
      const stepHistory = [];
      const localModelMap = new Map();
      let latestModel = null;

      for (const node of legacyNodes) {
        if (!node || node.kind !== 'assistant' || node.interrupted === true) continue;
        fallbackSteps += 1;
        const timing = node.timing;
        const outputTokens = typeof node.usage?.outputTokens === 'number' && Number.isFinite(node.usage.outputTokens) && node.usage.outputTokens > 0
          ? node.usage.outputTokens
          : null;
        const firstToken = timing && typeof timing.firstTokenTime === 'number' ? timing.firstTokenTime : null;
        const startTime = timing && typeof timing.stepStartTime === 'number' ? timing.stepStartTime : null;
        const completedTime = timing && typeof timing.completedTime === 'number' ? timing.completedTime : null;
        const ttftMs = firstToken !== null && startTime !== null ? Math.max(0, firstToken - startTime) : null;
        const decodeMs = firstToken !== null && completedTime !== null ? Math.max(0, completedTime - firstToken) : null;
        const provider = node.providerMetadata?.provider || node.requestConfig?.provider || '';
        const model = node.providerMetadata?.model || node.requestConfig?.model || '';
        if (model) latestModel = provider ? `${provider}/${model}` : model;
        if (ttftMs !== null) {
          fallbackTtftMs += ttftMs;
          fallbackTtftSteps += 1;
        }
        if (decodeMs !== null && decodeMs > 0 && outputTokens !== null) {
          fallbackDecodeMs += decodeMs;
          fallbackDecodeTokens += outputTokens;
          const tps = decodeMs >= 50 ? Number((outputTokens / (decodeMs / 1000)).toFixed(2)) : null;
          if (tps !== null) {
            stepHistory.push({
              t: node.time || completedTime || 0,
              turn: node.turn,
              step: node.step,
              model: model || '',
              provider,
              tps,
              tokens: outputTokens,
              decodeMs,
              ttftMs,
            });
          }
          if (model) {
            const key = provider && !model.startsWith(provider + '/') ? `${provider}/${model}` : model;
            let b = localModelMap.get(key);
            if (!b) {
              b = { key, provider, model, decodeTokens: 0, decodeMs: 0, ttftMs: 0, ttftSteps: 0, steps: 0, maxTps: null, lastUsedAt: 0 };
              localModelMap.set(key, b);
            }
            b.decodeTokens += outputTokens;
            b.decodeMs += decodeMs;
            b.steps += 1;
            if (ttftMs !== null) { b.ttftMs += ttftMs; b.ttftSteps += 1; }
            if (tps !== null) b.maxTps = b.maxTps === null ? tps : Math.max(b.maxTps, tps);
            b.lastUsedAt = node.time || completedTime || 0;
          }
        }
      }

      const hasProj = sessionStats && typeof sessionStats.decodeMs === 'number';
      const decodeMs = hasProj ? sessionStats.decodeMs : fallbackDecodeMs;
      const decodeTokens = hasProj ? sessionStats.decodeTokens : fallbackDecodeTokens;
      const ttftMs = hasProj ? sessionStats.ttftMs : fallbackTtftMs;
      const ttftSteps = hasProj ? sessionStats.ttftSteps : fallbackTtftSteps;
      const totalSteps = hasProj ? sessionStats.steps : fallbackSteps;
      const avgTps = decodeMs > 0 && decodeTokens > 0 ? decodeTokens / (decodeMs / 1000) : null;
      const avgTtftMs = ttftSteps > 0 ? ttftMs / ttftSteps : null;
      let peakTps = null;
      for (const s of stepHistory) {
        if (peakTps === null || s.tps > peakTps) peakTps = s.tps;
      }

      // 流式实时估算（绑定 sessionId:turn:settledStepCount 复合键，>=500ms + 0.3 EMA 平滑）
      const stepKey = `${sessionId ?? ''}:${tokStats.currentTurn ?? ''}:${tokStats.settledStepCount ?? 0}`;
      const liveOut = Math.max(0, (tokStats.downloadTokens || 0) - (tokStats.settledTurnDown || 0));
      const nowMs = performance.now();
      if (!tokStats.streaming || liveOut <= 0 || liveSpeedState.stepKey !== stepKey) {
        liveSpeedState.stepKey = stepKey;
        liveSpeedState.firstTokenAt = (tokStats.streaming && liveOut > 0) ? nowMs : null;
        liveSpeedState.emaTps = null;
      }
      let liveTps = null;
      if (tokStats.streaming && liveOut > 0 && liveSpeedState.firstTokenAt !== null) {
        const elapsed = nowMs - liveSpeedState.firstTokenAt;
        if (elapsed >= 500) {
          const rawTps = liveOut / (elapsed / 1000);
          liveSpeedState.emaTps = liveSpeedState.emaTps === null
            ? rawTps
            : liveSpeedState.emaTps * 0.7 + rawTps * 0.3;
          liveTps = liveSpeedState.emaTps;
        }
      }
      // 仅当本会话尚无已结算均速、且会话确实在运行且未流出首字时显示等待态「…」，
      // 避免多步工具执行或思考间隙把已有的精确均速盖成「…」。
      const isActivelyRunning = sessionRunning !== undefined ? sessionRunning : Boolean(tokStats.streaming);
      const waitingFirstToken = Boolean(avgTps === null && isActivelyRunning && liveOut === 0);

      const localModels = [...localModelMap.values()]
        .map((b) => ({
          ...b,
          avgTps: b.decodeMs > 0 ? Number((b.decodeTokens / (b.decodeMs / 1000)).toFixed(2)) : 0,
          avgTtftMs: b.ttftSteps > 0 ? Math.round(b.ttftMs / b.ttftSteps) : null,
        }))
        .sort((a, b) => (b.avgTps - a.avgTps) || (b.lastUsedAt - a.lastUsedAt));

      // 当前模型速度：以本会话最近一次结算所用模型为准，匹配到对应模型均速才使用。
      let currentModelTps = null;
      if (latestModel) {
        const currentEntry = localModels.find((m) => m.key === latestModel
          || (m.provider ? `${m.provider}/${m.model}` === latestModel : m.model === latestModel)
          || m.model === latestModel);
        if (currentEntry && currentEntry.avgTps > 0) currentModelTps = currentEntry.avgTps;
      }

      return {
        speedAvgTps: avgTps,
        speedCurrentModelTps: currentModelTps,
        speedLiveTps: liveTps,
        speedWaiting: waitingFirstToken,
        speedPeakTps: peakTps,
        speedAvgTtftMs: avgTtftMs,
        speedDecodeMs: decodeMs,
        speedDecodeTokens: decodeTokens,
        speedStepsCount: totalSteps,
        speedRecentSteps: stepHistory.slice(-16),
        speedLocalModels: localModels,
        speedLatestModel: latestModel,
      };
    }
    return { formatCacheHitPercent, formatCacheHit, normalizeTokenUsage, formatCompactTokens, formatExactNum, buildBrickCells, splitCompactTokens, extractCurrentTurnTokenStats, formatSpeedNum, formatDurationShort, shortModelName, formatStepsLabel, formatModelsCountLabel, pickCurrentModelTps, liveSpeedState, extractSessionSpeedStats };
  },
});
