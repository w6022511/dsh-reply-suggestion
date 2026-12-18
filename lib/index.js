/**
 * Host 侧：监听会话事件，在助手完成一轮回复后，用该轮实际模型路由生成一条
 * 简短的“用户下一句”建议，并通过同源 SSE 推送给 Client。
 *
 * 本模块只导入 Node 内置能力与本地纯逻辑，不导入 DSH 内部包，
 * 因此作为普通 profile Bundle 安装时不需要解析任何内部依赖。
 */
import {
  MAX_SUGGESTION_TOKENS,
  SYSTEM_PROMPT,
  buildSuggestionInput,
  collectAssistantText,
  sanitizeSuggestion,
} from './text.js';

export const name = 'dsh-reply-suggestion';
export const inject = ['webServer', 'llm', 'sessions'];

/** 仅提供事件流，实际建议按 sessionId 放在快照内。 */
export const EVENTS_PATH = '/__dsh-reply-suggestion/events';

const HEARTBEAT_MS = 20_000;
const GENERATION_TIMEOUT_MS = 25_000;
const MAX_ROUTE_CONTROL_KEYS = ['reasoningEffort', 'temperature', 'maxTokens', 'stop'];

function safeErrorLabel(error) {
  const namePart = error && typeof error.name === 'string' && error.name ? error.name : 'Error';
  const codePart = error && typeof error.code === 'string' && error.code ? `:${error.code}` : '';
  return `${namePart}${codePart}`;
}

function isSubagentSession(session) {
  const header = session && session.header;
  if (!header) return false;
  return header.origin === 'subagent' || (typeof header.delegationDepth === 'number' && header.delegationDepth > 0);
}

/** 只保存调用路由需要的字段，避免把整个请求头留在内存中。 */
function pickRouteConfig(config) {
  if (!config || typeof config !== 'object') return null;
  if (typeof config.provider !== 'string' || !config.provider) return null;
  if (typeof config.model !== 'string' || !config.model) return null;
  const picked = { provider: config.provider, model: config.model };
  for (const key of MAX_ROUTE_CONTROL_KEYS) {
    if (config[key] !== undefined) picked[key] = config[key];
  }
  return picked;
}

/**
 * @param {any} ctx DSH Host 插件上下文
 */
export function apply(ctx) {
  /** @type {Map<string, {id: string, text: string}>} */
  const suggestions = new Map();
  /** @type {Map<string, ReturnType<typeof pickRouteConfig>>} */
  const routes = new Map();
  /** @type {Map<string, {controller: AbortController}>} */
  const pending = new Map();
  /** @type {Set<any>} */
  const clients = new Set();
  let sequence = 0;
  let active = false;

  function nextSuggestionId() {
    sequence += 1;
    return `reply-${Date.now().toString(36)}-${sequence.toString(36)}`;
  }

  function currentFrame() {
    const payload = {};
    for (const [sessionId, item] of suggestions) {
      payload[sessionId] = { id: item.id, text: item.text };
    }
    return `data: ${JSON.stringify({ type: 'suggestions', suggestions: payload })}\n\n`;
  }

  function writeClient(res, text) {
    if (!res || res.writableEnded || res.destroyed) {
      clients.delete(res);
      return false;
    }
    try {
      res.write(text);
      return true;
    } catch {
      clients.delete(res);
      try { res.end(); } catch { /* 连接已断开 */ }
      return false;
    }
  }

  function broadcast() {
    if (!active || clients.size === 0) return;
    const frame = currentFrame();
    for (const res of [...clients]) writeClient(res, frame);
  }

  function clearSuggestion(sessionId) {
    if (!suggestions.delete(sessionId)) return;
    broadcast();
  }

  function cancelPending(sessionId) {
    const job = pending.get(sessionId);
    if (!job) return;
    pending.delete(sessionId);
    try { job.controller.abort(); } catch { /* ignore */ }
  }

  function handleRoute(req, res) {
    if (!active) {
      res.statusCode = 503;
      res.end('Service Unavailable');
      return;
    }
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('allow', 'GET');
      res.end('Method Not Allowed');
      return;
    }

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    try { req.socket?.setNoDelay?.(true); } catch { /* 非 TCP 或已断开 */ }

    const removeFromClients = () => { clients.delete(res); };
    // 不要在 req 的 close 上清理：GET 请求体读完时它就完成了，SSE 连接仍然保持。
    req.on('error', removeFromClients);
    res.on('close', removeFromClients);
    res.on('error', removeFromClients);

    clients.add(res);
    // retry 仅控制浏览器断线重连间隔，不是业务消息。
    writeClient(res, 'retry: 2000\n\n');
    writeClient(res, currentFrame());
  }

  function generateForSession(sessionId) {
    if (!active) return;
    const session = ctx.sessions.get(sessionId);
    if (!session) return;
    const route = routes.get(sessionId);
    if (!route) return;

    let input;
    try {
      const messages = session.deriveMessages();
      input = buildSuggestionInput(messages);
    } catch (error) {
      console.warn(`[dsh-reply-suggestion] cannot read messages (${safeErrorLabel(error)})`);
      return;
    }
    if (!input) return;

    const controller = new AbortController();
    const job = { controller };
    pending.set(sessionId, job);
    const timeout = setTimeout(() => {
      try { controller.abort(); } catch { /* ignore */ }
    }, GENERATION_TIMEOUT_MS);
    if (typeof timeout.unref === 'function') timeout.unref();

    const requestedMaxTokens = typeof route.maxTokens === 'number' && Number.isFinite(route.maxTokens)
      ? Math.max(1, Math.min(MAX_SUGGESTION_TOKENS, Math.trunc(route.maxTokens)))
      : MAX_SUGGESTION_TOKENS;

    void (async () => {
      try {
        const call = await ctx.llm.prepareCall(
          { ...route, maxTokens: requestedMaxTokens },
          controller.signal,
        );
        const stream = call.stream({
          ...call.config,
          messages: [{ role: 'user', content: [{ type: 'text', text: input }] }],
          system: SYSTEM_PROMPT,
          signal: controller.signal,
        });
        const raw = await collectAssistantText(stream);
        if (!active || controller.signal.aborted || pending.get(sessionId) !== job) return;
        if (ctx.sessions.get(sessionId) !== session) return;

        const text = sanitizeSuggestion(raw);
        if (!text) return;

        pending.delete(sessionId);
        suggestions.set(sessionId, { id: nextSuggestionId(), text });
        broadcast();
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn(`[dsh-reply-suggestion] suggestion generation failed (${safeErrorLabel(error)})`);
        }
      } finally {
        clearTimeout(timeout);
        if (pending.get(sessionId) === job) pending.delete(sessionId);
      }
    })();
  }

  function handleSessionEvent(session, event) {
    if (!active || !session || !event || isSubagentSession(session)) return;
    const sessionId = session.id;
    if (typeof sessionId !== 'string' || !sessionId) return;

    switch (event.type) {
      case 'request/header': {
        // 记录这一轮真实使用的 provider/model/controls，推荐请求跟随当前会话路由。
        const config = event.data && event.data.header && event.data.header.config;
        const picked = pickRouteConfig(config);
        if (picked) routes.set(sessionId, picked);
        break;
      }
      case 'turn/start': {
        cancelPending(sessionId);
        clearSuggestion(sessionId);
        break;
      }
      case 'turn/end': {
        const reason = event.data && event.data.reason;
        if (!reason || reason.kind !== 'completed') break;
        cancelPending(sessionId);
        clearSuggestion(sessionId);
        generateForSession(sessionId);
        break;
      }
      default:
        break;
    }
  }

  function handleSessionDisposed(session) {
    if (!active || !session || typeof session.id !== 'string') return;
    const sessionId = session.id;
    cancelPending(sessionId);
    routes.delete(sessionId);
    clearSuggestion(sessionId);
  }

  ctx.effect(() => {
    active = true;
    const disposeRoute = ctx.webServer.register({
      kind: 'exact',
      path: EVENTS_PATH,
      // 默认认证：仅允许持有当前 DSH 会话凭据的同源浏览器读取事件流。
      auth: 'required',
      handler: handleRoute,
    });
    const offSessionEvent = ctx.on('session/event', handleSessionEvent);
    const offSessionDisposed = ctx.on('session/disposed', handleSessionDisposed);
    const heartbeat = setInterval(() => {
      for (const res of [...clients]) writeClient(res, ': ping\n\n');
    }, HEARTBEAT_MS);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();
    console.info('[dsh-reply-suggestion] host ready');

    return () => {
      active = false;
      clearInterval(heartbeat);
      try { if (typeof offSessionEvent === 'function') offSessionEvent(); } catch { /* ignore */ }
      try { if (typeof offSessionDisposed === 'function') offSessionDisposed(); } catch { /* ignore */ }
      try { if (typeof disposeRoute === 'function') disposeRoute(); } catch { /* ignore */ }

      for (const [sessionId] of pending) cancelPending(sessionId);
      routes.clear();
      suggestions.clear();
      for (const res of [...clients]) {
        clients.delete(res);
        try { if (!res.writableEnded) res.end(); } catch { /* ignore */ }
      }
      clients.clear();
    };
  }, 'dsh-reply-suggestion: runtime');
}
