window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  chunk: 'client.styles.js',
  deps: [],
  factory(require) {

    const STYLES = `
/* 隐藏右侧原本独立的 ContextMeter，已合并入 usage 胶囊（保留旧哈希同时补稳定语义选择器，避免 DSH 升级改类名后露出来） */
[data-composer-dock] > .X0HXfW_root, [data-composer-dock] > span:has(> button[aria-haspopup="dialog"] > svg[viewBox="0 0 14 14"]), [data-composer-stat="activity"], [data-composer-stat="usage"] { display: none !important; }
.sm-dock { position: relative; display: flex; align-items: center; gap: 4px; }

/* 胶囊公共基底：宽度变化、背景色变化全部走三次贝塞尔曲线动画 */
.sm-ctx-pill, .sm-tok-pill, .sm-spd-pill, .sm-btn {
  position: relative; z-index: 1; box-sizing: border-box; height: 24px;
  border-radius: var(--dsw-radius-sm);
  opacity: 1;
  background-color: var(--dsw-alias-bg-base); border: none;
  font-family: var(--dsw-font-family);
  font-variant-numeric: tabular-nums;
  cursor: grab; overflow: hidden; user-select: none; touch-action: none;
  will-change: width, transform;
  padding: 0;
  display: inline-flex; align-items: center;
  transition:
    width 1000ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
    background-color 480ms cubic-bezier(0.05, 0.52, 0.12, 1),
    color 480ms cubic-bezier(0.05, 0.52, 0.12, 1),
    box-shadow 220ms ease;
}
.sm-ctx-pill:hover, .sm-tok-pill:hover, .sm-spd-pill:hover, .sm-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  transition:
    width 1000ms cubic-bezier(0.25, 0.46, 0.45, 0.94),
    background-color 180ms cubic-bezier(0.12, 1, 0.22, 1),
    color 180ms cubic-bezier(0.12, 1, 0.22, 1),
    box-shadow 220ms ease;
}
.sm-pill-inner {
  display: inline-flex; align-items: center; white-space: nowrap;
  pointer-events: none; box-sizing: border-box;
}
/* 其他槽位上的胶囊在拖放过程中的自动避让贝塞尔过渡 */
.sm-ctx-pill[data-dodging="true"], .sm-tok-pill[data-dodging="true"], .sm-spd-pill[data-dodging="true"], .sm-btn[data-dodging="true"] {
  transition:
    width 460ms cubic-bezier(0.07, 0.76, 0.16, 1),
    transform 320ms cubic-bezier(0.12, 0.8, 0.2, 1),
    background-color 480ms cubic-bezier(0.05, 0.52, 0.12, 1),
    color 480ms cubic-bezier(0.05, 0.52, 0.12, 1);
}
/* 松手后自动吸附落入目标网格槽位的贝塞尔过渡 */
.sm-ctx-pill[data-snapping="true"], .sm-tok-pill[data-snapping="true"], .sm-spd-pill[data-snapping="true"], .sm-btn[data-snapping="true"] {
  z-index: 60;
  opacity: 1 !important;
  background-color: var(--dsw-alias-bg-base) !important;
  transition:
    width 460ms cubic-bezier(0.07, 0.76, 0.16, 1),
    transform 300ms cubic-bezier(0.12, 0.82, 0.18, 1),
    background-color 300ms cubic-bezier(0.05, 0.48, 0.12, 1),
    box-shadow 280ms ease;
}
/* 拖放进行中：100% 实心不透明背景（绝不半透明透出底下正在避让的胶囊） */
.sm-ctx-pill[data-dragging="true"], .sm-tok-pill[data-dragging="true"], .sm-spd-pill[data-dragging="true"], .sm-btn[data-dragging="true"] {
  cursor: grabbing;
  z-index: 60;
  opacity: 1 !important;
  background-color: color-mix(in srgb, var(--dsw-alias-bg-base) 90%, var(--dsw-alias-label-primary) 10%) !important;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.22), 0 0 0 0.5px var(--dsw-alias-border-l1);
  transition: width 460ms cubic-bezier(0.07, 0.76, 0.16, 1), box-shadow 180ms ease;
}
.sm-ctx-pill:focus-visible, .sm-tok-pill:focus-visible, .sm-spd-pill:focus-visible, .sm-btn:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color);
  outline-offset: -1px;
}
.sm-ctx-pill-hidden, .sm-tok-pill-hidden, .sm-spd-pill-hidden, .sm-btn-hidden {
  visibility: hidden; pointer-events: none;
}

/* Context 胶囊（5x3 纵向填充微网格 + 百分比） */
.sm-ctx-pill {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; font-weight: 600; line-height: 24px; white-space: nowrap;
}
.sm-ctx-pct { color: var(--dsw-alias-label-primary); font-weight: 600; font-size: 12px; }
.sm-ctx-unit { font-size: 10px; font-weight: 400; color: var(--dsw-alias-label-secondary); margin-left: 1px; }

/* Token 用量胶囊（严格对齐原生 Usage 投影；流式期间数字实时平滑滚动） */
.sm-tok-pill {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; font-weight: 600; line-height: 24px; white-space: nowrap;
  transition:
    width 160ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 480ms cubic-bezier(0.05, 0.52, 0.12, 1),
    color 480ms cubic-bezier(0.05, 0.52, 0.12, 1),
    box-shadow 220ms ease;
}
.sm-tok-arrow-wrap {
  position: relative; display: inline-flex; align-items: center; overflow: hidden;
  width: 15.5px; height: 12px; flex: none;
  will-change: width, opacity;
  transition:
    width 460ms cubic-bezier(0.07, 0.76, 0.16, 1),
    opacity 360ms cubic-bezier(0.07, 0.76, 0.16, 1);
}
.sm-tok-arrow-wrap[data-collapse="true"] {
  width: 0px;
  opacity: 0;
}
.sm-tok-stack-svg {
  position: absolute; left: 0; top: 0.5px;
  width: 11px; height: 11px; flex: none;
  color: var(--dsw-alias-label-tertiary);
  opacity: 1; transform: scale(1);
  transition:
    opacity 220ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-tok-arrow-wrap[data-idle="false"] .sm-tok-stack-svg {
  opacity: 0; transform: scale(0.82);
}
.sm-tok-arrow-svg {
  position: absolute; left: 0; top: 0.5px;
  width: 11px; height: 11px; flex: none;
  color: var(--dsw-alias-label-primary);
  transform-origin: 50% 50%;
  opacity: 1; transform: rotate(0deg) scale(1);
  will-change: transform, opacity;
  transition:
    transform 560ms cubic-bezier(0.07, 0.76, 0.16, 1),
    opacity 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-tok-arrow-svg[data-dir="down"] {
  transform: rotate(180deg) scale(1);
}
.sm-tok-arrow-wrap[data-idle="true"] .sm-tok-arrow-svg {
  opacity: 0; transform: rotate(0deg) scale(0.82);
}
.sm-tok-arrow-wrap[data-idle="true"] .sm-tok-arrow-svg[data-dir="down"] {
  transform: rotate(180deg) scale(0.82);
}
.sm-tok-arrow-up, .sm-tok-arrow-down {
  font-size: 10px; font-weight: 500;
  color: var(--dsw-alias-label-tertiary);
}
.sm-tok-reading {
  display: inline-flex; align-items: baseline;
}
.sm-tok-num {
  color: var(--dsw-alias-label-primary);
  font-weight: 600; font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.sm-tok-unit {
  color: var(--dsw-alias-label-secondary);
  font-weight: 400; font-size: 10px; margin-left: 1px;
}
.sm-pill-echo-tok { gap: 0px; padding: 0 8px; }

/* CPU / GPU / 内存 胶囊（固定宽度） */
.sm-btn { display: block; width: 72px; padding: 0; }
.sm-btn[data-metric="memory"] { width: 84px; }
.sm-btn canvas { position: absolute; left: 0; right: 0; top: 3px; bottom: 3px; width: 100%; height: calc(100% - 6px); display: block; }
.sm-btn-text {
  position: absolute; left: 6px; top: 0; bottom: 0;
  display: flex; align-items: baseline; gap: 4px; pointer-events: none;
  line-height: 24px;
  text-shadow: 0 0 4px var(--dsw-alias-bg-base), 0 0 2px var(--dsw-alias-bg-base);
}
.sm-btn-label { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.sm-btn-value { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary); }
.sm-btn-unit { font-size: 10px; font-weight: 400; color: var(--dsw-alias-label-secondary); margin-left: 1px; }
.sm-low { font-size: 11px; color: var(--dsw-alias-label-tertiary); margin-left: 4px; }

/* 5x3 胶囊内微网格与 20x5 展开态正方形大网格（纵向优先填充 grid-auto-flow: column） */
.sm-brick-grid {
  display: grid;
  grid-template-columns: repeat(5, 3px);
  grid-template-rows: repeat(3, 3px);
  grid-auto-flow: column;
  gap: 1.5px;
  width: 21px; height: 12px;
  flex: none;
}
.sm-brick-cell {
  border-radius: 1px;
  background: var(--dsw-alias-border-l2);
  opacity: 0.55;
  transition: background-color 1000ms cubic-bezier(0.25, 0.46, 0.45, 0.94), opacity 1000ms cubic-bezier(0.25, 0.46, 0.45, 0.94);
}
.sm-brick-sys { background: var(--dsw-static-blue-450, #3b82f6); opacity: 0.92; }
.sm-brick-tools { background: #f59e0b; opacity: 0.92; }
.sm-brick-msg { background: var(--dsw-alias-label-primary); opacity: 0.88; }
.sm-brick-used { background: var(--dsw-alias-label-primary); opacity: 0.85; }
/* 未展开胶囊上的 5x3 微网格统一采用克制单色明暗层级 */
.sm-brick-grid .sm-brick-sys,
.sm-brick-grid .sm-brick-tools,
.sm-brick-grid .sm-brick-msg,
.sm-brick-grid .sm-brick-used {
  background: var(--dsw-alias-label-primary);
  opacity: 0.78;
}

/* 20x5 正方形大网格：预计算固定宽度 277px、高度 67px（单格 11x11px 正方形，间距 3px），仅左侧对齐锚点，绝不随卡片宽度缩放 */
.sm-bricks-dense {
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(20, 11px);
  grid-template-rows: repeat(5, 11px);
  gap: 3px;
  width: 277px; height: 67px;
  margin: 12px 0 14px;
  flex: none;
}
.sm-bricks-dense .sm-brick-cell {
  width: 11px; height: 11px;
  border-radius: 2.2px;
}

/* 4 个胶囊完全共用的浮窗外壳与内部统一流式入场结构 */
.sm-popup {
  position: fixed; left: 0; top: 0; z-index: 9999; box-sizing: border-box;
  background: transparent;
  font-family: var(--dsw-font-family);
  will-change: transform, width, height, border-radius;
}
.sm-popup-clip {
  position: absolute; inset: 0;
  border-radius: inherit;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
  will-change: clip-path, border-radius, background-color, backdrop-filter;
}
/* 胶囊原位回声层：在展开起点与收起终点与原胶囊 1:1 对齐，随 pillAlpha 淡出/淡入 */
.sm-pill-echo {
  position: absolute; left: 0; top: 0; height: 24px;
  display: flex; align-items: center;
  pointer-events: none;
  will-change: opacity;
}
.sm-pill-echo-ctx { gap: 6px; padding: 0 7px; }
/* 展开卡片内容层：所有文字与网格图/柱状图均在同一坐标系内，左对齐 24px 锚点、固定 277px 内容宽，按同一条位移与透明度曲线同步入场/出场 */
.sm-popup-body {
  box-sizing: border-box;
  width: 325px;
  padding: 20px 24px 20px;
  transform-origin: left top;
  will-change: transform, opacity;
}
.sm-head-row {
  display: flex; align-items: center; justify-content: space-between;
  height: 18px;
}
.sm-title {
  font-size: 13px; font-weight: 600; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.sm-close {
  border: none; background: transparent; cursor: pointer; padding: 0;
  width: 22px; height: 22px; display: grid; place-items: center;
  font-size: 17px; line-height: 1; color: var(--dsw-alias-label-tertiary);
  border-radius: var(--dsw-radius-sm);
  transition: background-color 160ms ease, color 160ms ease;
}
.sm-close:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

/* 5 个弹窗统一的 Hero 读数行（固定 277px 宽，左 40px 大数字，右副标题/双行栈，严禁溢出） */
.sm-hero-row {
  width: 277px; box-sizing: border-box;
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 8px; margin-top: 6px;
}
.sm-hero-row[data-stacked="true"] {
  align-items: flex-end;
}
.sm-big {
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
  line-height: 1; white-space: nowrap; flex: none;
}
.sm-big-num { font-size: 40px; font-weight: 600; letter-spacing: -0.03em; }
.sm-big-unit { font-size: 14px; font-weight: 500; color: var(--dsw-alias-label-secondary); margin-left: 3px; }
.sm-hero-sub {
  min-width: 0; max-width: 100%;
  font-size: 12px; font-weight: 400; line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  text-align: right; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis;
}
.sm-hero-sub-stack {
  min-width: 0; max-width: 100%;
  display: flex; flex-direction: column; align-items: flex-end;
  gap: 2px; padding-bottom: 2px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.sm-hero-sub-primary {
  max-width: 100%;
  font-size: 11.5px; font-weight: 400; line-height: 14px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.sm-hero-sub-secondary {
  max-width: 100%;
  font-size: 11px; font-weight: 400; line-height: 14px;
  color: var(--dsw-alias-label-tertiary);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

/* 系统监控固定 277px 宽柱状图容器（仅左侧对齐锚点，宽度不随卡片变） */
.sm-sys-chart-box {
  position: relative;
  width: 277px; height: 112px;
  margin-top: 10px;
}
.sm-sys-chart-box canvas {
  position: absolute; inset: 0; width: 100%; height: 100%; display: block;
}
.sm-axis { display: flex; justify-content: space-between; width: 277px; margin-top: 6px; font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.sm-procs { width: 277px; margin-top: 14px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.sm-procs-title { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-tertiary); margin-bottom: 6px; }
.sm-row { display: flex; align-items: baseline; gap: 10px; padding: 4px 0; font-size: 12px; line-height: 17px; }
.sm-row-i { width: 12px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; flex: none; }
.sm-row-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.sm-row-v { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; flex: none; }
.sm-empty { font-size: 12px; color: var(--dsw-alias-label-tertiary); padding: 4px 0; }

/* Context 浮窗明细列表（同样固定 277px 宽左对齐） */
.sm-merged-dl {
  width: 277px;
  display: grid;
  grid-template-columns: minmax(84px, auto) minmax(0, 1fr);
  row-gap: 7px; column-gap: 16px;
  margin: 0;
  font-size: 12px; line-height: 18px;
}
.sm-merged-dl dt {
  margin: 0; color: var(--dsw-alias-label-secondary); font-weight: 400;
  display: inline-flex; align-items: center; gap: 7px;
}
.sm-merged-dl dd {
  margin: 0; text-align: right; color: var(--dsw-alias-label-primary);
  font-weight: 500; font-variant-numeric: tabular-nums;
}
.sm-merged-pct-sub {
  color: var(--dsw-alias-label-tertiary); font-weight: 400; font-size: 11px;
  margin-left: 6px; display: inline-block; min-width: 28px;
}
.sm-merged-dot { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.sm-merged-rule { width: 277px; border-top: 0.5px solid var(--dsw-alias-border-l2); margin: 14px 0 12px; }
.sm-cache-header { width: 277px; display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
.sm-cache-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.sm-cache-hit-badge { display: inline-flex; align-items: baseline; gap: 5px; font-variant-numeric: tabular-nums; }
.sm-cache-hit-label { font-size: 11px; color: var(--dsw-alias-label-tertiary); font-weight: 400; }
.sm-cache-hit-num { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); letter-spacing: -0.01em; }
/* 用量与速度卡片共用的明细列表、分隔区和 2x2 指标网格（只有细线与留白，无嵌套卡片） */
.sm-card-section {
  width: 277px; margin-top: 12px; box-sizing: border-box;
}
.sm-stat-dl {
  width: 277px; margin: 0; display: flex; flex-direction: column;
  font-size: 12px; line-height: 18px;
}
.sm-stat-row {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 16px; padding: 5px 0;
}
.sm-stat-row dt { margin: 0; color: var(--dsw-alias-label-secondary); font-weight: 400; white-space: nowrap; }
.sm-stat-row dd { margin: 0; color: var(--dsw-alias-label-primary); font-weight: 500; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.sm-stat-row-split { margin-top: 6px; }
.sm-stat-row-total { margin-top: 6px; }
.sm-stat-row-total dt { color: var(--dsw-alias-label-primary); font-weight: 600; }
.sm-stat-row-total dd { font-weight: 600; font-size: 13px; }
.sm-stat-grid {
  width: 277px; margin-top: 14px; box-sizing: border-box;
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px; row-gap: 12px;
}
.sm-stat-cell { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.sm-stat-label { font-size: 11px; line-height: 14px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sm-stat-value { font-size: 13px; line-height: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sm-stat-unit { font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-secondary); margin-left: 3px; }

/* Token 速度胶囊（固定 76px 宽，介于 CPU 72px 与 MEM 84px 之间，留足 4 字符速度余量且消除横移抖动） */
.sm-spd-pill {
  width: 76px; justify-content: center;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px; font-weight: 600; line-height: 24px; white-space: nowrap;
}
.sm-spd-pill-inner {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  padding: 0 6px; width: 100%; box-sizing: border-box; pointer-events: none;
}
.sm-spd-icon {
  width: 11px; height: 11px; flex: none;
  color: var(--dsw-alias-label-tertiary);
  transition: color 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-spd-icon[data-live="true"] { color: var(--dsw-alias-label-primary); }
.sm-spd-num {
  color: var(--dsw-alias-label-primary);
  font-weight: 600; font-size: 12px; font-variant-numeric: tabular-nums;
  transition: color 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-spd-num[data-est="true"] { color: var(--dsw-alias-label-secondary); }
.sm-spd-unit { color: var(--dsw-alias-label-secondary); font-weight: 400; font-size: 10px; margin-left: 1px; }
.sm-pill-echo-spd { width: 76px; justify-content: center; gap: 4px; padding: 0 6px; box-sizing: border-box; }

/* Speed 浮窗标题行与非按钮墙分段切换器 */
.sm-head-row-tok { height: 24px; }
.sm-head-row-spd { height: 24px; gap: 8px; }
.sm-head-right { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.sm-seg {
  display: inline-flex; align-items: center; padding: 2px; height: 22px; box-sizing: border-box;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-border-l2) 55%, transparent);
}
.sm-seg-tab {
  appearance: none; border: none; background: transparent; cursor: pointer;
  height: 18px; padding: 0 7px; border-radius: calc(var(--dsw-radius-sm) - 2px);
  font-family: inherit; font-size: 11px; font-weight: 500; line-height: 18px; white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  transition: background-color 180ms cubic-bezier(0.22, 1, 0.36, 1), color 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-seg-tab:hover { color: var(--dsw-alias-label-secondary); }
.sm-seg-tab[aria-selected="true"] {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
.sm-seg-tab:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color);
  outline-offset: -1px;
}

/* Speed 16 步速度柱状图与均值虚线 */
.sm-spd-chart-head {
  width: 277px; margin: 12px 0 6px;
  display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
  font-size: 11px; line-height: 14px; color: var(--dsw-alias-label-tertiary);
}
.sm-spd-chart-head strong { font-weight: 500; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sm-spd-chart-wrap {
  position: relative; width: 277px; height: 54px;
  margin: 0 0 12px;
}
.sm-spd-bars {
  width: 277px; height: 54px;
  display: grid; grid-template-columns: repeat(16, 1fr); gap: 3px; align-items: end;
}
.sm-spd-bar-col { height: 100%; display: flex; align-items: flex-end; }
.sm-spd-bar {
  width: 100%; border-radius: 1.5px;
  background: var(--dsw-alias-label-primary); opacity: 0.82;
  transition: height 480ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.sm-spd-bar[data-latest="true"] { opacity: 0.96; }
.sm-spd-bar-empty { width: 100%; height: 3px; border-radius: 1.5px; background: var(--dsw-alias-border-l2); opacity: 0.45; }
.sm-spd-avg-line {
  position: absolute; left: 0; right: 0; height: 0; pointer-events: none;
  border-top: 1px dashed color-mix(in srgb, var(--dsw-alias-label-tertiary) 65%, transparent);
}


/* 分模型双行紧凑排行列表（带滚动裁切保护，零嵌套卡片） */
.sm-model-section { width: 277px; margin-top: 14px; box-sizing: border-box; }
.sm-model-section-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 4px; }
.sm-model-section-title { font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-tertiary); }
.sm-model-list {
  width: 277px; max-height: 220px; overflow-y: auto; scrollbar-gutter: stable;
  display: flex; flex-direction: column; padding-right: 2px; box-sizing: border-box;
}
.sm-model-list-compact { max-height: 124px; }
.sm-model-item { display: flex; flex-direction: column; gap: 5px; padding: 7px 0; }
.sm-model-item:first-child { padding-top: 2px; }
.sm-model-item:last-child { padding-bottom: 2px; }
.sm-model-list-compact .sm-model-item { gap: 4px; padding: 5px 0; }
.sm-model-top { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; line-height: 17px; }
.sm-model-rank { width: 16px; font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; flex: none; }
.sm-model-active-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-primary); flex: none; }
.sm-model-active-dot[data-active="false"] { visibility: hidden; }
.sm-model-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); font-weight: 500; }
.sm-model-tps { flex: none; color: var(--dsw-alias-label-primary); font-weight: 600; font-size: 13px; line-height: 17px; font-variant-numeric: tabular-nums; }
.sm-model-tps-unit { font-size: 11px; font-weight: 400; color: var(--dsw-alias-label-secondary); margin-left: 2px; }
.sm-model-sub { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-left: 34px; }
.sm-model-bar-track { flex: 1; height: 3px; border-radius: 2px; background: var(--dsw-alias-border-l2); overflow: hidden; }
.sm-model-bar-fill { height: 100%; border-radius: 2px; background: var(--dsw-alias-label-primary); opacity: 0.78; transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1); }
.sm-model-meta { flex: none; font-size: 11px; line-height: 14px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* 底部固定操作栏与状态提示 */
.sm-spd-footer {
  width: 277px; margin-top: 10px;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary);
}
.sm-spd-actions { display: inline-flex; align-items: center; gap: 8px; }
.sm-spd-link {
  appearance: none; border: none; background: transparent; padding: 2px 4px; cursor: pointer;
  border-radius: 4px; font-family: inherit; font-size: 11px; font-weight: 500;
  color: var(--dsw-alias-label-secondary);
  transition: background-color 160ms ease, color 160ms ease;
}
.sm-spd-link:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.sm-spd-link:disabled { opacity: 0.45; cursor: default; }
.sm-spd-link-danger { color: var(--dsw-alias-label-primary); font-weight: 600; }
.sm-spd-state { width: 277px; padding: 14px 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sm-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

@media (prefers-reduced-motion: reduce) {
  .sm-ctx-pill, .sm-tok-pill, .sm-spd-pill, .sm-btn,
  .sm-tok-arrow-wrap, .sm-tok-stack-svg, .sm-tok-arrow-svg,
  .sm-brick-cell, .sm-spd-bar, .sm-model-bar-fill, .sm-seg-tab {
    transition: none !important;
  }
}
`;
    return { STYLES };
  },
});
