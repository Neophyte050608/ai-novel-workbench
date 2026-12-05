import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const page = source('features/settings/SettingsPage.tsx');
const provider = source('features/llm-provider/LlmProviderSettings.tsx');
const cssUrl = new URL('../src/features/settings/settingsPaper.css', import.meta.url);

test('settings keep the existing entry and groups without roadmap copy or inert buttons', () => {
  assert.doesNotMatch(page + provider, /第一版|后续接入|调用链路|调用状态/);
  assert.match(page, /import '\.\/settingsPaper.css'/);
  assert.match(page, /<LlmProviderSettings\s*\/>/);
  assert.match(page, /aria-current=\{section === 'llm-provider' \? 'page' : undefined\}/);
  assert.doesNotMatch(page, /<Button\b/);
  assert.equal((provider.match(/<section\b/g) || []).length, 4);
  assert.equal((provider.match(/<Button\b/g) || []).length, 4);
  for (const handler of ['handleDiscover', 'handleRefreshModels', 'handleTest', 'handleSave']) {
    assert.match(provider, new RegExp(`onClick=\\{${handler}\\}`));
  }
});

test('settings sheets use scoped theme tokens and collapse both grids without viewport-height cards', () => {
  assert.ok(existsSync(cssUrl), 'settingsPaper.css must exist');
  const css = readFileSync(cssUrl, 'utf8');
  assert.match(provider, /className="spirit-provider-grid"/);
  assert.doesNotMatch(page + provider, /minHeight:|gridTemplateColumns:/);
  for (const token of ['surface', 'ink', 'ink-2', 'border', 'gold', 'cinnabar']) {
    assert.ok(css.includes(`var(--spirit-${token})`), `${token} theme token`);
  }
  assert.match(css, /\.spirit-settings-layout/);
  assert.match(css, /@media\s*\(max-width:\s*1100px\)/);
  assert.match(css, /@media\s*\(max-width:\s*700px\)/);
  assert.match(css, /grid-template-columns:\s*1fr/);
  assert.match(css, /overflow-wrap:\s*anywhere/);
  assert.match(css, /focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /transform:\s*none\s*!important/);
});

test('errors persist next to configuration and test outcomes are announced without color-only meaning', () => {
  assert.match(provider, /\[loadError, setLoadError\]/);
  assert.match(provider, /\[actionError, setActionError\]/);
  assert.match(provider, /role="alert"/);
  assert.match(provider, /aria-live="polite"/);
  assert.match(provider, /最近测试成功/);
  assert.match(provider, /最近测试失败/);
  for (const title of ['模型接入加载失败', '检测失败', '测试失败', '保存失败']) {
    assert.ok(provider.includes(`title: '${title}'`), `${title} notification retained`);
  }
  for (const id of ['endpoint', 'key', 'model', 'timeout']) {
    assert.ok(provider.includes(`aria-describedby="magpie-${id}-help"`));
    assert.ok(provider.includes(`id="magpie-${id}-help"`));
  }
});

test('discovery, saved-key routing, validation and save payload stay unchanged', () => {
  assert.match(provider, /await discoverMagpie\(\)/);
  assert.match(provider, /if \(result.baseUrl\) setBaseUrl\(result.baseUrl\)/);
  assert.match(provider, /setDetectedVersion\(result.version\)/);
  assert.match(provider, /setConnectionState\(result.found \? 'detected' : 'failed'\)/);
  assert.match(provider, /magpieProvider && !gatewayKey && baseUrl === magpieProvider.baseUrl && model === magpieProvider.model/);
  assert.match(provider, /await testSavedProvider\(magpieProvider.id\)/);
  assert.match(provider, /await testMagpieConnection\(\{ baseUrl, gatewayKey: gatewayKey \|\| undefined, model, providerId: magpieProvider\?\.id \}\)/);
  assert.equal((provider.match(/if \(!model\)/g) || []).length, 2);
  assert.match(provider, /Number.isFinite\(parsedTimeout\) \|\| parsedTimeout <= 0/);
  assert.match(provider, /config: \{ timeoutMs: parsedTimeout \},\s*isDefault: true,\s*isEnabled: true/);
  assert.match(provider, /await updateLlmProvider\(magpieProvider.id, payload\)/);
  assert.match(provider, /await createLlmProvider\(payload\)/);
  assert.match(provider, /setGatewayKey\(''\)/);
  assert.match(provider, /已保存；留空表示不修改/);
  assert.match(provider, /mode="password"/);
  for (const flag of ['Loading', 'Detecting', 'Testing', 'Saving']) {
    assert.match(provider, new RegExp(`finally[^}]*set${flag}\\(false\\)`));
  }
});
