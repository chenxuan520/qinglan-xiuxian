import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(globalThis, {
  __QINGLAN_STRONG_AI__: true,
  document: { visibilityState: 'visible', addEventListener() {} },
});
const { createRuntimeLoop } = await import('../../src/battle/runtime-loop.ts');
const { strongAutoplayClient } = await import('../../src/battle/strong-autoplay-client.ts');
const { Game } = await import('../../src/battle/game.ts');
const { freshSave } = await import('../../src/core/progress.ts');
const { autoplayInput, autoplayMoveInterval } = await import('../../src/battle/autoplay.ts');

test('实际循环沿用走位间隔和0.9秒择法；新局、续局、手自动与策略切换重置动作', (t) => {
  const save = freshSave('dual', ['wood', 'water'], 'dual', () => 0.5);
  save.autoplay = true;
  save.autoplayBuild.mode = 'strong';
  let game = new Game(save, 0, 0, () => 0.5);
  // 这里只隔离调度时钟，推理精度及真实战斗编码由 neural-autoplay 测试覆盖。
  game.update = () => {};
  const moves = t.mock.method(strongAutoplayClient!, 'input', (_g, settings) =>
    settings.autoplay && settings.autoplayBuild.mode === 'strong' ? { x: -1, y: 0 } : null,
  );
  const choices = t.mock.method(strongAutoplayClient!, 'choice', () => ({
    index: 1,
    reroll: false,
  }));
  const resets = t.mock.method(strongAutoplayClient!, 'reset');
  const actions: string[] = [];
  const loop = createRuntimeLoop({
    save,
    game: () => game,
    guideSource: { current: null },
    marketEventSource: { current: null },
    clickDestination: () => null,
    keys: new Set(),
    touchInput: () => ({ x: 0, y: 0 }),
    saveLock: () => null,
    settled: () => false,
    panel: () => '',
    settlementRetryAt: () => 0,
    clearInput() {},
    renderChoices() {},
    renderPause() {},
    persist() {},
    updateHud() {},
    handleAction(action, id) {
      actions.push(`${action}:${id}`);
    },
  } as any);
  loop.lastFrame = 0;
  loop.tick(1, false);
  assert.deepEqual(game.input, { x: -1, y: 0 });
  assert.equal(resets.mock.callCount(), 1);
  assert.equal(loop.nextAiMove, autoplayMoveInterval(game));
  loop.tick(30, false);
  assert.equal(moves.mock.callCount(), 1, '间隔内不重复决策');
  loop.tick(130, false);
  assert.equal(moves.mock.callCount(), 2);
  game.state = 'upgrade';
  game.choices = [
    { type: 'weapon', id: 'sword', level: 2 },
    { type: 'passive', id: 'power', level: 1 },
  ];
  loop.tick(930, false);
  assert.equal(choices.mock.callCount(), 0);
  loop.tick(1065, false);
  assert.deepEqual(actions, ['choose:1']);
  game.state = 'playing';
  save.autoplayBuild.mode = 'native';
  const ordinary = autoplayInput(game);
  loop.tick(1070, false);
  assert.deepEqual(game.input, ordinary);
  assert.equal(resets.mock.callCount(), 2);
  save.autoplay = false;
  loop.tick(1080, false);
  assert.deepEqual(game.input, { x: 0, y: 0 });
  assert.equal(resets.mock.callCount(), 3);
  save.autoplay = true;
  loop.tick(1090, false);
  assert.equal(resets.mock.callCount(), 4);
  game = Game.restore(save, game.snapshot())!;
  assert.ok(game);
  game.update = () => {};
  loop.tick(1100, false);
  assert.equal(resets.mock.callCount(), 5, '续局实例重新决策');
  save.autoplay = false;
  save.autoplayBuild.mode = 'strong';
  game = Game.createEndless(save, { weapons: [save.starter], passives: [] }, () => 0.5);
  game.update = () => {};
  loop.tick(1110, false);
  assert.notEqual(game.save, save, '无尽继续使用隔离存档');
  assert.equal(game.save.autoplay, false);
  save.autoplay = true;
  loop.tick(1120, false);
  assert.deepEqual(game.input, { x: -1, y: 0 }, '无尽入场后开启自动仍应启用超强');
  assert.equal(moves.mock.calls.at(-1)!.arguments[1], save, '调度传实时控制状态');
  assert.equal(game.save.autoplay, false, '不篡改无尽克隆存档');
});
