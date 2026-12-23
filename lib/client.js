/* dsh-reply-suggestion client bundle: hand-written IIFE, no build step. */
(function (root) {
  'use strict';
  if (!root) return;
  var loader = root.__ModuleLoader__;
  if (!loader || typeof loader.load !== 'function') return;

  loader.load({
    id: 'dsh-reply-suggestion',
    factory: function (require) {
      var module = { exports: {} };
      var exports = module.exports;
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

      exports.inject = ['slots'];
      var noop = function () {};
      exports.apply = noop;

      var React = null;
      try {
        React = require('react');
      } catch (error) {
        React = null;
      }
      if (React && React.default && typeof React.createElement !== 'function' && typeof React.default.createElement === 'function') {
        React = React.default;
      }
      if (!React || typeof React.createElement !== 'function' || typeof React.useEffect !== 'function') {
        return module.exports;
      }

      var h = React.createElement;
      var SSE_PATH = '/__dsh-reply-suggestion/events';
      var EventSourceCtor = root.EventSource;

      var SUGGESTION_ROOT_STYLE = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        maxWidth: '100%',
        minWidth: 0,
        verticalAlign: 'top',
        color: 'var(--dsw-alias-label-caption, var(--dsw-alias-label-secondary, #757575))',
        pointerEvents: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        lineHeight: 'inherit',
      };
      var SUGGESTION_TEXT_STYLE = {
        display: 'block',
        minWidth: 0,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      };
      var KEYCAP_STYLE = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
        flex: '0 0 auto',
        boxSizing: 'border-box',
        height: '20px',
        padding: '0 6px',
        border: '1px solid color-mix(in srgb, currentColor 25%, transparent)',
        borderRadius: '5px',
        background: 'color-mix(in srgb, currentColor 3%, transparent)',
        fontFamily: 'inherit',
        fontSize: '11px',
        fontWeight: 500,
        lineHeight: '1',
        letterSpacing: '0.01em',
        whiteSpace: 'nowrap',
      };
      var COUNT_BADGE_STYLE = {
        flex: '0 0 auto',
        fontSize: '11px',
        fontVariantNumeric: 'tabular-nums',
        opacity: 0.72,
        letterSpacing: '0.02em',
      };

      function renderTabKeycap(key) {
        var icon = h(
          'svg',
          {
            width: 11,
            height: 11,
            viewBox: '0 0 12 12',
            fill: 'none',
            'aria-hidden': 'true',
            focusable: 'false',
            style: { display: 'block', flex: '0 0 auto' },
          },
          h('path', {
            d: 'M1.4 6h6.9M5.9 3.2 8.7 6 5.9 8.8M10.1 2.3v7.4',
            stroke: 'currentColor',
            strokeWidth: 1.25,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }),
        );
        return h('span', { key: key, 'data-reply-suggestion-key': '', style: KEYCAP_STYLE }, icon, h('span', null, 'Tab'));
      }

      function renderCycleKeycap(key) {
        return h('span', { key: key, 'data-reply-suggestion-key': 'cycle', style: KEYCAP_STYLE }, 'Alt ↕');
      }

      /** 把快照条目（或 slot 的 matched）归一为去空白后的候选文本数组。 */
      function normalizeTexts(raw) {
        if (!raw || typeof raw !== 'object') return [];
        var texts = [];
        if (typeof raw.text === 'string' && raw.text.trim()) texts.push(raw.text.trim());
        if (Array.isArray(raw.alternatives)) {
          for (var i = 0; i < raw.alternatives.length; i += 1) {
            var alt = raw.alternatives[i];
            if (typeof alt === 'string' && alt.trim()) texts.push(alt.trim());
          }
        }
        return texts;
      }

      /** 每个会话当前浏览到第几条候选；仅对同一批 id 有效，新一批回到第 0 条。 */
      var activeIndices = new Map();
      var indexListeners = new Set();

      function readIndex(sessionId, itemId, count) {
        if (!sessionId || !itemId || count < 2) return 0;
        var state = activeIndices.get(sessionId);
        if (!state || state.id !== itemId) return 0;
        return ((state.index % count) + count) % count;
      }

      function notifyIndexListeners() {
        for (var listener of Array.from(indexListeners)) {
          try { listener(); } catch (error) { /* 单个组件异常不影响其它订阅者 */ }
        }
      }

      function setIndex(sessionId, itemId, index, count) {
        if (!sessionId || !itemId || count < 2) return;
        var normalized = ((index % count) + count) % count;
        var current = activeIndices.get(sessionId);
        if (current && current.id === itemId && current.index === normalized) return;
        activeIndices.set(sessionId, { id: itemId, index: normalized });
        notifyIndexListeners();
      }

      /** 作为 conversation.input.placeholder 链的条目，仅在当前会话有建议时返回内容。 */
      function SuggestionPlaceholder(props) {
        var item = props && props.matched;
        // hooks 必须无条件调用；切换候选时通过计数器触发重渲染。
        var tickState = React.useState(0);
        var setTick = tickState[1];
        React.useEffect(function () {
          var listener = function () { setTick(function (n) { return n + 1; }); };
          indexListeners.add(listener);
          return function () { indexListeners.delete(listener); };
        }, []);
        if (!item || typeof item.id !== 'string') return null;
        var texts = normalizeTexts(item);
        if (texts.length === 0) return null;
        // 尽量从 matched 拿到 sessionId；缺省时用 slot 的 owner，再缺省则无法轮换（始终显示第 0 条）。
        var matchedSession = typeof item.sessionId === 'string' && item.sessionId
          ? item.sessionId
          : (typeof props.sessionId === 'string' ? props.sessionId : '');
        var count = texts.length;
        var index = readIndex(matchedSession, item.id, count);
        var text = texts[index] || texts[0];
        var children = [h('span', { key: 'text', style: SUGGESTION_TEXT_STYLE }, text)];
        if (count > 1) {
          children.push(h('span', { key: 'count', 'data-reply-suggestion-count': '', style: COUNT_BADGE_STYLE, 'aria-hidden': 'true' }, (index + 1) + '/' + count));
          children.push(renderCycleKeycap('cycle'));
        }
        children.push(renderTabKeycap('tab'));
        return h(
          'span',
          {
            'data-reply-suggestion': '',
            'data-reply-suggestion-id': item.id,
            'data-reply-suggestion-index': index,
            title: count > 1
              ? '按 Alt+↑ 或 Alt+↓ 切换候选；按 Tab 采纳当前候选'
              : '按 Tab 采纳建议回复',
            style: SUGGESTION_ROOT_STYLE,
          },
          children,
        );
      }

      /** 记录每个会话的 inputActions 与其输入框卡片，供全局 Tab 捕获使用。 */
      function ComposerProbe(props) {
        var hostRef = React.useRef(null);
        var sessionId = props && props.sessionId;
        var inputActions = props && props.inputActions;

        React.useEffect(function () {
          var host = hostRef.current;
          if (!host || typeof sessionId !== 'string' || !sessionId) return undefined;
          if (!inputActions || typeof inputActions.setDraft !== 'function') return undefined;
          var entry = {
            sessionId: sessionId,
            inputActions: inputActions,
            host: host,
            getCard: function () {
              return host.closest ? host.closest('[data-composer-card]') : null;
            },
          };
          composers.set(sessionId, entry);
          return function () {
            if (composers.get(sessionId) === entry) composers.delete(sessionId);
          };
        }, [sessionId, inputActions]);

        // 放在 conversation.input.overlay 中：不覆盖原生 placeholder，只做无交互能力的探针。
        return h('span', {
          'data-reply-suggestion-probe': '',
          'aria-hidden': 'true',
          hidden: true,
          ref: hostRef,
          style: { display: 'none' },
        });
      }

      var disposed = true;
      var activeCtx = null;
      var eventSource = null;
      var placeholderInjectDispose = null;
      var overlayInjectDispose = null;
      var suggestions = new Map();
      var dismissed = new Set();
      var composers = new Map();

      function safeDispose(dispose) {
        if (typeof dispose !== 'function') return;
        try { dispose(); } catch (error) { /* 已卸载或声明崩溃时忽略 */ }
      }

      function disposePlaceholderRegistration() {
        var dispose = placeholderInjectDispose;
        placeholderInjectDispose = null;
        safeDispose(dispose);
      }

      /**
       * 把当前建议快照绑定到 placeholder 链。建议变化时重建链注册，确保 select 看到最新数据。
       * 即使暂时未声明 conversation.input.placeholder，也会经 slots.inject 等到声明后再挂载。
       */
      function syncSlots() {
        disposePlaceholderRegistration();
        if (disposed || !activeCtx || suggestions.size === 0) return;
        var slots = activeCtx.slots;
        if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return;
        var snapshot = new Map(suggestions);
        try {
          placeholderInjectDispose = slots.inject('conversation.input.placeholder', function () {
            return slots.register({
              name: 'conversation.input.placeholder',
              priority: -100,
              select: function (owner) {
                if (!owner || typeof owner.sessionId !== 'string') return null;
                var item = snapshot.get(owner.sessionId);
                return item ? {
                  id: item.id,
                  text: item.texts[0],
                  alternatives: item.texts.slice(1),
                  sessionId: owner.sessionId,
                } : null;
              },
            }, SuggestionPlaceholder);
          });
        } catch (error) {
          placeholderInjectDispose = null;
        }
      }

      function sameSuggestions(left, right) {
        if (left.size !== right.size) return false;
        for (var pair of left) {
          var other = right.get(pair[0]);
          if (!other || other.id !== pair[1].id) return false;
          if (other.texts.length !== pair[1].texts.length) return false;
          for (var i = 0; i < pair[1].texts.length; i += 1) {
            if (other.texts[i] !== pair[1].texts[i]) return false;
          }
        }
        return true;
      }

      function applySnapshot(payload) {
        if (!payload || payload.type !== 'suggestions') return;
        if (!payload.suggestions || typeof payload.suggestions !== 'object' || Array.isArray(payload.suggestions)) return;

        var next = new Map();
        var activeIds = new Set();
        var sessionIds = Object.keys(payload.suggestions);
        for (var i = 0; i < sessionIds.length; i += 1) {
          var sessionId = sessionIds[i];
          var raw = payload.suggestions[sessionId];
          if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
          var texts = normalizeTexts(raw);
          if (texts.length === 0) continue;
          activeIds.add(raw.id);
          if (dismissed.has(raw.id)) continue;
          next.set(sessionId, { id: raw.id, texts: texts });
        }
        // 只为仍在宿主快照里的建议保留“已采纳”标记，防止集合无限增长。
        for (var id of Array.from(dismissed)) {
          if (!activeIds.has(id)) dismissed.delete(id);
        }
        // 丢弃不属于当前批次的浏览位置，避免新一批沿用旧下标。
        for (var entry of Array.from(activeIndices)) {
          var current = next.get(entry[0]);
          if (!current || current.id !== entry[1].id) activeIndices.delete(entry[0]);
        }
        var changed = !sameSuggestions(suggestions, next);
        suggestions = next;
        if (changed) syncSlots();
      }

      function closestFrom(node, selector) {
        if (!node || typeof node.closest !== 'function') return null;
        try { return node.closest(selector); } catch (error) { return null; }
      }

      function safeErrorName(error) {
        return error && typeof error.name === 'string' && error.name ? error.name : 'Error';
      }

      /** 捕获阶段拦截 Tab：仅在当前焦点输入框的原生 placeholder 区正显示建议时采纳。 */
      function onKeyDown(event) {
        if (disposed || !event) return;
        var isTab = event.key === 'Tab';
        var isCycle = (event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.altKey === true;
        if (!isTab && !isCycle) return;
        if (event.ctrlKey || event.metaKey) return;
        if (isTab && (event.shiftKey || event.altKey)) return;
        if (isCycle && event.shiftKey) return;
        if (event.isComposing || event.defaultPrevented) return;

        var activeElement = root.document && root.document.activeElement;
        var inputElement = closestFrom(activeElement, '[data-composer-input]');
        if (!inputElement) return;

        var found = null;
        for (var pair of suggestions) {
          var sessionId = pair[0];
          var item = pair[1];
          var composer = composers.get(sessionId);
          if (!composer) continue;
          var card = composer.getCard();
          if (!card || typeof card.contains !== 'function' || !card.contains(inputElement)) continue;
          var placeholder = card.querySelector('[data-composer-placeholder] [data-reply-suggestion]');
          if (!placeholder) continue;
          found = { sessionId: sessionId, item: item, composer: composer };
          break;
        }
        if (!found) return;

        var count = found.item.texts.length;
        if (isCycle) {
          if (count < 2) return;
          event.preventDefault();
          event.stopPropagation();
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
          var direction = event.key === 'ArrowDown' ? 1 : -1;
          var current = readIndex(found.sessionId, found.item.id, count);
          setIndex(found.sessionId, found.item.id, current + direction, count);
          return;
        }

        // Tab 采纳当前展示的那一条候选。
        var index = readIndex(found.sessionId, found.item.id, count);
        var text = found.item.texts[index] || found.item.texts[0];

        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();

        // 先撤销建议（与定时器/建议列表无关的 Tab 不再触发）；setDraft 失败则回滚以便重试。
        suggestions.delete(found.sessionId);
        dismissed.add(found.item.id);
        activeIndices.delete(found.sessionId);
        syncSlots();
        try {
          found.composer.inputActions.setDraft(text);
        } catch (error) {
          suggestions.set(found.sessionId, found.item);
          dismissed.delete(found.item.id);
          syncSlots();
          if (root.console && typeof root.console.warn === 'function') {
            root.console.warn('[dsh-reply-suggestion] setDraft failed (' + safeErrorName(error) + ')');
          }
        }
      }

      function cleanup() {
        if (disposed) return;
        disposed = true;
        if (eventSource) {
          try { eventSource.close(); } catch (error) { /* ignore */ }
          eventSource = null;
        }
        if (typeof root.removeEventListener === 'function') {
          root.removeEventListener('keydown', onKeyDown, true);
        }
        disposePlaceholderRegistration();
        var overlayDispose = overlayInjectDispose;
        overlayInjectDispose = null;
        safeDispose(overlayDispose);
        suggestions = new Map();
        dismissed = new Set();
        activeIndices = new Map();
        notifyIndexListeners();
        composers.clear();
        activeCtx = null;
      }

      function apply(ctx) {
        if (!disposed) cleanup();
        disposed = false;
        activeCtx = ctx;
        suggestions = new Map();
        dismissed = new Set();
        activeIndices = new Map();
        notifyIndexListeners();
        composers.clear();
        placeholderInjectDispose = null;
        overlayInjectDispose = null;

        if (typeof root.addEventListener === 'function') {
          root.addEventListener('keydown', onKeyDown, true);
        }

        ctx.effect(function () {
          try {
            overlayInjectDispose = ctx.slots.inject('conversation.input.overlay', function () {
              return ctx.slots.register({
                name: 'conversation.input.overlay',
                id: 'dsh-reply-suggestion-probe',
                order: 900,
              }, ComposerProbe);
            });
          } catch (error) {
            overlayInjectDispose = null;
          }

          if (typeof EventSourceCtor === 'function') {
            try {
              eventSource = new EventSourceCtor(SSE_PATH);
              eventSource.onmessage = function (event) {
                if (disposed) return;
                var payload;
                try { payload = JSON.parse(event.data); } catch (error) { return; }
                applySnapshot(payload);
              };
              // 断线由 EventSource 自动重连，重连后的首帧会重建快照；不消费或输出任何敏感日志。
              eventSource.onerror = function () {};
            } catch (error) {
              eventSource = null;
            }
          }
          return cleanup;
        }, 'dsh-reply-suggestion: client runtime');
      }

      exports.apply = apply;
      return module.exports;
    },
  });
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : null);
