import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ELEMENTS,
  VARIANT_ROOT_NAMES,
  spiritRootInfo,
  spiritRootNote,
  spiritRootTitle,
  weaponRootBonus,
  treasure,
  type ElementId,
} from '../../src/core/data.ts';
import { freshSave, type SaveData } from '../../src/core/progress.ts';
import { spiritRootDiagram, spiritRootEffects } from '../../src/ui/common-ui.ts';
import { rootRevealBody } from '../../src/town/opening-ui.ts';
import { journeyCardData } from '../../src/content/journey-card.ts';
import { powerDetailsContent } from '../../src/core/power-details-ui.ts';
import { importConfirmPanel, rootPickerView } from '../../src/ui/lobby-ui.ts';
import { useMedicine } from '../../src/items/medicine.ts';

function variant(element: ElementId = 'water'): SaveData {
  const save = freshSave('heaven', [element], 'dual', () => 0.5);
  save.spiritRoot = 'variant';
  save.rootElements = [element];
  return save;
}

test('异灵根按五行显示异名，其他灵根保持原名', () => {
  assert.deepEqual(Object.fromEntries(ELEMENTS.map((e) => [e.id, VARIANT_ROOT_NAMES[e.id]])), {
    metal: '雷',
    wood: '风',
    water: '冰',
    fire: '血',
    earth: '暗',
  });
  for (const element of ELEMENTS)
    assert.equal(spiritRootTitle('variant', [element.id]), `${VARIANT_ROOT_NAMES[element.id]}灵根`);
  for (const root of ['heaven', 'dual', 'triple', 'quad', 'five', 'none'])
    assert.equal(spiritRootTitle(root, ['water']), spiritRootInfo(root).name);
  assert.equal(spiritRootTitle('variant', []), '异灵根');
  assert.equal(spiritRootTitle('variant', ['water', 'fire']), '异灵根');
  assert.equal(spiritRootTitle('variant', ['unknown']), '异灵根');
  assert.equal(spiritRootTitle('variant', ['constructor']), '异灵根');
  assert.equal(spiritRootNote('variant', ['constructor']), '');
});

test('异灵根说明只在单一合法五行时生成', () => {
  assert.equal(spiritRootNote('variant', ['water']), '异灵根 · 水之异');
  assert.equal(spiritRootNote('variant', ['fire']), '异灵根 · 火之异');
  assert.equal(spiritRootNote('heaven', ['water']), '');
  assert.equal(spiritRootNote('variant', []), '');
  assert.equal(spiritRootNote('variant', ['water', 'fire']), '');
});

test('命盘显示冰灵根、水系点亮并带冰字标记，天灵根不带标记', () => {
  const save = variant('water');
  const html = spiritRootDiagram(save);
  assert.match(html, /<strong>冰灵根<\/strong>/);
  assert.match(html, /aria-label="冰灵根；异灵根 · 水之异；/);
  assert.match(
    html,
    /class="root-node is-active"[^>]*>[\s\S]*?<span>水<\/span><small class="root-variant-mark">冰<\/small>/,
  );
  const heaven = freshSave('heaven', ['water'], 'dual', () => 0.5);
  const normal = spiritRootDiagram(heaven);
  assert.match(normal, /<strong>天灵根<\/strong>/);
  assert.doesNotMatch(normal, /root-variant-mark/);
});

test('灵根效果与开局揭示显示异名和说明', () => {
  const save = variant('water');
  const effects = spiritRootEffects(save);
  assert.ok(effects.includes('异灵根 · 水之异'));
  const reveal = rootRevealBody(save);
  assert.ok(reveal.includes('<h3>冰灵根</h3>'));
  assert.ok(reveal.includes('异灵根 · 水之异'));
});

test('留影、详细属性、导入摘要与广告预览的显示位同步', () => {
  const save = variant('water');
  assert.equal(journeyCardData(save).root.name, '冰灵根');
  assert.ok(powerDetailsContent(save).includes('冰灵根基础'));
  const imported = importConfirmPanel({ save, run: null })[2];
  assert.ok(imported.includes('冰灵根'));
  const picker = rootPickerView(save, 'variant', ['water']);
  assert.ok(picker.includes('>异灵根<'));
  assert.ok(picker.includes('水'));
});

test('补天提示使用异名，本质数值不变', () => {
  const save = freshSave('heaven', ['water'], 'dual', () => 0.5);
  save.spiritRoot = 'dual';
  save.rootElements = ['water', 'metal'];
  save.medicine.bag.butian = 1;
  const result = useMedicine(save, 'butian', false, 1, () => 0.5);
  assert.equal(result.ok, true);
  assert.equal(save.spiritRoot, 'variant');
  assert.ok(result.message.includes(spiritRootTitle('variant', save.rootElements)));
  assert.equal(
    weaponRootBonus('variant', save.rootElements, treasure('ice')),
    spiritRootInfo('variant').damageBonus / 100,
  );
});
