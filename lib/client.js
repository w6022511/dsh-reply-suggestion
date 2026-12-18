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

      function renderTabKeycap() {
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
        return h('span', { 'data-reply-suggestion-key': '', style: KEYCAP_STYLE }, icon, h('span', null, 'Tab'));
      }

      /** 作为 conversation.input.placeholder 链的条目，仅在当前会话有建议时返回内容。 */
      function SuggestionPlaceholder(props) {
        var item = props && props.matched;
        if (!item || typeof item.id !== 'string' || typeof item.text !== 'string' || !item.text) return null;
        return h(
          'span',
          {
            'data-reply-suggestion': '',
            'data-reply-suggestion-id': item.id,
            style: SUGGESTION_ROOT_STYLE,
          },
          h('span', { style: SUGGESTION_TEXT_STYLE }, item.text),
          renderTabKeycap(),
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
                return item ? { id: item.id, text: item.text } : null;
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
          if (!other || other.id !== pair[1].id || other.text !== pair[1].text) return false;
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
          if (!raw || typeof raw.id !== 'string' || typeof raw.text !== 'string') continue;
          activeIds.add(raw.id);
          if (dismissed.has(raw.id)) continue;
          var text = raw.text.trim();
          if (!raw.id || !text) continue;
          next.set(sessionId, { id: raw.id, text: text });
        }
        // 只为仍在宿主快照里的建议保留“已采纳”标记，防止集合无限增长。
        for (var id of Array.from(dismissed)) {
          if (!activeIds.has(id)) dismissed.delete(id);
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
        if (disposed || !event || event.key !== 'Tab') return;
        if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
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

        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();

        // 先撤销建议（与定时器/建议列表无关的 Tab 不再触发）；setDraft 失败则回滚以便重试。
        suggestions.delete(found.sessionId);
        dismissed.add(found.item.id);
        syncSlots();
        try {
          found.composer.inputActions.setDraft(found.item.text);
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
        composers.clear();
        activeCtx = null;
      }

      function apply(ctx) {
        if (!disposed) cleanup();
        disposed = false;
        activeCtx = ctx;
        suggestions = new Map();
        dismissed = new Set();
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
