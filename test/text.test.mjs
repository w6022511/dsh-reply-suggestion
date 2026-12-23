import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HARD_MAX_SUGGESTION_CHARS,
  MAX_MESSAGE_CHARS,
  MAX_SUGGESTION_CHARS,
  buildSuggestionInput,
  collectAssistantText,
  createAssistantTextCollector,
  isDuplicateSuggestion,
  sanitizeSuggestion,
} from '../lib/text.js';

function user(text, kind = 'user') {
  return {
    id: `u-${text.slice(0, 8)}`,
    role: 'user',
    source: { kind },
    content: [{ type: 'text', text }],
  };
}

function assistant(content) {
  return { id: 'a', role: 'assistant', source: { kind: 'model' }, content };
}

function textBlock(text) {
  return { type: 'text', text };
}

test('sanitizeSuggestion 保留普通、自然的单行回复', () => {
  assert.equal(sanitizeSuggestion('好的，我看看。'), '好的，我看看。');
  assert.equal(sanitizeSuggestion('把通用网关抽出来改吧'), '把通用网关抽出来改吧');
  assert.equal(sanitizeSuggestion('Sounds good, go ahead!'), 'Sounds good, go ahead!');
});

test('sanitizeSuggestion 取第一行并合并空白', () => {
  assert.equal(sanitizeSuggestion('  好的，先这样。  \n\n解释：我会继续观察。'), '好的，先这样。');
  assert.equal(sanitizeSuggestion('先  不要改\t接口'), '先 不要改 接口');
});

test('sanitizeSuggestion 去掉常见的标签、编号与强调外壳', () => {
  assert.equal(sanitizeSuggestion('建议回复：把通用网关抽出来改吧'), '把通用网关抽出来改吧');
  assert.equal(sanitizeSuggestion('推荐回复: 好的'), '好的');
  assert.equal(sanitizeSuggestion('Suggested reply: Sounds good'), 'Sounds good');
  assert.equal(sanitizeSuggestion('- **好的，继续吧**'), '好的，继续吧');
  assert.equal(sanitizeSuggestion('1. 继续'), '继续');
  assert.equal(sanitizeSuggestion('（推荐回复）好的'), '好的');
  assert.equal(sanitizeSuggestion('“好的，我看看”'), '好的，我看看');
  assert.equal(sanitizeSuggestion('"Go ahead"'), 'Go ahead');
});

test('sanitizeSuggestion 在标签行没有正文时尝试下一行', () => {
  assert.equal(sanitizeSuggestion('建议回复：\n好的'), '好的');
  assert.equal(sanitizeSuggestion('建议回复：\n- 好的'), '好的');
});

test('sanitizeSuggestion 剥离整体代码围栏，保留正文', () => {
  assert.equal(sanitizeSuggestion('```text\n继续吧\n```'), '继续吧');
  assert.equal(sanitizeSuggestion('```\n好的\n```'), '好的');
  assert.equal(sanitizeSuggestion('```text 继续吧```'), '继续吧');
  assert.equal(sanitizeSuggestion('```\n```'), null);
});

test('sanitizeSuggestion 拒绝非文本、空内容和纯装饰候选', () => {
  assert.equal(sanitizeSuggestion(null), null);
  assert.equal(sanitizeSuggestion({ text: '好的' }), null);
  assert.equal(sanitizeSuggestion('   \n\t'), null);
  assert.equal(sanitizeSuggestion('- '), null);
  assert.equal(sanitizeSuggestion('建议回复：'), null);
  assert.equal(sanitizeSuggestion('a'.repeat(MAX_SUGGESTION_CHARS)), 'a'.repeat(MAX_SUGGESTION_CHARS));
  // 长度按 Unicode 码点而不是 UTF-16 单元计算。
  assert.equal(sanitizeSuggestion('😀'.repeat(MAX_SUGGESTION_CHARS)), '😀'.repeat(MAX_SUGGESTION_CHARS));
});

test('sanitizeSuggestion 超长候选截断为带省略号的短句，而不是整条丢弃', () => {
  const long = sanitizeSuggestion('a'.repeat(MAX_SUGGESTION_CHARS + 1));
  assert.equal(long, 'a'.repeat(MAX_SUGGESTION_CHARS - 1) + '…');
  assert.equal(long.length, MAX_SUGGESTION_CHARS);

  // 按码点截断，不把 emoji 的代理对切成半个字符。
  const longEmoji = sanitizeSuggestion('😀'.repeat(HARD_MAX_SUGGESTION_CHARS + 5), { maxChars: HARD_MAX_SUGGESTION_CHARS });
  assert.equal(Array.from(longEmoji).length, HARD_MAX_SUGGESTION_CHARS);
  assert.equal(longEmoji.endsWith('…'), true);

  // 尊重配置的 maxChars，并夹在硬上限内。
  assert.equal(sanitizeSuggestion('一二三四五六七八九十', { maxChars: 5 }), '一二三四…');
  assert.equal(sanitizeSuggestion('一二三四五六七八九十', { maxChars: 5, truncate: false }), null);
  // 配置超过硬上限时夹到 200；不传配置时用默认 80。
  assert.equal(Array.from(sanitizeSuggestion('字'.repeat(500), { maxChars: 999 })).length, HARD_MAX_SUGGESTION_CHARS);
  assert.equal(Array.from(sanitizeSuggestion('字'.repeat(500))).length, MAX_SUGGESTION_CHARS);
});

test('isDuplicateSuggestion 忽略空白、大小写与句末语气标点，但区分不同内容', () => {
  assert.equal(isDuplicateSuggestion('好的', ['好的。']), true);
  assert.equal(isDuplicateSuggestion('  好的！！ ', ['“好的”']), true);
  assert.equal(isDuplicateSuggestion('OK', ['ok!']), true);
  assert.equal(isDuplicateSuggestion('先别改', ['先改吧']), false);
  // 空候选本身没有内容，不算重复（交给上层当作无可用文本处理）。
  assert.equal(isDuplicateSuggestion('', ['']), true);
  assert.equal(isDuplicateSuggestion('好的', []), false);
  assert.equal(isDuplicateSuggestion('好的', null), false);
});

test('buildSuggestionInput 只保留真实用户与有正文的助手消息', () => {
  const input = buildSuggestionInput([
    { id: 's', role: 'system', content: [textBlock('system prompt')] },
    user('帮我看下这个报错'),
    user('这是合成的系统提醒', 'system-reminder'),
    assistant([
      { type: 'reasoning', text: '先分析一下' },
      textBlock('这是报错原因。'),
      { type: 'tool-call', id: 't1', name: 'bash' },
    ]),
    { id: 't', role: 'tool', content: [textBlock('tool output')] },
    assistant([{ type: 'reasoning', text: '只有思考没有正文' }]),
  ]);
  assert.equal(input, '用户：帮我看下这个报错\n\n助手：这是报错原因。');
});

test('buildSuggestionInput 在末尾不是助手正文时返回空', () => {
  assert.equal(buildSuggestionInput([]), '');
  assert.equal(buildSuggestionInput([user('你好')]), '');
  assert.equal(buildSuggestionInput([
    user('问题'),
    assistant([textBlock('已有回答')]),
    user('追问'),
  ]), '');
  assert.equal(buildSuggestionInput([
    user('问题'),
    assistant([{ type: 'reasoning', text: '只有推理' }]),
  ]), '');
});

test('buildSuggestionInput 合并助手多个文本块并忽略非文本块文本', () => {
  const input = buildSuggestionInput([
    user('解释一下'),
    assistant([
      textBlock('第一段。'),
      { type: 'tool-call', id: 'x', name: 'read' },
      textBlock('第二段。'),
    ]),
  ]);
  assert.equal(input, '用户：解释一下\n\n助手：第一段。 第二段。');
});

test('buildSuggestionInput 只取最近 12 条有效消息', () => {
  const messages = [];
  for (let i = 0; i < 20; i += 1) {
    messages.push(user(`旧问题${i}`));
    messages.push(assistant([textBlock(`旧回答${i}`)]));
  }
  const input = buildSuggestionInput(messages);
  assert.equal(input.includes('旧问题8'), false);
  assert.equal(input.includes('旧回答8'), false);
  assert.equal(input.includes('旧问题13'), false);
  assert.equal(input.includes('旧问题14'), true);
  assert.equal(input.includes('旧回答19'), true);
  // 最后 12 条有效消息 = 6 轮，最新在末尾。
  assert.equal(input.split('\n\n').length, 12);
});

test('buildSuggestionInput 单条过长时保留尾部', () => {
  const longUser = `HEAD_MARKER${'开'.repeat(MAX_MESSAGE_CHARS + 500)}TAIL_MARKER`;
  const input = buildSuggestionInput([user(longUser), assistant([textBlock('收到')])]);
  assert.equal(input.includes('HEAD_MARKER'), false);
  assert.equal(input.includes('TAIL_MARKER'), true);
  assert.match(input, /^用户：…/);
  assert.equal(input.length < MAX_MESSAGE_CHARS + 100, true);
});

test('TextCollector 兼容增量与最终 block-end 文本，忽略推理和工具块', () => {
  const collector = createAssistantTextCollector();
  collector.push({ type: 'block-start', index: 0, blockType: 'reasoning' });
  collector.push({ type: 'reasoning-delta', index: 0, text: '内部思考' });
  collector.push({ type: 'block-end', index: 0, block: { type: 'reasoning', text: '内部思考' } });
  collector.push({ type: 'block-start', index: 1, blockType: 'text' });
  collector.push({ type: 'text-delta', index: 1, text: '先把' });
  collector.push({ type: 'text-delta', index: 1, text: '网关' });
  collector.push({ type: 'text-delta', index: 1, text: '抽出来' });
  collector.push({ type: 'block-end', index: 1, block: { type: 'text', text: '把网关抽出来改吧' } });
  collector.push({ type: 'text-delta', index: 1, text: '不应追加' });
  collector.push({ type: 'block-start', index: 2, blockType: 'tool-call' });
  collector.push({ type: 'tool-call-delta', index: 2, text: '{}' });
  collector.push({ type: 'block-end', index: 2, block: { type: 'tool-call', id: 't', name: 'bash' } });
  collector.push({ type: 'finish', reason: { kind: 'stop' } });
  assert.equal(collector.result(), '把网关抽出来改吧');
  assert.deepEqual(collector.getFinishReason(), { kind: 'stop' });
});

test('TextCollector 接受仅增量（尚未 block-end）的正文，并保留非 text 结束后文本块', () => {
  const collector = createAssistantTextCollector();
  collector.push({ type: 'text-delta', index: 0, text: '好的' });
  collector.push({ type: 'block-end', index: 1, block: { type: 'text', text: '，继续吧' } });
  collector.push({ type: 'finish', reason: { kind: 'stop' } });
  assert.equal(collector.result(), '好的，继续吧');
});

test('TextCollector 对 error / aborted 返回 null，对无 finish 保留文本', () => {
  for (const kind of ['error', 'aborted']) {
    const failed = createAssistantTextCollector();
    failed.push({ type: 'text-delta', index: 0, text: '半截' });
    failed.push({ type: 'finish', reason: { kind, failure: { message: 'x', code: 'X' } } });
    assert.equal(failed.result(), null, kind);
  }
  const partial = createAssistantTextCollector();
  partial.push({ type: 'text-delta', index: 0, text: '没有终结块' });
  assert.equal(partial.result(), '没有终结块');
});

test('collectAssistantText 消费异步流中的文本', async () => {
  async function* stream() {
    yield { type: 'text-delta', index: 0, text: '好' };
    yield { type: 'text-delta', index: 0, text: '的' };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
  assert.equal(await collectAssistantText(stream()), '好的');
});
