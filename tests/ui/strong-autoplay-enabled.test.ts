import test from 'node:test';
import assert from 'node:assert/strict';

// 独立测试进程模拟官网编译常量，普通源码测试仍保持开关关闭。
Object.assign(globalThis, { __QINGLAN_STRONG_AI__: true });
const { autoplayBuildContent } = await import('../../src/ui/settings-ui.ts');
const { freshSave } = await import('../../src/core/progress.ts');

test('普通策略不显示帮助入口，六个选项均为四字；超强说明不含技术或广告文案', () => {
  const save = freshSave();
  for (const mode of ['default', 'native', 'survival', 'offense', 'custom'] as const) {
    save.autoplayBuild.mode = mode;
    const ordinary = autoplayBuildContent(save);
    assert.doesNotMatch(ordinary, /data-strong-help|id="strong-ai-help"/);
    assert.match(ordinary, /只影响自动选技/);
  }
  save.autoplayBuild.mode = 'strong';
  const html = autoplayBuildContent(save);
  assert.match(html, /value="strong" selected>超强策略<\/option>/);
  assert.deepEqual(
    [...html.matchAll(/<option[^>]*>([^<]+)<\/option>/g)].map((m) => m[1].length),
    [4, 4, 4, 4, 4, 4],
  );
  assert.match(html, /data-strong-help/);
  assert.match(html, /aria-controls="strong-ai-help"/);
  const card = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
  for (const fact of ['996', '80.8% → 99.2%', '54.2% → 90.0%', '+13.3%', '近三成', '终关七劫'])
    assert.ok(card.includes(fact), fact);
  assert.doesNotMatch(card, /广告|神经网络|RL|权重/);
  assert.match(html, /同时影响自动走位与自动选技/);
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
  assert.match(html, /data-strong-help/);
  assert.match(html, /观看广告永久解锁/);
  assert.match(html, /同时影响自动走位与自动选技/);
  assert.equal(save.autoplayBuild.mode, 'native');
});
