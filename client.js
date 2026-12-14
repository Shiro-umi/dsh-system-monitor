/**
 * macOS 系统与会话监控插件的客户端入口。
 *
 * 功能代码按职责拆分为同包分包（client.*.js），由 DSH 客户端模块系统按依赖加载。
 * 入口只负责装载样式、词典和 Dock 组件并注册插件。
 */
window.__ModuleLoader__.load({
  id: 'dsh-system-monitor',
  deps: [
    './client.locales.js',
    './client.styles.js',
    './client.runtime.js',
    './client.morph.js',
    './client.stats.js',
    './client.session.js',
    './client.system-cards.js',
    './client.usage-cards.js',
    './client.speed-card.js',
    './client.dock.js',
  ],
  factory(require) {
    const { NS, zh, en } = require('./client.locales.js');
    const { STYLES } = require('./client.styles.js');
    const { DockEntry } = require('./client.dock.js');

    return {
      inject: ['slots', 'locale', 'connection'],
      apply(ctx) {
        ctx.effect(() => {
          if (typeof document === 'undefined' || !document.head) return;
          const styleId = 'dsh-system-monitor-style';
          const prev = document.getElementById(styleId);
          if (prev) prev.remove();
          const el = document.createElement('style');
          el.id = styleId;
          el.textContent = STYLES;
          document.head.appendChild(el);
          return () => {
            if (el.parentNode) el.parentNode.removeChild(el);
          };
        }, 'system-monitor: 样式');
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'system-monitor: 词典');
        ctx.effect(() => {
          const saved = new Map();
          let patching = false;
          const patch = () => {
            if (patching) return;
            try {
              const chatLocales = ctx.locale.dicts?.get('chat');
              if (!chatLocales) return;
              let changed = false;
              for (const [loc, entries] of chatLocales.entries()) {
                if (entries && typeof entries['stats.cacheHit'] === 'string' && entries['stats.cacheHit'] !== '{percent}%') {
                  if (!saved.has(loc)) saved.set(loc, entries['stats.cacheHit']);
                  entries['stats.cacheHit'] = '{percent}%';
                  changed = true;
                }
              }
              if (changed && typeof ctx.locale.publish === 'function') {
                patching = true;
                try {
                  ctx.locale.publish(ctx.locale.getLocale().active, false);
                } finally {
                  patching = false;
                }
              }
            } catch {
              // locale 内部字段不可访问时降级跳过，不影响插件启动。
            }
          };
          patch();
          const unsub = typeof ctx.locale.subscribe === 'function' ? ctx.locale.subscribe(patch) : () => {};
          return () => {
            unsub();
            try {
              const chatLocales = ctx.locale.dicts?.get('chat');
              if (!chatLocales) return;
              let restored = false;
              for (const [loc, orig] of saved.entries()) {
                const entries = chatLocales.get(loc);
                if (entries) {
                  entries['stats.cacheHit'] = orig;
                  restored = true;
                }
              }
              if (restored && typeof ctx.locale.publish === 'function') {
                ctx.locale.publish(ctx.locale.getLocale().active, false);
              }
            } catch {
              // 忽略恢复失败。
            }
          };
        }, 'system-monitor: 精简缓存命中文字');
        const t = ctx.locale.bind(NS);
        const tChat = ctx.locale.bind('chat');
        const tConv = ctx.locale.bind('conversation');
        ctx.slots.inject('conversation.composer.dock', function* () {
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'activity',
            priority: -1,
            order: 0,
          }, () => null);
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'usage',
            priority: -1,
            order: 1,
          }, () => null);
          yield ctx.slots.register({
            name: 'conversation.composer.dock',
            id: 'system-monitor',
            order: 10,
            locale: NS,
            inject: () => ({ connection: ctx.connection, t, tChat, tConv }),
          }, DockEntry);
        });
      },
    };
  },
});
