window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.morph.js',
  deps: ['./client.runtime.js'],
  factory(require) {
    const React = require('react');
    const { useState, useEffect, useLayoutEffect, useRef } = React;
    const h = React.createElement;
    const { painter, BEZIER_OPEN_X, BEZIER_OPEN_Y, BEZIER_CLOSE_X, BEZIER_CLOSE_Y, BEZIER_SHIFT, BEZIER_BG_OPEN, BEZIER_BG_CLOSE, lerp } = require('./client.runtime.js');
    /**
     * 按三次贝塞尔进度 prog ∈ [0, 1] 连续插值浮窗的背景色、毛玻璃与阴影描边：
     * 打开时从胶囊的悬停底色平滑过渡到菜单底色；关闭时从菜单底色平滑褪回透明胶囊底色。
     */
    function applyPopupSurface(pop, clip, radiusPx, prog) {
      const p = Math.max(0, Math.min(1, prog));
      const menuPct = (p * 100).toFixed(1);
      const rStr = radiusPx.toFixed(2) + 'px';
      pop.style.borderRadius = rStr;
      pop.style.boxShadow = p > 0.01
        ? `0 ${(14 * p).toFixed(1)}px ${(42 * p).toFixed(1)}px rgba(0, 0, 0, ${(0.18 * p).toFixed(3)}), 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-border-l1) ${menuPct}%, transparent)`
        : 'none';
      if (clip) {
        clip.style.borderRadius = rStr;
        clip.style.clipPath = `inset(0px round ${rStr})`;
        clip.style.webkitClipPath = `inset(0px round ${rStr})`;
        clip.style.backgroundColor = `color-mix(in srgb, var(--dsw-specific-menu) ${menuPct}%, var(--dsw-alias-bg-base))`;
        const blurPx = (20 * p).toFixed(1);
        clip.style.backdropFilter = p > 0.01 ? `blur(${blurPx}px)` : 'none';
        clip.style.webkitBackdropFilter = p > 0.01 ? `blur(${blurPx}px)` : 'none';
      }
    }

    const DENSE_CELL_PX = 11;
    const DENSE_GAP_PX = 3;
    const PAD_X = 24;
    const DENSE_GRID_W = 20 * DENSE_CELL_PX + 19 * DENSE_GAP_PX; // 277px
    const POPUP_TARGET_W = DENSE_GRID_W + PAD_X * 2;             // 325px

    /**
     * 全局卡片拦截状态：当有卡片处于打开状态时，点击任何外部区域（包括其他 pillow）
     * 一律在捕获阶段拦截 click 并只关闭当前卡片，绝不触发其他 pillow 打开。
     */
    const popupGuard = {
      activePopupEl: null,
      activeClose: null,
      suppressClickUntil: 0,
    };

    document.addEventListener('pointerdown', (event) => {
      if (!popupGuard.activeClose) return;
      const target = event.target;
      if (target instanceof Node && popupGuard.activePopupEl && popupGuard.activePopupEl.contains(target)) {
        return;
      }
      popupGuard.suppressClickUntil = performance.now() + 450;
      popupGuard.activeClose();
    }, true);

    document.addEventListener('click', (event) => {
      if (popupGuard.activeClose || performance.now() < popupGuard.suppressClickUntil) {
        const target = event.target;
        if (target instanceof Node && popupGuard.activePopupEl && popupGuard.activePopupEl.contains(target)) {
          return;
        }
        popupGuard.suppressClickUntil = 0;
        event.stopPropagation();
        event.preventDefault();
      }
    }, true);

    /**
     * 只测量无过渡的纯文字节点 textElRef 的真实像素宽度，加上终态常量宽度 extraWidth，
     * 避免子元素（如箭头）在 CSS transition 第 0 帧的旧宽度污染测量结果。
     */

    function useSmoothPillWidth(externalRefCb, extraWidth, deps) {
      const btnElRef = useRef(null);
      const textElRef = useRef(null);
      const initedRef = useRef(false);
      const lastWRef = useRef(0);

      const setBtnRef = (el) => {
        btnElRef.current = el;
        if (externalRefCb) externalRefCb(el);
      };

      const syncWidth = (instant = false) => {
        const btn = btnElRef.current;
        const textEl = textElRef.current;
        if (!btn || !textEl) return;
        const textW = textEl.getBoundingClientRect().width;
        const targetW = Math.ceil(textW + extraWidth);
        if (targetW <= 0) return;
        if (!initedRef.current) {
          initedRef.current = true;
          lastWRef.current = targetW;
          const prevTrans = btn.style.transition;
          btn.style.transition = 'none';
          btn.style.width = targetW + 'px';
          void btn.offsetWidth;
          btn.style.transition = prevTrans;
          return;
        }
        if (Math.abs(targetW - lastWRef.current) < 1) return;
        lastWRef.current = targetW;
        if (instant) {
          const prevTrans = btn.style.transition;
          btn.style.transition = 'none';
          btn.style.width = targetW + 'px';
          void btn.offsetWidth;
          btn.style.transition = prevTrans;
        } else {
          btn.style.width = targetW + 'px';
        }
      };

      useLayoutEffect(() => { syncWidth(false); }, deps);

      return { setBtnRef, textElRef, syncWidth };
    }

    const PILL_WINDOW_MS = 36000; // 胶囊柱状图窗口 36s（24 根柱，每根 1.5s，每秒仅缓慢平移 2px）

    function computeTargetBox(origin, contentHeight) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 12;
      const gap = 8;
      const width = Math.min(POPUP_TARGET_W, vw - margin * 2);
      const left = Math.max(margin, Math.min(origin.left, vw - width - margin));
      const maxAvailAbove = origin.top - gap - margin;
      const desiredH = Math.max(240, contentHeight || 340);
      let height;
      let top;
      if (maxAvailAbove >= 200) {
        height = Math.min(desiredH, maxAvailAbove);
        top = origin.top - gap - height;
      } else {
        const maxAvailBelow = vh - origin.bottom - gap - margin;
        height = Math.min(desiredH, Math.max(200, maxAvailBelow));
        top = Math.min(origin.bottom + gap, vh - height - margin);
      }
      return { left, top: Math.max(margin, top), width, height };
    }

    function prefersReducedMotion() {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function useUnifiedMorph({ activeKey, getBtnEl, onClosed, onFrame, onEscape, deps }) {
      const onEscapeRef = useRef(onEscape);
      onEscapeRef.current = onEscape;
      const restoreFocusRef = useRef(false);
      const popupRef = useRef(null);
      const clipRef = useRef(null);
      const echoRef = useRef(null);
      const bodyRef = useRef(null);

      const animRef = useRef({
        mode: 'init',
        settled: false,
        startAt: 0,
        duration: 580,
        cur: null,
        from: null,
        to: null,
        openProg: 0,
        fromProg: 0,
        toProg: 1,
        bgProg: 0,
        fromBgProg: 0,
        toBgProg: 1,
      });

      const readOrigin = (k) => {
        const el = getBtnEl(k || activeKey);
        if (!el) return { left: 24, top: window.innerHeight - 60, bottom: window.innerHeight - 36, width: 72, height: 24, radius: 6 };
        const r = el.getBoundingClientRect();
        const radius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 6;
        return { left: r.left, top: r.top, bottom: r.bottom, width: r.width, height: r.height, radius };
      };

      const makePillPose = (origin) => ({
        x: origin.left,
        y: origin.top,
        w: origin.width,
        h: origin.height,
        r: origin.radius || 6,
      });

      const makeOpenPose = (origin, contentH) => {
        const box = computeTargetBox(origin, contentH);
        return {
          x: box.left,
          y: box.top,
          w: box.width,
          h: box.height,
          r: 16,
        };
      };

      const applyPose = (pose, prog, bgProg) => {
        const pop = popupRef.current;
        const echo = echoRef.current;
        const body = bodyRef.current;
        if (!pop || !body) return;

        pop.style.transform = `translate3d(${pose.x.toFixed(2)}px, ${pose.y.toFixed(2)}px, 0)`;
        pop.style.width = `${pose.w.toFixed(2)}px`;
        pop.style.height = `${pose.h.toFixed(2)}px`;
        applyPopupSurface(pop, clipRef.current, pose.r, bgProg);

        const pillAlpha = Math.max(0, Math.min(1, 1 - prog / 0.28));
        if (echo) {
          echo.style.opacity = String(pillAlpha);
        }

        const contentAlpha = Math.max(0, Math.min(1, (prog - 0.14) / 0.72));
        const offsetY = (1 - prog) * 8;
        body.style.opacity = String(contentAlpha);
        body.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;

        if (onFrame) onFrame(prog, contentAlpha);
      };

      useLayoutEffect(() => {
        const origin = readOrigin(activeKey);
        const bodyH = bodyRef.current ? bodyRef.current.offsetHeight : 340;
        const openPose = makeOpenPose(origin, bodyH);
        const pillPose = makePillPose(origin);
        const st = animRef.current;

        const reduced = prefersReducedMotion();
        st.mode = 'open';
        st.startAt = performance.now();
        st.duration = reduced ? 0 : 580;
        st.from = reduced ? openPose : pillPose;
        st.to = openPose;
        st.cur = reduced ? openPose : pillPose;
        st.fromProg = reduced ? 1 : 0;
        st.toProg = 1;
        st.openProg = reduced ? 1 : 0;
        st.fromBgProg = reduced ? 1 : 0;
        st.toBgProg = 1;
        st.bgProg = reduced ? 1 : 0;
        st.settled = reduced;
        applyPose(st.cur, st.openProg, st.bgProg);
      }, [activeKey]);

      useLayoutEffect(() => {
        const st = animRef.current;
        if (st.mode === 'close' || !bodyRef.current || !st.to) return;
        const origin = readOrigin(activeKey);
        const nextOpen = makeOpenPose(origin, bodyRef.current.offsetHeight);
        if (Math.abs(nextOpen.h - st.to.h) > 1.5 || Math.abs(nextOpen.y - st.to.y) > 1.5) {
          if (st.mode === 'open' && st.openProg < 0.98) {
            st.to = nextOpen;
          } else {
            st.from = st.cur ? { ...st.cur } : st.to;
            st.to = nextOpen;
            st.fromProg = st.openProg;
            st.toProg = 1;
            st.fromBgProg = st.bgProg;
            st.toBgProg = 1;
            if (prefersReducedMotion()) {
              st.from = nextOpen;
              st.to = nextOpen;
              st.cur = nextOpen;
              st.openProg = 1;
              st.bgProg = 1;
              st.settled = true;
              applyPose(nextOpen, 1, 1);
            } else {
              st.startAt = performance.now();
              st.duration = 360;
              st.mode = 'shift';
              st.settled = false;
            }
          }
        }
      }, deps);

      const finishClose = () => {
        const shouldFocus = restoreFocusRef.current;
        restoreFocusRef.current = false;
        onClosed();
        if (shouldFocus) {
          const btn = getBtnEl(activeKey);
          if (btn && typeof btn.focus === 'function') {
            setTimeout(() => { try { btn.focus({ preventScroll: true }); } catch {} }, 0);
          }
        }
      };

      const triggerClose = (fromKeyboardOrBtn = false) => {
        const st = animRef.current;
        if (st.mode === 'close') return;
        if (fromKeyboardOrBtn === true) restoreFocusRef.current = true;
        if (prefersReducedMotion()) {
          st.mode = 'close';
          st.settled = true;
          finishClose();
          return;
        }
        const origin = readOrigin(activeKey);
        const pillPose = makePillPose(origin);
        st.mode = 'close';
        st.settled = false;
        st.startAt = performance.now();
        st.duration = 440;
        st.from = st.cur ? { ...st.cur } : pillPose;
        st.to = pillPose;
        st.fromProg = st.openProg;
        st.toProg = 0;
        st.fromBgProg = st.bgProg;
        st.toBgProg = 0;
      };

      useEffect(() => {
        popupGuard.activePopupEl = popupRef.current;
        popupGuard.activeClose = triggerClose;
        return () => {
          if (popupGuard.activeClose === triggerClose) {
            popupGuard.activePopupEl = null;
            popupGuard.activeClose = null;
          }
        };
      }, [activeKey]);

      useEffect(() => painter.add((now) => {
        const st = animRef.current;
        if (!st.cur || !st.from || !st.to || st.settled) return;
        const rawT = st.duration <= 0 ? 1 : Math.min(1, Math.max(0, (now - st.startAt) / st.duration));
        let px;
        let py;
        let p;
        let pBg;
        if (st.mode === 'open') {
          px = BEZIER_OPEN_X(rawT);
          py = BEZIER_OPEN_Y(rawT);
          p = py;
          pBg = BEZIER_BG_OPEN(rawT);
        } else if (st.mode === 'close') {
          px = BEZIER_CLOSE_X(rawT);
          py = BEZIER_CLOSE_Y(rawT);
          p = py;
          pBg = BEZIER_BG_CLOSE(rawT);
        } else {
          px = BEZIER_SHIFT(rawT);
          py = px;
          p = px;
          pBg = BEZIER_BG_OPEN(rawT);
        }
        const prog = lerp(st.fromProg, st.toProg, p);
        const bgProg = lerp(st.fromBgProg, st.toBgProg, pBg);
        const pose = {
          x: lerp(st.from.x, st.to.x, px),
          y: lerp(st.from.y, st.to.y, py),
          w: lerp(st.from.w, st.to.w, px),
          h: lerp(st.from.h, st.to.h, py),
          r: lerp(st.from.r, st.to.r, p),
        };
        st.cur = pose;
        st.openProg = prog;
        st.bgProg = bgProg;
        applyPose(pose, prog, bgProg);

        if (rawT >= 1) {
          if (st.mode === 'close') {
            st.settled = true;
            finishClose();
          } else {
            st.settled = true;
          }
        }
      }), []);

      useEffect(() => {
        const onKey = (event) => {
          if (event.key !== 'Escape') return;
          if (typeof onEscapeRef.current === 'function' && onEscapeRef.current() === true) return;
          triggerClose(true);
        };
        const onResize = () => {
          const st = animRef.current;
          if (st.mode === 'close' || !bodyRef.current) return;
          const origin = readOrigin(activeKey);
          const openPose = makeOpenPose(origin, bodyRef.current.offsetHeight);
          st.from = openPose;
          st.to = openPose;
          st.cur = openPose;
          st.openProg = 1;
          st.bgProg = 1;
          applyPose(openPose, 1, 1);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', onResize);
        return () => {
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('resize', onResize);
        };
      }, [activeKey]);

      return { popupRef, clipRef, echoRef, bodyRef, triggerClose };
    }
    return { applyPopupSurface, DENSE_CELL_PX, DENSE_GAP_PX, PAD_X, DENSE_GRID_W, POPUP_TARGET_W, popupGuard, useSmoothPillWidth, PILL_WINDOW_MS, computeTargetBox, prefersReducedMotion, useUnifiedMorph };
  },
});
