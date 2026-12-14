import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACTIVE_TOUR_STEPS,
  MACRO_TOUR_STEP,
  TOUR_STEPS,
  tourPlacement,
  tourStep,
  withMacroTourStep,
} from '../../src/ui/interface-tour-model.ts';

test('竖屏导览指向可见的设置按钮，横屏与非战斗步骤保持原样', () => {
  for (let index = 0; index < TOUR_STEPS.length; index++) {
    const original = TOUR_STEPS[index];
    assert.equal(tourStep(index), original);
    if (original.scene !== 'battle') assert.equal(tourStep(index, true), original);
  }
  const index = TOUR_STEPS.findIndex((step) => step.target === '.combat-actions');
  assert.equal(tourStep(index, true).target, '[data-action="pause"]');
  assert.match(tourStep(index, true).copy, /点右上 ⚙ 可暂停并查看伤害、指南、音效与全屏/);
});

test('导览完整覆盖行前、战斗、升级和结算，不增加游戏动作', () => {
  assert.equal(TOUR_STEPS[0].scene, 'home');
  assert.equal(TOUR_STEPS.at(-1)!.scene, 'result');
  for (const scene of ['settings', 'treasure', 'cultivation', 'medicine', 'battle', 'upgrade'])
    assert.ok(TOUR_STEPS.some((step) => step.scene === scene));
  for (const step of TOUR_STEPS) assert.doesNotMatch(step.copy, /广告/);
});

test('高亮与说明卡在四种视口的边角保持可见，有空位时不相互遮挡', () => {
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
    { width: 844, height: 390 },
  ]) {
    const card = { width: Math.min(310, viewport.width - 24), height: 230 };
    for (const target of [
      { left: 10, top: 10, width: 50, height: 40 },
      { left: viewport.width - 60, top: 20, width: 50, height: 40 },
      { left: 10, top: viewport.height - 60, width: 150, height: 40 },
    ]) {
      const placement = tourPlacement(target, viewport, card);
      const h = placement.hole,
        c = placement.card;
      assert.ok(
        c.x >= 0 &&
          c.y >= 0 &&
          c.x + card.width <= viewport.width &&
          c.y + card.height <= viewport.height,
      );
      assert.ok(
        h.x >= 0 &&
          h.y >= 0 &&
          h.x + h.width <= viewport.width &&
          h.y + h.height <= viewport.height,
      );
      const overlap =
        Math.max(0, Math.min(c.x + card.width, h.x + h.width) - Math.max(c.x, h.x)) *
        Math.max(0, Math.min(c.y + card.height, h.y + h.height) - Math.max(c.y, h.y));
      assert.equal(overlap, 0);
    }
  }
});

test('官网启用宏观 AI 后首次导览紧接设置介绍顶栏问道参谋，且不含广告字样', () => {
  assert.equal(ACTIVE_TOUR_STEPS.length, TOUR_STEPS.length);
  const officialSteps = withMacroTourStep(MACRO_TOUR_STEP);
  assert.equal(officialSteps.length, TOUR_STEPS.length + 1);
  const settingsIdx = officialSteps.findIndex((s) => s.target === '[data-action="settings"]');
  assert.equal(officialSteps[settingsIdx + 1], MACRO_TOUR_STEP);
  assert.equal(officialSteps[settingsIdx + 1].scene, 'home');
  assert.doesNotMatch(MACRO_TOUR_STEP.copy, /广告/);
  assert.equal(tourStep(settingsIdx + 1, false, officialSteps), MACRO_TOUR_STEP);

  const compactBattleIdx = officialSteps.findIndex((s) => s.target === '.combat-actions');
  assert.equal(tourStep(compactBattleIdx, true, officialSteps).target, '[data-action="pause"]');
});
