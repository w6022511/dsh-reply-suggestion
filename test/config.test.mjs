import assert from 'node:assert/strict';
import test from 'node:test';

import { Config, DEFAULTS, normalizeConfig, routeOverrideOf } from '../lib/config.js';

test('Config 符合 standard-schema v1，可直接被 Cordis 校验', () => {
  const standard = Config['~standard'];
  assert.equal(standard.version, 1);
  assert.equal(typeof standard.vendor, 'string');
  const result = standard.validate({ maxChars: 40 });
  // 同步返回，不能是 Promise（Cordis 明确拒绝异步校验）。
  assert.equal(typeof result.then, 'undefined');
  assert.equal(result.value.maxChars, 40);
  assert.equal(result.value.enabled, true);
});

test('normalizeConfig 对空值与非法类型回退默认值', () => {
  for (const input of [undefined, null, 0, '', [], 'nope', true]) {
    const config = normalizeConfig(input);
    assert.deepEqual({ ...config }, { ...DEFAULTS });
  }
});

test('normalizeConfig 宽松纠正：夹紧范围、取整、识别布尔字面量', () => {
  const config = normalizeConfig({
    enabled: '关',
    provider: '  deepseek  ',
    model: 'chat',
    maxChars: 9999,
    maxTokens: 1,
    timeoutMs: -5,
    retry: 9,
    temperature: '0.7',
    dedupe: 'no',
  });
  assert.equal(config.enabled, false);
  assert.equal(config.provider, 'deepseek');
  assert.equal(config.model, 'chat');
  assert.equal(config.maxChars, 200);
  assert.equal(config.maxTokens, 16);
  assert.equal(config.timeoutMs, 3000);
  assert.equal(config.retry, 2);
  assert.equal(config.temperature, 0.7);
  assert.equal(config.dedupe, false);
});

test('normalizeConfig 把小数配置取整，避免把 160.7 传给模型', () => {
  assert.equal(normalizeConfig({ maxTokens: 160.7 }).maxTokens, 161);
  assert.equal(normalizeConfig({ retry: 1.4 }).retry, 1);
});

test('routeOverrideOf 只在 provider 与 model 同时给出时才覆盖路由', () => {
  assert.deepEqual(routeOverrideOf(normalizeConfig({ provider: 'p', model: 'm' })), { provider: 'p', model: 'm' });
  assert.equal(routeOverrideOf(normalizeConfig({ provider: 'p' })), null);
  assert.equal(routeOverrideOf(normalizeConfig({ model: 'm' })), null);
  assert.equal(routeOverrideOf(normalizeConfig({})), null);
});

test('normalizeConfig 新字段：count / language / instructions 宽松归一化', () => {
  assert.equal(DEFAULTS.count, 3);
  assert.equal(DEFAULTS.maxTokens, 320);
  assert.equal(DEFAULTS.language, 'auto');
  assert.equal(DEFAULTS.instructions, '');

  // count 夹在 1–5，支持数字字符串，并按四舍五入取整。
  assert.equal(normalizeConfig({ count: 9 }).count, 5);
  assert.equal(normalizeConfig({ count: 0 }).count, 1);
  assert.equal(normalizeConfig({ count: -3 }).count, 1);
  assert.equal(normalizeConfig({ count: '2' }).count, 2);
  assert.equal(normalizeConfig({ count: 'abc' }).count, DEFAULTS.count);
  assert.equal(normalizeConfig({ count: 2.6 }).count, 3);

  // language 只接受 auto / zh / en，大小写与空白宽松，其余回退 auto。
  assert.equal(normalizeConfig({ language: ' ZH ' }).language, 'zh');
  assert.equal(normalizeConfig({ language: 'en' }).language, 'en');
  assert.equal(normalizeConfig({ language: 'AUTO' }).language, 'auto');
  assert.equal(normalizeConfig({ language: 'fr' }).language, 'auto');
  assert.equal(normalizeConfig({ language: 3 }).language, 'auto');

  // instructions 去首尾空白并按码点截到 300，非字符串回退为空。
  assert.equal(normalizeConfig({ instructions: '  更口语一点  ' }).instructions, '更口语一点');
  assert.equal(normalizeConfig({ instructions: 123 }).instructions, '');
  assert.equal(normalizeConfig({ instructions: '   ' }).instructions, '');
  assert.equal(Array.from(normalizeConfig({ instructions: '字'.repeat(500) }).instructions).length, 300);
  assert.equal(Array.from(normalizeConfig({ instructions: '😀'.repeat(400) }).instructions).length, 300);
});
