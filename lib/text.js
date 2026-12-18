/**
 * 推荐回复的纯文本逻辑：不依赖 DSH 运行时，便于直接用 Node 单测。
 * 这里只处理“候选回复是否可展示”以及“送给模型的历史对话”，不访问网络或文件。
 */

/** 单条推荐最多显示的字符数（按 Unicode 码点计）。 */
export const MAX_SUGGESTION_CHARS = 80;
/** 送给推荐模型的生成上限。 */
export const MAX_SUGGESTION_TOKENS = 160;
/** 历史上下文最多带多少条有效消息。 */
export const MAX_HISTORY_MESSAGES = 12;
/** 每条消息最多保留的字符数。 */
export const MAX_MESSAGE_CHARS = 1200;
/** 整段历史上下文的字符预算。 */
export const MAX_CONTEXT_CHARS = 6000;

/**
 * 系统提示词。要求模型替“用户本人”写下一句最可能的短回复，
 * 而不是替助手继续作答；严格限制输出为可直接填入输入框的一行纯文本。
 */
export const SYSTEM_PROMPT = [
  '你是用户聊天输入框里的“下一句回复”推荐器。请站在用户本人的角度，',
  '根据对话历史，预测用户看完助手最新的回复后最可能自然输入的一句回复。',
  '',
  '规则：',
  '1. 只输出用户会直接发送的回复正文，不要替助手回答或继续执行任务。',
  '2. 像真人随手打字一样自然、具体、简短，通常 2–20 个汉字（英文等语言同理保持很短），贴合上下文和用户此前语气。',
  '3. 只输出一行纯文本；不要加引号、编号、项目符号、前缀（如“建议回复：”）、Markdown、括号说明或表情标签。',
  '4. 若助手在询问用户意见，优先给出最可能的明确选择或认可；若任务已完成，可给出自然收尾或下一项可能指示；不要编造不存在的上下文。',
  '5. 输出语言跟随用户最近消息使用的主要语言。',
].join('\n');

const FENCE_LINE = /^```[a-zA-Z0-9_-]*\s*$/;
const LABEL_RE = /^(?:(?:推荐回复|建议回复|回复建议|建议|推荐|回复|下一句回复|推荐输入|输入建议|Suggested reply|Suggested response|Suggested user reply|Recommended reply|Recommendation|Suggestion|Reply|Response|Next reply)\s*[:：]\s*|[（(](?:推荐回复|建议回复|回复建议|Suggested reply|Suggestion|Reply)[)）]\s*[:：]?\s*)/i;
const BULLET_RE = /^(?:[-–—*•·>]+|\d{1,3}[.)．、]|[①-⑳])\s*/;
// 按长度从长到短匹配，避免先剥掉单个 * 而留下 ** 残片。
const OUTER_PAIRS = [
  ['**', '**'],
  ['__', '__'],
  ['```', '```'],
  ['“', '”'],
  ['‘', '’'],
  ['「', '」'],
  ['『', '』'],
  ['"', '"'],
  ["'", "'"],
  ['`', '`'],
  ['*', '*'],
  ['_', '_'],
];

function stripOneOuterPair(value) {
  for (const [left, right] of OUTER_PAIRS) {
    if (
      value.length > left.length + right.length
      && value.startsWith(left)
      && value.endsWith(right)
    ) {
      return value.slice(left.length, value.length - right.length).trim();
    }
  }
  return null;
}

/**
 * 去掉模型偶尔带上的项目符号、编号、“建议回复：”等元前缀，以及成对的引号/强调符号。
 * 只在首尾成对出现时剥离，不改写正文内部的标点。
 */
function stripDecorations(value) {
  let current = value.trim();
  for (let round = 0; round < 8; round += 1) {
    const before = current;
    const unwrapped = stripOneOuterPair(current);
    if (unwrapped !== null) current = unwrapped.trim();
    current = current.replace(LABEL_RE, '').trim();
    current = current.replace(BULLET_RE, '').trim();
    if (current === before) break;
  }
  return current;
}

function charCount(value) {
  return Array.from(value).length;
}

/**
 * 把模型原始输出净化为一条可放置于输入框占位区的建议回复。
 * 非文本、清理后为空或过长时返回 null，由调用方回退到原生 placeholder。
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeSuggestion(raw) {
  if (typeof raw !== 'string') return null;

  let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return null;

  // 仅当输出整体被代码块包裹时，剥掉外层围栏；正文里正常的短代码（如 `git status`）保留。
  if (text.startsWith('```')) {
    const opening = /^```[^\n]*\n/.exec(text);
    if (opening) {
      // 多行围栏：去掉首行（可带语言标记）与末尾闭合行。
      text = text.slice(opening[0].length).replace(/\n?```\s*$/, '');
    } else {
      // 单行围栏：```text 建议内容```。
      const inline = /^```[a-zA-Z0-9_-]*\s*([\s\S]*?)\s*```$/.exec(text);
      if (inline) text = inline[1];
    }
  }

  const lines = text.split('\n');
  for (const line of lines) {
    let candidate = line.trim();
    if (!candidate || FENCE_LINE.test(candidate) || candidate.startsWith('```')) continue;
    candidate = stripDecorations(candidate);
    if (!candidate) continue;

    // 只剩分隔线之类的空壳行时继续找下一行。
    candidate = candidate.replace(/\s+/g, ' ').trim();
    if (!candidate) continue;
    if (charCount(candidate) > MAX_SUGGESTION_CHARS) return null;
    return candidate;
  }
  return null;
}

/** 只取内容块中的 text 部分，忽略 reasoning、工具调用、图片等。 */
export function extractTextContent(content) {
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('\n');
}

function normalizeSpace(value) {
  return value.replace(/\s+/g, ' ').trim();
}

/** 从尾部截断，保留消息中最新的内容。 */
function clipTail(value, limit) {
  const chars = Array.from(value);
  if (chars.length <= limit) return chars.join('');
  const budget = Math.max(1, limit - 1);
  return `…${chars.slice(chars.length - budget).join('')}`;
}

/**
 * 根据会话的派生消息历史生成送给推荐模型的对话摘要。
 * 只保留真实人类用户消息与有文本的助手消息；最后一条有效消息必须是助手，
 * 否则没有可预测的“用户下一句”。
 *
 * @param {ReadonlyArray<any>} messages
 * @returns {string}
 */
export function buildSuggestionInput(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return '';

  const recent = [];
  for (let i = messages.length - 1; i >= 0 && recent.length < MAX_HISTORY_MESSAGES; i -= 1) {
    const message = messages[i];
    if (!message || typeof message !== 'object') continue;

    let label;
    if (message.role === 'user') {
      if (!message.source || message.source.kind !== 'user') continue;
      label = '用户';
    } else if (message.role === 'assistant') {
      label = '助手';
    } else {
      continue;
    }

    const text = normalizeSpace(extractTextContent(message.content));
    if (!text) continue;
    recent.push({ role: message.role, label, text: clipTail(text, MAX_MESSAGE_CHARS) });
  }

  if (recent.length === 0 || recent[0].role !== 'assistant') return '';

  // recent 目前从新到旧；按预算选入后，再按时间顺序输出。
  const selected = [];
  let used = 0;
  for (const entry of recent) {
    const cost = entry.text.length + 8;
    if (selected.length > 0 && used + cost > MAX_CONTEXT_CHARS) break;
    selected.push(entry);
    used += cost;
  }
  selected.reverse();
  return selected.map(entry => `${entry.label}：${entry.text}`).join('\n\n');
}

/**
 * 轻量的流式文本收集器，只还原助手最终正文中的 text 块。
 * 规则与 DSH 的 BlockAssembler 保持兼容：正文以 block-end 的 text 块为准，
 * finish 原因为 error/aborted 时判定为失败；未知/缺失 finish 时保留已收集文本，
 * 由上层净化与校验决定是否展示。
 */
export function createAssistantTextCollector() {
  /** @type {Map<number, {kind: string, text: string, closed: boolean, blockText: string | null}>} */
  const partials = new Map();
  const order = [];
  /** @type {{kind: string} | null} */
  let finishReason = null;

  function ensurePartial(index, kind) {
    let partial = partials.get(index);
    if (!partial) {
      partial = { kind, text: '', closed: false, blockText: null };
      partials.set(index, partial);
      order.push({ index });
    }
    return partial;
  }

  function push(chunk) {
    if (!chunk || typeof chunk !== 'object' || typeof chunk.index !== 'number') {
      if (chunk && chunk.type === 'finish' && !finishReason && chunk.reason) {
        finishReason = chunk.reason;
      }
      return;
    }

    switch (chunk.type) {
      case 'block-start': {
        const existing = partials.get(chunk.index);
        if (!existing) ensurePartial(chunk.index, typeof chunk.blockType === 'string' ? chunk.blockType : 'unknown');
        break;
      }
      case 'text-delta': {
        if (typeof chunk.text !== 'string') break;
        const partial = ensurePartial(chunk.index, 'text');
        // 已关闭块或明确声明为非文本的块，不再接收增量。
        if (!partial.closed && partial.kind === 'text') partial.text += chunk.text;
        break;
      }
      case 'block-end': {
        if (!chunk.block || typeof chunk.block.type !== 'string') break;
        const partial = ensurePartial(chunk.index, chunk.block.type);
        if (partial.closed) break; // 第一个 block-end 生效
        partial.closed = true;
        partial.kind = chunk.block.type;
        partial.blockText = chunk.block.type === 'text' && typeof chunk.block.text === 'string'
          ? chunk.block.text
          : null;
        break;
      }
      case 'finish': {
        if (!finishReason && chunk.reason) finishReason = chunk.reason;
        break;
      }
      default:
        // reasoning-delta / tool-call-delta / usage 等不参与用户回复建议。
        break;
    }
  }

  function result() {
    if (finishReason && (finishReason.kind === 'error' || finishReason.kind === 'aborted')) return null;
    const parts = [];
    for (const { index } of order) {
      const partial = partials.get(index);
      if (!partial) continue;
      if (partial.blockText !== null) {
        parts.push(partial.blockText);
      } else if (!partial.closed && partial.kind === 'text') {
        parts.push(partial.text);
      }
    }
    return parts.join('');
  }

  return {
    push,
    result,
    getFinishReason: () => finishReason,
  };
}

/**
 * 消费一次 LLM 流并返回助手正文；失败/中止时返回 null。
 * @param {AsyncIterable<any>} stream
 * @returns {Promise<string | null>}
 */
export async function collectAssistantText(stream) {
  const collector = createAssistantTextCollector();
  for await (const chunk of stream) collector.push(chunk);
  return collector.result();
}

export const __internals = { stripDecorations, clipTail };
