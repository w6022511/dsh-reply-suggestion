/**
 * Host 侧：监听会话事件，在助手完成一轮回复后，用该轮实际模型路由生成
 * 一组简短的“用户下一句”候选（1–5 条），并通过同源 SSE 推送给 Client。
 *
 * 本模块只导入 Node 内置能力与本地纯逻辑，不导入 DSH 内部包，
 * 因此作为普通 profile Bundle 安装时不需要解析任何内部依赖。
 */
import { Config, normalizeConfig, routeOverrideOf } from './config.js';
import {
  buildSystemPrompt,
  buildSuggestionInput,
  collectAssistantText,
  extractTextContent,
  isDuplicateSuggestion,
  sanitizeSuggestions,
} from './text.js';

export { Config };

export const name = 'dsh-reply-suggestion';
export const inject = ['webServer', 'llm', 'sessions'];

/** 仅提供事件流，实际建议按 sessionId 放在快照内。 */
export const EVENTS_PATH = '/__dsh-reply-suggestion/events';

const HEARTBEAT_MS = 20_000;
const MAX_ROUTE_CONTROL_KEYS = ['reasoningEffort', 'temperature', 'maxTokens', 'stop'];
/** 每个会话最多记住多少条已经展示过的候选，用于跨轮去重。 */
const MAX_REMEMBERED_TEXTS = 10;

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
 * 生成一组候选：单次请求 + 可选重试，返回净化、去重后的文本数组。
 * 一轮请求要求模型输出至多 count 行；模型只回了部分可用行时如实返回，不追加请求。
 * 任何异常都只记错误名，不打印对话或建议正文；中止时不做无意义的立即重试。
 *
 * @param {any} ctx DSH Host 插件上下文
 * @param {any} config 归一化配置
 * @param {Record<string, any>} route 本次要用的路由
 * @param {string} input 历史摘要
 * @param {boolean} dedupe 是否把上一轮建议与用户原话纳入重复判定
 * @param {() => boolean} isStale 当前任务是否已被取消或替换
 * @returns {Promise<string[]>}
 */
async function requestSuggestions(ctx, config, route, input, dedupe, isStale, parentSignal) {
  let lastError = null;
  let lastWarning = '';
  // 提示词只依赖归一化后的配置，整个重试过程复用同一份。
  const system = buildSystemPrompt({
    count: config.count,
    language: config.language,
    instructions: config.instructions,
  });
  for (let attempt = 0; attempt < 1 + config.retry; attempt += 1) {
    if (isStale()) return [];
    const controller = new AbortController();
    // 用户开始新回合时，任务级信号要连进行中的请求一起中止，
    // 否则请求会挂到超时才结束，白烧一次配额。
    const onParentAbort = () => {
      try { controller.abort(); } catch { /* ignore */ }
    };
    if (parentSignal) {
      if (parentSignal.aborted) onParentAbort();
      else if (typeof parentSignal.addEventListener === 'function') {
        parentSignal.addEventListener('abort', onParentAbort);
      }
    }
    const timeout = setTimeout(() => {
      try { controller.abort(); } catch { /* ignore */ }
    }, config.timeoutMs);
    if (typeof timeout.unref === 'function') timeout.unref();

    try {
      // maxTokens 与 temperature 是建议请求专用的生成参数，总是以配置为准覆盖路由上的同名字段。
      const call = await ctx.llm.prepareCall(
        { ...route, maxTokens: config.maxTokens, temperature: config.temperature },
        controller.signal,
      );
      const stream = call.stream({
        ...call.config,
        messages: [{ role: 'user', content: [{ type: 'text', text: input }] }],
        system,
        signal: controller.signal,
      });
      const raw = await collectAssistantText(stream);
      if (isStale()) return [];
      const candidates = sanitizeSuggestions(raw, { maxChars: config.maxChars, count: config.count });
      // 批内重复已由 sanitizeSuggestions 去掉；这里再剔除与跨轮历史或用户原话相同的候选。
      const fresh = dedupe
        ? candidates.filter(candidate => !isDuplicateSuggestion(candidate, dedupe))
        : candidates;
      if (fresh.length > 0) return fresh;
      // 正文为空或只是重复：重试时把本次结果也纳入去重，避免两次都命中同一个复读结果。
      if (candidates.length > 0) {
        lastWarning = 'suggestion was a duplicate';
        dedupe = [...(dedupe || []), ...candidates];
      } else {
        lastWarning = 'suggestion generation produced no usable text';
      }
      lastError = null;
    } catch (error) {
      lastError = error;
      lastWarning = '';
      // 用户已经开始了新回合：放弃重试，避免无意义的请求，也不再重复打日志。
      if (isStale()) {
        if (parentSignal && parentSignal.aborted) return [];
        console.warn(`[dsh-reply-suggestion] suggestion generation failed (${safeErrorLabel(error)})`);
        return [];
      }
      // 路由/适配器不存在这类确定性错误，重试也不会好。
      if (error && typeof error === 'object' && (error.code === 'NO_ADAPTER' || error.code === 'UNSUPPORTED')) {
        console.warn(`[dsh-reply-suggestion] suggestion generation failed (${safeErrorLabel(error)})`);
        return [];
      }
    } finally {
      clearTimeout(timeout);
      if (parentSignal && typeof parentSignal.removeEventListener === 'function') {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    }
  }

  if (lastError) {
    console.warn(`[dsh-reply-suggestion] suggestion generation failed (${safeErrorLabel(lastError)})`);
  } else if (lastWarning) {
    console.warn(`[dsh-reply-suggestion] ${lastWarning} after ${1 + config.retry} attempts`);
  }
  return [];
}

/**
 * @param {any} ctx DSH Host 插件上下文
 * @param {any} [rawConfig] Cordis 校验后的配置
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig);
  if (!config.enabled) {
    console.info('[dsh-reply-suggestion] disabled by configuration');
    return;
  }
  const override = routeOverrideOf(config);
  /** @type {Map<string, {id: string, texts: string[]}>} */
  const suggestions = new Map();
  /** @type {Map<string, ReturnType<typeof pickRouteConfig>>} */
  const routes = new Map();
  /** 每个会话最近几条已展示过的建议文本：turn/start 会清空当前快照，但去重要跨轮次记住。 */
  /** @type {Map<string, string[]>} */
  const recentTexts = new Map();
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
    for (const [sessionId, batch] of suggestions) {
      payload[sessionId] = {
        id: batch.id,
        text: batch.texts[0],
        alternatives: batch.texts.slice(1),
      };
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

  function rememberText(sessionId, text) {
    const list = recentTexts.get(sessionId) || [];
    // 同一句只记一次：重复广播清空时不要把历史槽位挤掉。
    if (!list.includes(text)) list.push(text);
    // 只记住最近若干条（够覆盖两轮上限 5 条候选），防止原地复读，又不至于把整段历史留在内存里。
    while (list.length > MAX_REMEMBERED_TEXTS) list.shift();
    recentTexts.set(sessionId, list);
  }

  function clearSuggestion(sessionId) {
    const current = suggestions.get(sessionId);
    // 清空快照前记下全部候选：turn/start 会清空当前建议，跨轮去重只能靠这份短历史。
    if (current) {
      for (const text of current.texts) rememberText(sessionId, text);
    }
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
    if (!active || !config.enabled) return;
    const session = ctx.sessions.get(sessionId);
    if (!session) return;
    const route = routes.get(sessionId);
    if (!route) return;

    let input;
    let recentUserTexts = [];
    try {
      const messages = session.deriveMessages();
      input = buildSuggestionInput(messages);
      // 收下用户最近说过的话，用来避免推荐把用户原话原样复读一遍。
      for (let i = messages.length - 1; i >= 0 && recentUserTexts.length < 4; i -= 1) {
        const message = messages[i];
        if (!message || message.role !== 'user') continue;
        if (!message.source || message.source.kind !== 'user') continue;
        const text = extractTextContent(message.content).replace(/\s+/g, ' ').trim();
        if (text) recentUserTexts.push(text);
      }
    } catch (error) {
      console.warn(`[dsh-reply-suggestion] cannot read messages (${safeErrorLabel(error)})`);
      return;
    }
    if (!input) return;

    const job = { controller: new AbortController() };
    pending.set(sessionId, job);
    // 每一轮尝试需要重新绑定自己的 AbortSignal 到 job，cancelPending 中止的是 job.controller。
    const isStale = () => !active
      || job.controller.signal.aborted
      || pending.get(sessionId) !== job
      || ctx.sessions.get(sessionId) !== session;
    const effectiveRoute = override ? { ...route, provider: override.provider, model: override.model } : route;

    void (async () => {
      try {
        // 去重历史：该会话最近展示过的建议（跨轮次）与用户最近的原话。
        const seen = recentUserTexts.slice();
        const previous = suggestions.get(sessionId);
        if (previous) seen.push(...previous.texts);
        for (const old of recentTexts.get(sessionId) || []) seen.push(old);

        // 重试与重复判定都在 requestSuggestion 内完成，避免双层重试把请求翻好几倍。
        const texts = await requestSuggestions(
          ctx,
          config,
          effectiveRoute,
          input,
          config.dedupe ? seen : null,
          isStale,
          job.controller.signal,
        );
        if (texts.length === 0 || isStale()) return;

        pending.delete(sessionId);
        const batchId = nextSuggestionId();
        suggestions.set(sessionId, { id: batchId, texts });
        broadcast();
      } catch (error) {
        if (!job.controller.signal.aborted) {
          console.warn(`[dsh-reply-suggestion] suggestion generation failed (${safeErrorLabel(error)})`);
        }
      } finally {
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
        const headerConfig = event.data && event.data.header && event.data.header.config;
        const picked = pickRouteConfig(headerConfig);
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
    recentTexts.delete(sessionId);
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
      recentTexts.clear();
      suggestions.clear();
      for (const res of [...clients]) {
        clients.delete(res);
        try { if (!res.writableEnded) res.end(); } catch { /* ignore */ }
      }
      clients.clear();
    };
  }, 'dsh-reply-suggestion: runtime');
}
