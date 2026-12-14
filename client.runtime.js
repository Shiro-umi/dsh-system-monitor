window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.runtime.js',
  deps: [],
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useRef } = React;
    const h = React.createElement;
    const WINDOW_MS = 60000;
    const CAPACITY = 1400; // 60s * 20Hz 加余量
    const CLOCK_MS = 1000; // 全局唯一更新时钟周期（1Hz），每次时钟更新均匀分配在整个 1000ms 周期内连续动画

    /**
     * 三个指标：从一帧取值、取量程、取细分文案。
     * 帧格式见 sampler.c：c=[user,system]，g=[device,renderer,tiler]，m=[used,wired,compressed,total]。
     */
    const METRICS = {
      cpu: {
        unit: '%',
        value: (f) => f.c[0] + f.c[1],
        max: () => 100,
        detail: (f, t) => `${t('user')} ${f.c[0].toFixed(1)}% · ${t('system')} ${f.c[1].toFixed(1)}%`,
        procKey: 'cpu',
        procList: 'cpu',
      },
      gpu: {
        unit: '%',
        value: (f) => f.g[0],
        max: () => 100,
        detail: (f, t) => `${t('renderer')} ${f.g[1].toFixed(0)}% · ${t('tiler')} ${f.g[2].toFixed(0)}%`,
        procKey: 'cpu',
        procList: 'cpu',
      },
      memory: {
        unit: 'GB',
        value: (f) => f.m[0],
        max: (f) => f.m[3],
        detail: (f, t, range) => [
          `${t('wired')} ${f.m[1].toFixed(1)} · ${t('compressed')} ${f.m[2].toFixed(1)}`,
          `${t('floor')} ${scaleOf('memory', true, range.top, range.bottom).lo.toFixed(1)} GB`,
        ],
        procKey: 'memory',
        procList: 'memory',
      },
    };
    const KEYS = ['cpu', 'gpu', 'memory'];

    /** 环形缓冲：存时间戳和三个指标的值。 */
    const store = {
      t: new Float64Array(CAPACITY),
      v: { cpu: new Float32Array(CAPACITY), gpu: new Float32Array(CAPACITY), memory: new Float32Array(CAPACITY) },
      head: 0,
      size: 0,
      last: null,
      low: false,
    };

    function push(frame) {
      const i = store.head;
      // 用宿主时间戳排布柱子，网络成批到达也不会挤成一根。
      // 浏览器和宿主在同一台机器上，时钟一致。偏差超过 2 秒才退回到达时间。
      const now = Date.now();
      store.t[i] = Math.abs(now - frame.t) < 2000 ? frame.t : now;
      for (const key of KEYS) store.v[key][i] = METRICS[key].value(frame);
      store.head = (i + 1) % CAPACITY;
      store.size = Math.min(CAPACITY, store.size + 1);
      const wasNull = store.last === null;
      store.last = frame;
      store.low = frame.low === true;
      if (wasNull && unifiedClock.sysFrame === null) {
        unifiedClock.primeSysFrame(frame);
      }
    }

    /** 取第 k 个样本（0 是最老的）。 */
    function at(k) {
      return (store.head - store.size + k + CAPACITY * 2) % CAPACITY;
    }

    /**
     * 订阅管理：第一个使用者打开流，最后一个走了关流。
     * fetch 流断了 1 秒后重连。页面隐藏时断流，回来时重连。
     */
    const hub = {
      users: 0,
      controller: null,
      retry: 0,
      retain(connection) {
        hub.connection = connection;
        hub.users += 1;
        if (hub.users === 1) hub.open();
        return () => {
          hub.users -= 1;
          if (hub.users === 0) hub.close();
        };
      },
      async open() {
        if (hub.controller !== null || document.hidden) return;
        const controller = new AbortController();
        hub.controller = controller;
        try {
          const response = await fetch('system-monitor/stream', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ type: 'client-request', rpcId: 'stream', method: 'stream', payload: {} }),
            signal: controller.signal,
          });
          if (!response.ok || response.body === null) throw new Error('HTTP ' + response.status);
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let pending = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            pending += decoder.decode(value, { stream: true });
            let index = pending.indexOf('\n');
            while (index >= 0) {
              const line = pending.slice(0, index);
              pending = pending.slice(index + 1);
              if (line !== '') {
                try {
                  push(JSON.parse(line));
                } catch {
                  // 坏行直接丢。
                }
              }
              index = pending.indexOf('\n');
            }
          }
        } catch {
          // 断流走下面的重连。
        }
        if (hub.controller === controller) hub.controller = null;
        if (hub.users > 0 && !controller.signal.aborted) {
          hub.retry = setTimeout(() => void hub.open(), 1000);
        }
      },
      close() {
        clearTimeout(hub.retry);
        if (hub.controller !== null) hub.controller.abort();
        hub.controller = null;
      },
    };
    document.addEventListener('visibilitychange', () => {
      if (hub.users === 0) return;
      if (document.hidden) hub.close();
      else void hub.open();
    });

    /**
     * 全局唯一的 rAF 循环：画所有注册的 canvas，回调文本更新。
     * 没有 canvas 注册时不排下一帧。
     */
    const painter = {
      items: new Set(),
      raf: 0,
      add(item) {
        painter.items.add(item);
        if (painter.raf === 0) painter.raf = requestAnimationFrame(painter.frame);
        return () => painter.items.delete(item);
      },
      frame(now) {
        painter.raf = 0;
        if (painter.items.size === 0) return;
        for (const item of painter.items) item(now);
        painter.raf = requestAnimationFrame(painter.frame);
      },
    };

    /** 读 CSS 变量里的颜色，缓存到下次主题变化前。 */
    const colorCache = { at: 0, values: {} };
    function themeColor(canvas, name) {
      const now = performance.now();
      if (now - colorCache.at > 2000) {
        colorCache.at = now;
        colorCache.values = {};
      }
      if (colorCache.values[name] === undefined) {
        const style = getComputedStyle(canvas);
        colorCache.values[name] = name === 'font' ? style.fontFamily : style.getPropertyValue(name).trim() || '#888';
      }
      return colorCache.values[name];
    }

    /** 按 devicePixelRatio 调整 canvas 像素尺寸，尺寸没变不动它。 */
    function fit(canvas) {
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * ratio);
      const hgt = Math.round(canvas.clientHeight * ratio);
      if (canvas.width !== w || canvas.height !== hgt) {
        canvas.width = w;
        canvas.height = hgt;
      }
      return ratio;
    }

    /**
     * 三次贝塞尔速度曲线求解器 P0=(0,0), P1=(x1,y1), P2=(x2,y2), P3=(1,1)。
     * 用牛顿迭代求 x(u)=t 对应的参数 u，再代入 y(u) 得到严格的速度曲线进度。
     */
    function cubicBezier(x1, y1, x2, y2) {
      const cx = 3 * x1;
      const bx = 3 * (x2 - x1) - cx;
      const ax = 1 - cx - bx;
      const cy = 3 * y1;
      const by = 3 * (y2 - y1) - cy;
      const ay = 1 - cy - by;
      const sampleX = (u) => ((ax * u + bx) * u + cx) * u;
      const sampleY = (u) => ((ay * u + by) * u + cy) * u;
      const sampleDerivX = (u) => (3 * ax * u + 2 * bx) * u + cx;
      return (t) => {
        if (t <= 0) return 0;
        if (t >= 1) return 1;
        let u = t;
        for (let i = 0; i < 6; i += 1) {
          const err = sampleX(u) - t;
          if (Math.abs(err) < 1e-6) break;
          const d = sampleDerivX(u);
          if (Math.abs(d) < 1e-6) break;
          u -= err / d;
        }
        if (u < 0 || u > 1) {
          let lo = 0;
          let hi = 1;
          u = t;
          for (let i = 0; i < 10; i += 1) {
            const x = sampleX(u);
            if (Math.abs(x - t) < 1e-6) break;
            if (t > x) lo = u;
            else hi = u;
            u = (lo + hi) * 0.5;
          }
        }
        return sampleY(u);
      };
    }

    // 展开与时钟更新共用曲线：前 50ms 快速起跳，后段长阻尼减速滑行
    const BEZIER_OPEN_Y = cubicBezier(0.07, 0.76, 0.16, 1);
    const BEZIER_OPEN_X = cubicBezier(0.12, 0.76, 0.22, 1);
    // 收起：保持初段加速不变，拉长末端落入槽位的减速缓冲段
    const BEZIER_CLOSE_Y = cubicBezier(0.14, 0.74, 0.16, 1);
    const BEZIER_CLOSE_X = cubicBezier(0.1, 0.78, 0.18, 1);
    // 切换指标：快速起跳 + 长尾减速滑移
    const BEZIER_SHIFT = cubicBezier(0.09, 0.76, 0.18, 1);
    // 背景色专属曲线：打开用短减速尽快切到菜单底色；关闭用长减速缓慢切回胶囊主题底色
    const BEZIER_BG_OPEN = cubicBezier(0.12, 1, 0.22, 1);
    const BEZIER_BG_CLOSE = cubicBezier(0.05, 0.48, 0.12, 1);

    function lerp(a, b, t) {
      return a + (b - a) * t;
    }

    /**
     * 全局唯一更新时钟发生器（unifiedClock）：
     * 1) 直接挂载在全局唯一的 painter (requestAnimationFrame) 上，整个文件零 setInterval；
     * 2) 每满 CLOCK_MS (1000ms) 触发一次 step(now)，同步锁存系统采样帧与会话 Token/Context 目标快照，并在偶数拍触发进程列表 RPC；
     * 3) 将时钟周期内的增量更新均匀分配到整个 1000ms 时钟周期内（tweenProg = (now - tickStartAt) / CLOCK_MS ∈ [0, 1]），
     *    彻底消除“动一下停一下”的瞬态阶跃感，所有柱状图滚动、新柱生长、峰值线位移和数字滚动在完整时钟周期内连续平滑演进。
     */
    const unifiedClock = {
      prevSysFrame: null,
      sysFrame: null,
      prevSysNow: Date.now() - CLOCK_MS,
      sysNow: Date.now(),
      prevSessionView: null,
      sessionView: null,
      computeSessionView: null,
      tickId: 0,
      tickStartAt: 0,
      tweenProg: 0,
      painterUnsub: null,
      tickListeners: new Set(),
      tweenListeners: new Set(),
      procListeners: new Set(),
      totalSubscribers() {
        return unifiedClock.tickListeners.size + unifiedClock.tweenListeners.size + unifiedClock.procListeners.size;
      },
      start() {
        if (unifiedClock.painterUnsub !== null) return;
        const now = performance.now();
        unifiedClock.step(now);
        unifiedClock.painterUnsub = painter.add(unifiedClock.onFrame);
      },
      stop() {
        if (unifiedClock.painterUnsub !== null) {
          unifiedClock.painterUnsub();
          unifiedClock.painterUnsub = null;
        }
      },
      primeSysFrame(frame) {
        unifiedClock.prevSysFrame = frame;
        unifiedClock.sysFrame = frame;
        unifiedClock.tickId = (unifiedClock.tickId + 1) & 0xffff;
        for (const fn of unifiedClock.tickListeners) fn(unifiedClock.tickId);
      },
      primeSessionView() {
        const nextSession = typeof unifiedClock.computeSessionView === 'function'
          ? unifiedClock.computeSessionView()
          : unifiedClock.sessionView;
        unifiedClock.prevSessionView = nextSession;
        unifiedClock.sessionView = nextSession;
        unifiedClock.tickId = (unifiedClock.tickId + 1) & 0xffff;
        for (const fn of unifiedClock.tickListeners) fn(unifiedClock.tickId);
      },
      onFrame(now) {
        if (now - unifiedClock.tickStartAt >= CLOCK_MS) {
          unifiedClock.step(now);
        }
        const rawT = Math.min(1, Math.max(0, (now - unifiedClock.tickStartAt) / CLOCK_MS));
        unifiedClock.tweenProg = rawT;
        for (const fn of unifiedClock.tweenListeners) fn(rawT);
      },
      step(now = performance.now()) {
        const wallNow = Date.now();
        unifiedClock.prevSysFrame = unifiedClock.sysFrame || store.last;
        unifiedClock.sysFrame = store.last;
        unifiedClock.prevSysNow = unifiedClock.sysNow && (wallNow - unifiedClock.sysNow < CLOCK_MS * 4)
          ? unifiedClock.sysNow
          : wallNow - CLOCK_MS;
        unifiedClock.sysNow = wallNow;

        const computedSession = typeof unifiedClock.computeSessionView === 'function'
          ? unifiedClock.computeSessionView()
          : null;
        const nextSession = computedSession || unifiedClock.sessionView;
        unifiedClock.prevSessionView = unifiedClock.sessionView || nextSession;
        unifiedClock.sessionView = nextSession;

        unifiedClock.tickId = (unifiedClock.tickId + 1) & 0xffff;
        unifiedClock.tickStartAt = now;
        unifiedClock.tweenProg = 0;

        for (const fn of unifiedClock.tickListeners) fn(unifiedClock.tickId);
        if ((unifiedClock.tickId & 1) === 1) {
          for (const fn of unifiedClock.procListeners) fn();
        }
      },
      subscribeTick(fn) {
        const wasEmpty = unifiedClock.totalSubscribers() === 0;
        unifiedClock.tickListeners.add(fn);
        if (wasEmpty) unifiedClock.start();
        return () => {
          unifiedClock.tickListeners.delete(fn);
          if (unifiedClock.totalSubscribers() === 0) unifiedClock.stop();
        };
      },
      subscribeTween(fn) {
        const wasEmpty = unifiedClock.totalSubscribers() === 0;
        unifiedClock.tweenListeners.add(fn);
        if (wasEmpty) unifiedClock.start();
        return () => {
          unifiedClock.tweenListeners.delete(fn);
          if (unifiedClock.totalSubscribers() === 0) unifiedClock.stop();
        };
      },
      subscribeProc(fn) {
        const wasEmpty = unifiedClock.totalSubscribers() === 0;
        unifiedClock.procListeners.add(fn);
        if (wasEmpty) unifiedClock.start();
        return () => {
          unifiedClock.procListeners.delete(fn);
          if (unifiedClock.totalSubscribers() === 0) unifiedClock.stop();
        };
      },
    };

    /** 窗口内原始值的最高和最低。 */
    function extent(key, windowMs) {
      const tEnd = unifiedClock.sysNow || Date.now();
      const from = tEnd - windowMs;
      let top = 0;
      let bottom = Infinity;
      for (let k = store.size - 1; k >= 0; k -= 1) {
        const i = at(k);
        const t = store.t[i];
        if (t > tEnd) continue;
        if (t < from) break;
        const v = store.v[key][i];
        if (v > top) top = v;
        if (v < bottom) bottom = v;
      }
      return { top, bottom: bottom === Infinity ? 0 : bottom };
    }

    /**
     * 柱子的量程。absMix ∈ [0, 1] 支持从胶囊自适应量程连续插值到弹窗 0..100 量程。
     */
    function scaleOf(key, absMix, top, bottom) {
      if (key === 'memory') {
        const span = Math.max(top - bottom, 1.5);
        return { lo: bottom - span * 0.6, max: top + span * 0.15 };
      }
      const relMax = Math.min(100, Math.max(30, top * 1.25));
      const mix = typeof absMix === 'number' ? absMix : (absMix ? 1 : 0);
      return { lo: 0, max: lerp(relMax, 100, mix) };
    }

    /**
     * 画按 unifiedClock 固定时钟触发、并在 460ms 窗口内沿三次贝塞尔曲线平滑推进与生长的柱状图。
     * 横向位移 tNow、新桶柱高生长、已有桶均值过渡、量程 (top/bottom) 与 60s 峰值虚线全部共用同一个进度 p = unifiedClock.tweenProg。
     */
    function draw(canvas, key, windowMs, opts) {
      const ratio = fit(canvas);
      const ctx = canvas.getContext('2d');
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (store.size === 0 || W === 0 || H === 0) return;

      const step = opts.step * ratio;
      const barW = opts.bar * ratio;
      const cssW = canvas.clientWidth || W / ratio;
      // 弹窗内使用固定的目标桶宽 fixedBucketMs，防止展开/收起动画中分桶边界重切导致峰值与柱高抖动
      const bucketMs = opts.fixedBucketMs || (windowMs / (cssW / opts.step));
      const statWindowMs = opts.statWindowMs || windowMs;

      const p = unifiedClock.tweenProg;
      const tTarget = unifiedClock.sysNow || Date.now();
      const tPrev = unifiedClock.prevSysNow || tTarget;
      const tNow = lerp(tPrev, tTarget, p);
      const from = Math.min(tPrev, tNow) - statWindowMs - bucketMs;
      const curInWin = tTarget - statWindowMs;
      const prevInWin = tPrev - statWindowMs;

      const buckets = [];
      let curTop = 0;
      let curBottom = Infinity;
      let prevTop = 0;
      let prevBottom = Infinity;
      let curPeakMean = 0;
      let prevPeakMean = 0;

      for (let k = store.size - 1; k >= 0; k -= 1) {
        const i = at(k);
        const t = store.t[i];
        if (t > tTarget) continue;
        if (t < from) break;
        const v = store.v[key][i];
        if (t >= curInWin) {
          if (v > curTop) curTop = v;
          if (v < curBottom) curBottom = v;
        }
        if (t <= tPrev && t >= prevInWin) {
          if (v > prevTop) prevTop = v;
          if (v < prevBottom) prevBottom = v;
        }
        const b = Math.floor(t / bucketMs);
        const last = buckets[buckets.length - 1];
        if (last !== undefined && last.b === b) {
          last.s += v;
          last.c += 1;
          if (t <= tPrev) {
            last.ps += v;
            last.pc += 1;
            if (t >= prevInWin) last.prevInWin = true;
          }
          if (t >= curInWin) last.curInWin = true;
        } else {
          buckets.push({
            b,
            s: v,
            c: 1,
            ps: t <= tPrev ? v : 0,
            pc: t <= tPrev ? 1 : 0,
            curInWin: t >= curInWin,
            prevInWin: t <= tPrev && t >= prevInWin,
          });
        }
      }

      for (const bucket of buckets) {
        const curMean = bucket.s / bucket.c;
        const prevMean = bucket.pc > 0 ? (bucket.ps / bucket.pc) : curMean;
        bucket.v = lerp(prevMean, curMean, p);
        // 只要 tNow 正在扫过该时间桶 [b * bucketMs, (b + 1) * bucketMs]，按时间进度从底往上生长
        const rawLocal = (tNow - bucket.b * bucketMs) / Math.max(1, bucketMs);
        bucket.grow = rawLocal >= 1 ? 1 : BEZIER_OPEN_Y(Math.max(0, rawLocal));
        if (bucket.curInWin && curMean > curPeakMean) curPeakMean = curMean;
        if (bucket.prevInWin && bucket.pc > 0 && prevMean > prevPeakMean) prevPeakMean = prevMean;
      }

      if (curBottom === Infinity) curBottom = 0;
      if (prevBottom === Infinity) prevBottom = curBottom;
      if (prevTop === 0) prevTop = curTop;
      if (prevPeakMean === 0) prevPeakMean = curPeakMean;

      const top = lerp(prevTop, curTop, p);
      const bottom = lerp(prevBottom, curBottom, p);
      const peakMean = lerp(prevPeakMean, curPeakMean, p);

      const absMix = opts.absMix !== undefined ? opts.absMix : (opts.abs ? 1 : 0);
      const { lo, max } = scaleOf(key, absMix, top, bottom);
      const cap = opts.cap === undefined ? 1 : opts.cap;
      const frac = (v) => cap * Math.min(1, Math.max(0, (v - lo) / (max - lo)));
      const extraAlpha = opts.extraAlpha === undefined ? 1 : opts.extraAlpha;
      const settled = extraAlpha >= 0.995 && p >= 0.995;

      const primary = themeColor(canvas, '--dsw-alias-label-primary');
      const danger = themeColor(canvas, '--dsw-alias-state-error-primary');

      if (opts.grid && key !== 'memory' && extraAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = extraAlpha;
        ctx.strokeStyle = themeColor(canvas, '--dsw-alias-border-l2');
        ctx.lineWidth = ratio;
        ctx.beginPath();
        for (const f of [0.5]) {
          const rawGy = H - f * (H - ratio);
          const gy = settled ? Math.round(rawGy) + 0.5 * ratio : rawGy;
          ctx.moveTo(W, gy);
          ctx.lineTo(W * 0.4, gy);
        }
        ctx.stroke();
        ctx.restore();
      }

      for (const bucket of buckets) {
        if (bucket.grow <= 0.001) continue;
        // 以 bucket.b * bucketMs 锚定画布右界 W，使正在生长的最新时间桶完整落在可视槽位 [W - 2*step, W - step] 内
        const xr = W - ((tNow - bucket.b * bucketMs) / bucketMs) * step;
        const x = xr - step;
        if (x + barW < 0) break;
        if (x > W) continue;
        const v = bucket.v;
        // 将生长系数 bucket.grow 乘在归一化高度 frac(v) 上，使 MEM（非零图底 lo）与 CPU/GPU 一样从画布底部平滑长起
        const hgt = Math.max(ratio * bucket.grow, frac(v) * bucket.grow * (H - ratio));
        if (hgt < 0.25 * ratio) continue;
        const pos = Math.min(1, Math.max(0, (x + barW) / W));
        ctx.globalAlpha = 0.1 + 0.62 * Math.pow(pos, 2);
        ctx.fillStyle = opts.peak && key !== 'memory' && v >= 90 ? danger : primary;
        ctx.fillRect(x, H - hgt, barW, hgt);
      }
      ctx.globalAlpha = 1;

      if (opts.peak && extraAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = extraAlpha;
        // 峰值虚线按展开态目标量程定位，从右端 W 向左画到 W * 0.4 锁死虚线 dash 相位
        const { lo: pLo, max: pMax } = scaleOf(key, 1, top, bottom);
        const pCap = key === 'memory' ? 0.55 : 1;
        const pFrac = pCap * Math.min(1, Math.max(0, (peakMean - pLo) / (pMax - pLo)));
        const rawPy = H - pFrac * (H - ratio);
        const py = settled ? Math.round(rawPy) + 0.5 * ratio : rawPy;
        ctx.setLineDash([3 * ratio, 4 * ratio]);
        ctx.strokeStyle = themeColor(canvas, '--dsw-alias-label-tertiary');
        ctx.lineWidth = ratio;
        ctx.beginPath();
        ctx.moveTo(W, py);
        ctx.lineTo(W * 0.4, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = themeColor(canvas, '--dsw-alias-label-secondary');
        ctx.font = (10 * ratio) + 'px ' + themeColor(canvas, 'font');
        ctx.textAlign = 'right';
        const below = pFrac > 0.88;
        ctx.textBaseline = below ? 'top' : 'bottom';
        ctx.fillText(
          opts.peakText + ' ' + (key === 'memory' ? curPeakMean.toFixed(1) : curPeakMean.toFixed(0)) + METRICS[key].unit,
          W - 2 * ratio,
          py + (below ? 3 : -3) * ratio
        );
        ctx.restore();
      }
    }

    /**
     * 严格固定时钟读取器：只订阅 unifiedClock.subscribeTick，返回值在两次时钟脉冲之间完全锁存。
     */
    function useTextUpdate(render) {
      const [, setTick] = useState(0);
      const latchedRef = useRef(undefined);
      const renderRef = useRef(render);
      renderRef.current = render;
      if (latchedRef.current === undefined) {
        latchedRef.current = render(unifiedClock.sysFrame, unifiedClock.prevSysFrame);
      }
      useEffect(() => unifiedClock.subscribeTick((tickId) => {
        latchedRef.current = renderRef.current(unifiedClock.sysFrame, unifiedClock.prevSysFrame);
        setTick(tickId);
      }), []);
      return latchedRef.current;
    }

    function fmtValue(key, v) {
      return key === 'memory' ? v.toFixed(1) : v.toFixed(0);
    }

    /**
     * 柱状图画布：直接挂载到 unifiedClock.subscribeTween，与所有胶囊/卡片共用同一个 460ms 贝塞尔过渡窗口。
     */
    function Chart(props) {
      const ref = useRef(null);
      const latest = useRef(props);
      latest.current = props;
      useEffect(() => {
        const paint = () => {
          if (ref.current !== null) {
            const cur = latest.current;
            draw(ref.current, cur.metric, cur.windowMs, cur.opts);
          }
        };
        paint();
        return unifiedClock.subscribeTween(paint);
      }, []);
      return h('canvas', { ref, 'aria-hidden': true });
    }
    return { WINDOW_MS, CAPACITY, CLOCK_MS, METRICS, KEYS, store, push, at, hub, painter, themeColor, fit, cubicBezier, BEZIER_OPEN_Y, BEZIER_OPEN_X, BEZIER_CLOSE_Y, BEZIER_CLOSE_X, BEZIER_SHIFT, BEZIER_BG_OPEN, BEZIER_BG_CLOSE, lerp, unifiedClock, extent, scaleOf, draw, useTextUpdate, fmtValue, Chart };
  },
});
