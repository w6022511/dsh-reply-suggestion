/**
 * 插件配置契约：零依赖的 standard-schema v1 实现。
 *
 * Cordis 在加载插件时会调用 `Config['~standard'].validate(raw)`，
 * 用返回的 `{ value }` 作为 `apply(ctx, config)` 的第二个参数。
 * 这里刻意采取“宽松纠正”而不是报错：越界数值夹到合法区间、类型不符回退默认值，
 * 避免用户写错一个数字就把整个插件拦在加载阶段（写错的项会在插件日志里体现为默认值）。
 *
 * 本文件不导入任何第三方包，因此以普通 profile Bundle 安装时无需解析额外依赖。
 */

/** 归一化后的默认配置。 */
export const DEFAULTS = Object.freeze({
  enabled: true,
  provider: '',
  model: '',
  maxChars: 80,
  maxTokens: 160,
  timeoutMs: 25_000,
  retry: 1,
  temperature: 0.3,
  dedupe: true,
});

/** 数值字段的合法区间，超出即夹紧。 */
const LIMITS = {
  maxChars: [20, 200],
  maxTokens: [16, 512],
  timeoutMs: [3_000, 120_000],
  retry: [0, 2],
  temperature: [0, 1.5],
};

const TRUE_WORDS = new Set(['true', '1', 'yes', 'on', '是', '开']);
const FALSE_WORDS = new Set(['false', '0', 'no', 'off', '否', '关']);

function asBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    if (TRUE_WORDS.has(lowered)) return true;
    if (FALSE_WORDS.has(lowered)) return false;
  }
  return fallback;
}

function asNumber(value, fallback, range, integer) {
  const raw = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(raw)) return fallback;
  const [min, max] = range;
  const bounded = Math.min(max, Math.max(min, raw));
  return integer ? Math.round(bounded) : bounded;
}

function asString(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

/**
 * 把用户配置归一化成完整、可信的选项对象。
 *
 * @param {unknown} raw 原始配置（可为 undefined / null / 非对象）
 * @returns {typeof DEFAULTS}
 */
export function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    enabled: asBoolean(input.enabled, DEFAULTS.enabled),
    // provider 与 model 必须成对出现才作为覆盖生效；只写一半时继续跟随当前会话路由。
    provider: asString(input.provider, DEFAULTS.provider),
    model: asString(input.model, DEFAULTS.model),
    maxChars: asNumber(input.maxChars, DEFAULTS.maxChars, LIMITS.maxChars, true),
    maxTokens: asNumber(input.maxTokens, DEFAULTS.maxTokens, LIMITS.maxTokens, true),
    timeoutMs: asNumber(input.timeoutMs, DEFAULTS.timeoutMs, LIMITS.timeoutMs, true),
    retry: asNumber(input.retry, DEFAULTS.retry, LIMITS.retry, true),
    temperature: asNumber(input.temperature, DEFAULTS.temperature, LIMITS.temperature, false),
    dedupe: asBoolean(input.dedupe, DEFAULTS.dedupe),
  };
}

/**
 * 配置里声明的固定路由；未成对声明时返回 null，表示跟随会话当轮真实路由。
 *
 * @param {typeof DEFAULTS} config
 * @returns {{provider: string, model: string} | null}
 */
export function routeOverrideOf(config) {
  if (!config || !config.provider || !config.model) return null;
  return { provider: config.provider, model: config.model };
}

/** Cordis / standard-schema 入口。 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-reply-suggestion',
    validate: (value) => ({ value: normalizeConfig(value) }),
  },
};
