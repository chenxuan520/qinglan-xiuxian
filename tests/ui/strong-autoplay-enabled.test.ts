import test from 'node:test';
import assert from 'node:assert/strict';

// 独立测试进程模拟官网编译常量，普通源码测试仍保持开关关闭。
Object.assign(globalThis, { __QINGLAN_STRONG_AI__: true });
const { autoplayBuildContent } = await import('../../src/ui/settings-ui.ts');
const { freshSave } = await import('../../src/core/progress.ts');

test('官网策略选项与44px帮助入口，超强说明不包含技术或广告文案', () => {
  const save = freshSave();
  const html = autoplayBuildContent(save);
  assert.match(html, /value="strong"/);
  assert.match(html, /data-strong-help/);
  assert.match(html, /aria-controls="strong-ai-help"/);
  const card = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
  for (const fact of ['996', '80.8% → 99.2%', '54.2% → 90.0%', '+13.3%', '近三成', '终关七劫'])
    assert.ok(card.includes(fact), fact);
  assert.doesNotMatch(card, /广告|神经网络|RL|权重/);
  assert.match(html, /只影响自动选技/);
});

test('超强预览显示独立解锁区与动态底注，存档仍保留原模式', () => {
  const save = freshSave();
  save.autoplayBuild.mode = 'native';
  const html = autoplayBuildContent(save, {
    preview: true,
    unlocked: false,
    status: 'idle',
    seconds: 5,
  });
  assert.match(html, /value="strong" selected/);
  assert.match(html, /观看广告永久解锁/);
  assert.match(html, /同时影响自动走位与自动选技/);
  assert.equal(save.autoplayBuild.mode, 'native');
});
