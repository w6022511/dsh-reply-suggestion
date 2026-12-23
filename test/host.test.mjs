import assert from 'node:assert/strict';
import test from 'node:test';

import { EVENTS_PATH, apply, inject, name } from '../lib/index.js';

const OK_CHUNKS = [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text: '建议回复：先别改' },
  { type: 'block-end', index: 0, block: { type: 'text', text: '建议回复：先别改' } },
  { type: 'finish', reason: { kind: 'stop' } },
];

function user(text, kind = 'user') {
  return { id: 'u', role: 'user', source: { kind }, content: [{ type: 'text', text }] };
}

function assistant(text) {
  return { id: 'a', role: 'assistant', source: { kind: 'model' }, content: [{ type: 'text', text }] };
}

function makeSession(id, messages, header = {}) {
  return {
    id,
    header: { version: 1, id, createdAt: 0, cwd: 'C:/workspace', isSeeded: false, ...header },
    deriveMessages: () => messages,
  };
}

async function* streamFrom(chunks, gate) {
  if (gate) await gate;
  for (const chunk of chunks) yield chunk;
}

function flush(rounds = 8) {
  let chain = Promise.resolve();
  for (let i = 0; i < rounds; i += 1) {
    chain = chain.then(() => new Promise(resolve => setImmediate(resolve)));
  }
  return chain;
}

function quietInfo(fn) {
  const original = console.info;
  console.info = () => {};
  try { return fn(); } finally { console.info = original; }
}

function createHarness(options = {}) {
  const routes = new Map();
  const listeners = new Map();
  const sessions = new Map();
  const disposers = [];
  const prepared = [];
  const streams = [];

  const callFactory = options.callFactory || ((config) => ({
    config: { ...config },
    stream(streamOptions) {
      streams.push(streamOptions);
      return streamFrom(streamOptions.chunks || OK_CHUNKS, streamOptions.gate);
    },
  }));

  const ctx = {
    effect(callback) {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(listener);
      return () => { listeners.get(event)?.delete(listener); };
    },
    webServer: {
      register(route) {
        assert.equal(routes.has(route.path), false, 'duplicate route');
        routes.set(route.path, route);
        return () => { routes.delete(route.path); };
      },
    },
    sessions: {
      get(id) { return sessions.get(id); },
    },
    llm: {
      async prepareCall(config, signal) {
        prepared.push({ config: { ...config }, signal });
        return callFactory(config, signal);
      },
    },
  };

  quietInfo(() => apply(ctx, options.config));

  return {
    routes,
    sessions,
    prepared,
    streams,
    emit(event, ...args) {
      for (const listener of [...(listeners.get(event) || [])]) listener(...args);
    },
    dispose() {
      for (const dispose of disposers.reverse()) dispose();
    },
  };
}

function openClient(harness, method = 'GET') {
  const route = harness.routes.get(EVENTS_PATH);
  assert.ok(route, 'SSE route is registered');
  const events = new Map();
  const res = {
    statusCode: 200,
    headers: {},
    writes: [],
    writableEnded: false,
    destroyed: false,
    flushed: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; return this; },
    writeHead(status, headers) {
      this.statusCode = status;
      for (const [key, value] of Object.entries(headers || {})) this.headers[key.toLowerCase()] = value;
      return this;
    },
    flushHeaders() { this.flushed = true; },
    on(event, listener) {
      if (!events.has(event)) events.set(event, []);
      events.get(event).push(listener);
      return this;
    },
    emit(event, ...args) {
      for (const listener of [...(events.get(event) || [])]) listener(...args);
    },
    write(chunk) {
      if (this.writableEnded || this.destroyed) throw new Error('write after end');
      this.writes.push(String(chunk));
      return true;
    },
    end() {
      if (!this.writableEnded) this.writableEnded = true;
      return this;
    },
  };
  const req = { method, socket: { setNoDelay() {} }, on() {} };
  route.handler(req, res);
  return res;
}

function suggestionFrames(res) {
  return res.writes
    .filter(chunk => chunk.startsWith('data: '))
    .map(chunk => JSON.parse(chunk.slice('data: '.length).trim()));
}

function lastSuggestions(res) {
  const frames = suggestionFrames(res);
  assert.ok(frames.length > 0);
  return frames[frames.length - 1].suggestions;
}

test('Host 导出约定与 SSE 路由元数据正确', () => {
  assert.equal(name, 'dsh-reply-suggestion');
  assert.deepEqual(inject, ['webServer', 'llm', 'sessions']);
  const harness = createHarness();
  const route = harness.routes.get(EVENTS_PATH);
  assert.equal(route.kind, 'exact');
  assert.equal(route.auth, 'required');
  assert.equal(typeof route.handler, 'function');
  harness.dispose();
  assert.equal(harness.routes.has(EVENTS_PATH), false);
});

test('SSE 先发送重试间隔和空快照，非 GET 返回 405', () => {
  const harness = createHarness();
  const client = openClient(harness);
  assert.equal(client.statusCode, 200);
  assert.equal(client.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(client.headers['cache-control'], 'no-cache, no-transform');
  assert.equal(client.writes[0], 'retry: 2000\n\n');
  assert.deepEqual(suggestionFrames(client), [{ type: 'suggestions', suggestions: {} }]);

  const rejected = openClient(harness, 'POST');
  assert.equal(rejected.statusCode, 405);
  assert.equal(rejected.headers.allow, 'GET');
  assert.equal(rejected.writableEnded, true);
  harness.dispose();
});

test('主会话完成一轮后按当前路由生成建议并广播，下一轮开始即清空', async () => {
  const harness = createHarness();
  const client = openClient(harness);
  const session = makeSession('main', [user('帮我把接口改一下'), assistant('好的，我先看一下现有路由。')]);
  harness.sessions.set('main', session);

  harness.emit('session/event', session, {
    type: 'request/header',
    data: {
      header: {
        config: {
          provider: 'deepseek', model: 'chat', reasoningEffort: 'low', temperature: 0.3,
          maxTokens: 4096, unexpectedField: 'drop-me',
        },
      },
    },
  });
  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 1 } });
  assert.equal(suggestionFrames(client).length, 1, 'turn/start 前无建议，不重复广播');

  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();

  assert.equal(harness.prepared.length, 1);
  assert.deepEqual(harness.prepared[0].config, {
    provider: 'deepseek', model: 'chat', reasoningEffort: 'low', temperature: 0.3, maxTokens: 320,
  });
  assert.equal(harness.prepared[0].signal instanceof AbortSignal, true);
  assert.equal(harness.prepared[0].signal.aborted, false);

  assert.equal(harness.streams.length, 1);
  const streamOptions = harness.streams[0];
  assert.equal(streamOptions.maxTokens, 320);
  assert.equal(streamOptions.provider, 'deepseek');
  assert.equal(streamOptions.signal instanceof AbortSignal, true);
  assert.match(streamOptions.system, /下一句回复/);
  assert.equal(streamOptions.messages.length, 1);
  assert.equal(streamOptions.messages[0].role, 'user');
  assert.equal(
    streamOptions.messages[0].content[0].text,
    '用户：帮我把接口改一下\n\n助手：好的，我先看一下现有路由。',
  );

  const suggestions = lastSuggestions(client);
  assert.deepEqual(Object.keys(suggestions), ['main']);
  assert.match(suggestions.main.id, /^reply-/);
  assert.equal(suggestions.main.text, '先别改');
  const lastWrite = client.writes[client.writes.length - 1];
  assert.equal(lastWrite.startsWith('data: '), true);
  assert.equal(lastWrite.includes('event:'), false);

  // 新回合开始：旧建议立即消失；此前的已完成任务不再 pending，不会误中止任何东西。
  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 2 } });
  assert.deepEqual(lastSuggestions(client), {});
  assert.equal(client.writes[client.writes.length - 1].startsWith('data: '), true);
  harness.dispose();
});

test('拒绝非 completed 的结束、子代理会话，以及未记录路由的消息', async () => {
  const harness = createHarness();
  const main = makeSession('main', [user('你好'), assistant('你好，有什么可以帮你？')]);
  const sub = makeSession('sub', [user('子任务'), assistant('子任务完成')], { origin: 'subagent', delegationDepth: 1 });
  harness.sessions.set('main', main);
  harness.sessions.set('sub', sub);

  const headerFor = model => ({
    type: 'request/header',
    data: { header: { config: { provider: 'p', model } } },
  });
  harness.emit('session/event', main, headerFor('m'));
  harness.emit('session/event', main, { type: 'turn/start', data: { turn: 1 } });
  harness.emit('session/event', main, { type: 'turn/end', data: { turn: 1, reason: { kind: 'aborted', reason: 'user' } } });
  harness.emit('session/event', main, { type: 'turn/end', data: { turn: 1, reason: { kind: 'error', error: { message: 'x' } } } });
  await flush();
  assert.equal(harness.prepared.length, 0, '非 completed 不请求模型');

  harness.emit('session/event', sub, headerFor('m'));
  harness.emit('session/event', sub, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(harness.prepared.length, 0, '子代理不生成建议');

  const orphan = makeSession('orphan', [user('问'), assistant('答')]);
  harness.sessions.set('orphan', orphan);
  harness.emit('session/event', orphan, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(harness.prepared.length, 0, '没有路由不请求模型');

  // 对照：主会话正常完成会请求。
  harness.emit('session/event', main, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(harness.prepared.length, 1);
  harness.dispose();
});

test('生成期间新回合开始会中止旧任务，旧结果不得写回建议', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let streamOptions;
  const harness = createHarness({
    callFactory(config) {
      return {
        config: { ...config },
        stream(options) {
          streamOptions = options;
          return streamFrom(OK_CHUNKS, gate);
        },
      };
    },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('帮我看看'), assistant('我看完了，有两个方案。')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush(2);
  assert.ok(streamOptions, '生成已开始等待流');
  assert.equal(harness.prepared[0].signal.aborted, false);

  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 2 } });
  assert.equal(harness.prepared[0].signal.aborted, true);
  release();
  await flush();

  assert.deepEqual(lastSuggestions(client), {});
  assert.equal(client.writes.some(chunk => chunk.includes('先别改')), false);
  harness.dispose();
});

test('模型准备失败只记录无敏感内容的简短错误，不广播也不外抛', async () => {
  const secret = 'SECRET_ERROR_BODY_DO_NOT_LOG';
  const harness = createHarness({
    callFactory() {
      const error = new Error(secret);
      error.name = 'LlmError';
      error.code = 'NO_ADAPTER';
      throw error;
    },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'none', model: 'none' } } },
  });

  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  try {
    harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
    await flush();
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(warnings.length, 1);
  assert.equal(warnings[0], '[dsh-reply-suggestion] suggestion generation failed (LlmError:NO_ADAPTER)');
  assert.equal(warnings[0].includes(secret), false);
  assert.deepEqual(lastSuggestions(client), {});
  harness.dispose();
});

test('会话销毁清空建议与客户端断开后不再写入', async () => {
  // 两轮给不同文案，避免跨轮去重把第二轮也拦掉，这样才能验证“销毁清空”。
  let round = 0;
  const harness = createHarness({
    callFactory(config) {
      const text = round++ === 0 ? '先别改' : '顺手补个测试吧';
      const chunks = [
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text },
        { type: 'block-end', index: 0, block: { type: 'text', text } },
        { type: 'finish', reason: { kind: 'stop' } },
      ];
      return { config: { ...config }, stream: () => streamFrom(chunks) };
    },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(lastSuggestions(client).main.text, '先别改');

  // 重连首帧（或任何新连接首帧）应带当前快照。
  const second = openClient(harness);
  assert.equal(lastSuggestions(second).main.text, '先别改');

  // 已断开的连接不再写帧，仍在线的新连接正常收到清空帧。
  client.emit('close');
  const writesBeforeDispose = client.writes.length;
  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 2 } });
  assert.equal(client.writes.length, writesBeforeDispose, '断开后不再写帧');
  assert.deepEqual(lastSuggestions(second), {});

  // 下一轮重新生成后，会话销毁应清空建议。
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(lastSuggestions(second).main.text, '顺手补个测试吧');
  harness.emit('session/disposed', session);
  assert.deepEqual(lastSuggestions(second), {});
  harness.dispose();
  assert.equal(second.writableEnded, true);
});

test('配置项生效：enabled=false 时不注册路由也不请求模型', async () => {
  const harness = createHarness({ config: { enabled: false } });
  assert.equal(harness.routes.has(EVENTS_PATH), false);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(harness.prepared.length, 0);
});

test('配置项生效：provider/model 覆盖会话路由，maxChars 与 maxTokens 传到请求', async () => {
  const harness = createHarness({
    config: { provider: 'claude', model: 'haiku', maxChars: 30, maxTokens: 64, temperature: 0.5 },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm', temperature: 0.9 } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();

  assert.equal(harness.prepared[0].config.provider, 'claude');
  assert.equal(harness.prepared[0].config.model, 'haiku');
  assert.equal(harness.prepared[0].config.maxTokens, 64);
  assert.equal(harness.prepared[0].config.temperature, 0.5);
  assert.equal(lastSuggestions(client).main.text, '先别改');
});

test('重试：首次空正文会再请求一次，第二次拿到可用文本则正常广播', async () => {
  let round = 0;
  const harness = createHarness({
    callFactory(config) {
      const attempt = round++;
      const chunks = attempt === 0
        ? [{ type: 'finish', reason: { kind: 'stop' } }]
        : OK_CHUNKS;
      return { config: { ...config }, stream: () => streamFrom(chunks) };
    },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();

  assert.equal(harness.prepared.length, 2, '空正文触发一次重试');
  assert.equal(lastSuggestions(client).main.text, '先别改');
});

test('重试：两次都空则静默放弃，不广播空建议', async () => {
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  try {
    const harness = createHarness({
      callFactory(config) {
        return { config: { ...config }, stream: () => streamFrom([{ type: 'finish', reason: { kind: 'stop' } }]) };
      },
    });
    const client = openClient(harness);
    const session = makeSession('main', [user('问'), assistant('答')]);
    harness.sessions.set('main', session);
    harness.emit('session/event', session, {
      type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
    });
    harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
    await flush();
    assert.equal(harness.prepared.length, 2);
    assert.deepEqual(lastSuggestions(client), {});
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /no usable text after 2 attempts/);
  } finally {
    console.warn = originalWarn;
  }
});

test('去重：与上一条建议重复时重试，重复两次则不展示', async () => {
  const harness = createHarness();
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });

  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  assert.equal(lastSuggestions(client).main.text, '先别改');

  // 第二轮模型仍回同一句：turn/start 清空了快照，但跨轮去重记得这句，两次重试都是重复。
  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 2 } });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } });
  await flush();
  assert.deepEqual(lastSuggestions(client), {});
  assert.equal(harness.prepared.length, 3, '首轮 1 次 + 第二轮重试 2 次');
});

test('用户原话不会被当成推荐重复展示', async () => {
  const harness = createHarness({
    callFactory(config) {
      const text = '好的';
      const chunks = [
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'text-delta', index: 0, text },
        { type: 'block-end', index: 0, block: { type: 'text', text } },
        { type: 'finish', reason: { kind: 'stop' } },
      ];
      return { config: { ...config }, stream: () => streamFrom(chunks) };
    },
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('好的'), assistant('已改完，需要我再加测试吗？')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  // 模型回 "好的"，与用户上一句完全相同，应被判重并最终不展示。
  assert.deepEqual(lastSuggestions(client), {});
  assert.equal(harness.prepared.length, 2);
});

function textChunks(...lines) {
  const text = lines.join('\n');
  return [
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ];
}

function createReplyHarness({ config, replies }) {
  const options = [];
  let calls = 0;
  const harness = createHarness({
    config,
    callFactory(callConfig) {
      return {
        config: { ...callConfig },
        stream(streamOptions) {
          options.push(streamOptions);
          const lines = replies[Math.min(calls, replies.length - 1)];
          calls += 1;
          return streamFrom(textChunks(...lines));
        },
      };
    },
  });
  return { harness, options };
}

test('多候选：默认一次生成三条，SSE 广播 text 与 alternatives，提示词要求三条', async () => {
  const { harness, options } = createReplyHarness({
    replies: [['先别改', '顺手补个测试吧', '写好文档']],
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('帮我把接口改一下'), assistant('好的，我先看一下。')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();

  assert.equal(harness.prepared.length, 1);
  assert.equal(options.length, 1);
  assert.equal(options[0].maxTokens, 320);
  assert.match(options[0].system, /输出 3 条互不相同的候选/);
  const main = lastSuggestions(client).main;
  assert.equal(main.text, '先别改');
  assert.deepEqual(main.alternatives, ['顺手补个测试吧', '写好文档']);
  harness.dispose();
});

test('配置项生效：count / language / instructions 写入提示词，count 限制候选条数', async () => {
  const { harness, options } = createReplyHarness({
    config: { count: 2, language: 'en', instructions: '  多用简短口语，别太长。  ' },
    replies: [['Sounds good, go ahead', 'Maybe later', 'Third line ignored']],
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('帮我看看'), assistant('Done.')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();

  const system = options[0].system;
  assert.match(system, /输出 2 条互不相同的候选/);
  assert.match(system, /Write every candidate in English/);
  assert.match(system, /多用简短口语，别太长。/);
  const main = lastSuggestions(client).main;
  assert.equal(main.text, 'Sounds good, go ahead');
  assert.deepEqual(main.alternatives, ['Maybe later']);
  harness.dispose();
});

test('跨轮去重：只保留本轮未出现过的新候选，单轮内重复行被合并', async () => {
  const { harness } = createReplyHarness({
    config: { count: 3, retry: 0 },
    replies: [
      ['先别改', '先别改！', '补个测试'],
      ['先别改', '补个测试', '再看一下日志'],
    ],
  });
  const client = openClient(harness);
  const session = makeSession('main', [user('问'), assistant('答')]);
  harness.sessions.set('main', session);
  harness.emit('session/event', session, {
    type: 'request/header', data: { header: { config: { provider: 'p', model: 'm' } } },
  });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } });
  await flush();
  let main = lastSuggestions(client).main;
  assert.equal(main.text, '先别改');
  assert.deepEqual(main.alternatives, ['补个测试']);

  harness.emit('session/event', session, { type: 'turn/start', data: { turn: 2 } });
  harness.emit('session/event', session, { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } });
  await flush();
  main = lastSuggestions(client).main;
  assert.equal(main.text, '再看一下日志');
  assert.deepEqual(main.alternatives, []);
  harness.dispose();
});
