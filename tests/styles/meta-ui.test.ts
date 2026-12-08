import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { guideContent } from '../../src/guide/guide.ts';
import { GAME_SITE_URL, SUPPORT_CODE_IMAGE } from '../../src/core/setting.ts';
import { freshSave, realmCost, realmInfo } from '../../src/core/progress.ts';
import { spiritPower } from '../../src/core/spirit-power.ts';
import { chronicleContent } from '../../src/content/chronicle-content.ts';
import { autoplayButton, choiceCard, controls, realmVerse } from '../../src/ui/common-ui.ts';
import { Game } from '../../src/battle/game.ts';
import { formatNumber } from '../../src/core/number-format.ts';
import { lobbyView } from '../../src/ui/lobby-ui.ts';
import { settingsContent } from '../../src/ui/settings-ui.ts';
import { mortalTabContent } from '../../src/town/mortal-ui.ts';
import { SECT_ARTS } from '../../src/battle/sect-art-data.ts';
import { SECTS, MAX_MASTERY } from '../../src/town/mortal-data.ts';
import { advanceMortal, joinSect, sectDues, studyPlan } from '../../src/town/mortal.ts';
import { SECT_SPECIALTIES } from '../../src/sect/sect-service-data.ts';
import { cultivationPanel } from '../../src/content/cultivation-ui.ts';

const source = [
  'main.ts',
  'ui/action-controller.ts',
  'battle/scene-flow.ts',
  'battle/battle-hud.ts',
  'content/catalog-ui.ts',
  'content/cultivation-ui.ts',
  'content/bestiary-ui.ts',
  'town/opening-ui.ts',
  'ui/lobby-ui.ts',
  'ui/settings-ui.ts',
]
  .map((file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8'))
  .join('\n');
const styleEntry = readFileSync(new URL('../../src/styles/styles.ts', import.meta.url), 'utf8');
const styles = [...styleEntry.matchAll(/import '\.\/([^']+\.css)'/g)]
  .map((match) => match[1])
  .concat('../battle/battle-hud.css')
  .map((file) => readFileSync(new URL(`../../src/styles/${file}`, import.meta.url), 'utf8'))
  .join('\n');

test('境界展示本命伤害与突破收益，指南示例与实际入场一致', () => {
  assert.doesNotMatch(cultivationPanel(freshSave(), 0).body, /当前入场气血/);
  assert.match(source, /下次突破后/);
  assert.doesNotMatch(source, /境界独立倍率|当前境界加成/);
  const guide = guideContent('cultivation');
  assert.doesNotMatch(guide, /境界倍率|境界独立乘区|基础收益/);
  for (const step of [0, 3, 6, 9, 12, 15, 18, 21]) {
    const save = freshSave();
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    const before = JSON.stringify(save);
    const power = spiritPower(save);
    const name = realmInfo(save.cultivation).name.replace('初期', '');
    assert.ok(
      guide.includes(
        `<th scope="row">${name}</th><td>${formatNumber(power.hp)}</td><td>${formatNumber(Math.round(power.weaponDamage))}</td>`,
      ),
    );
    const chronicle = chronicleContent(save);
    assert.ok(chronicle.includes(`本命基础伤害约 ${formatNumber(Math.round(power.weaponDamage))}`));
    assert.doesNotMatch(chronicle, /伤害倍率/);
    assert.equal(JSON.stringify(save), before);
  }
});

test('首页底部以轻量关于入口替代自动保存提示', () => {
  assert.match(source, /data-action="about">\$\{storageAvailable \? '关于《叩仙门》 · GitHub'/);
  assert.doesNotMatch(source, /修行进度自动保存于本机/);
  assert.match(source, /if \(action === 'about' && !shell\.game\)/);
  assert.match(source, /程序员 chenxuan，和一堆 AI 工具/);
  assert.match(source, /https:\/\/github\.com\/chenxuan520\/qinglan-xiuxian\/issues/);
  assert.equal(GAME_SITE_URL, 'https://xiuxian.011203.xyz/');
  assert.match(source, /href="\$\{shell\.GAME_SITE_URL\}"/);
  assert.match(source, /querySelector<HTMLButtonElement>\('\[data-action="about"\]'\)\?\.focus/);
});

test('关于面板与离界传承确认放置微信赞赏码，终章正文不展示打赏', () => {
  assert.equal(SUPPORT_CODE_IMAGE, '/assets/support-wechat.webp');
  assert.ok(existsSync(new URL(`../../public${SUPPORT_CODE_IMAGE}`, import.meta.url)));
  const support = source.match(/<div class="about-support">[^]*?<\/div><\/div>/)![0];
  assert.match(
    support,
    /src="\$\{shell\.assetUrl\(shell\.SUPPORT_CODE_IMAGE\)\}" alt="微信赞赏码"/,
  );
  assert.match(support, /请道友喝杯茶/);
  assert.match(support, /茶钱不换道具，也不换修为/);
  assert.match(support, /先截图，再在「扫一扫」里从相册选取/);
  const epilogueStart = source.indexOf('export function renderEpilogue');
  const epilogueRest = source.slice(epilogueStart);
  const epilogue = epilogueRest.slice(0, epilogueRest.indexOf('\nexport function ', 1));
  assert.doesNotMatch(epilogue, /SUPPORT_CODE_IMAGE|请作者喝杯茶/);
  const confirmationStart = source.indexOf("'临行留缘'");
  const confirmation = source.slice(
    confirmationStart,
    source.indexOf('export function immortalGatePanel'),
  );
  assert.match(
    confirmation,
    /<figure class="reincarnate-support"><img src="\$\{assetUrl\(SUPPORT_CODE_IMAGE\)\}"/,
  );
  assert.match(confirmation, /data-action="close">留在终章/);
  assert.match(confirmation, /data-action="confirm-reincarnate">留缘离界/);
  // 赞赏入口只是静态图片，不接任何按钮动作、奖励或弹窗。
  assert.doesNotMatch(support, /data-action/);
});

test('此世存档使用原文案并保留原导入导出动作', () => {
  assert.match(source, /class="save-record"/);
  assert.match(source, /<h3>此世存档<\/h3>/);
  assert.match(source, /把这一世的修为与旧事收进行囊/);
  assert.match(source, /普通模式可续未尽历练；极限未完战斗重开会回到保存的战况并暂停/);
  assert.match(source, /导出存档文件，换设备也能接续这一世/);
  assert.match(source, /data-action="export-save">导出此世<\/button>/);
  assert.match(source, /data-action="import-save">导入旧档<\/button>/);
  const guide = guideContent('basics');
  assert.match(guide, /设置中「此世存档」可用「导出此世」保存存档文件/);
  assert.match(guide, /点「导入旧档」/);
  assert.doesNotMatch(guide, /「存档备份」|「导入存档」/);
});

test('存档区完整移到设置首部，洞府不再保留重复入口', () => {
  const save = freshSave();
  const before = JSON.stringify(save);
  const settings = settingsContent(save);
  const cultivation = cultivationPanel(save, 0).body;
  assert.doesNotMatch(cultivation, /save-record|export-save|import-save|save-import/);
  for (const action of ['export-save', 'import-save']) {
    assert.equal([...settings.matchAll(new RegExp(`data-action="${action}"`, 'g'))].length, 1);
  }
  assert.match(
    settings,
    /<input id="save-import" type="file" accept="\.json,application\/json" hidden>/,
  );
  assert.ok(
    settings.indexOf('class="save-record"') < settings.indexOf('class="settings-autoplay"'),
  );
  assert.match(settings, /普通模式可续未尽历练；极限未完战斗重开会回到保存的战况并暂停/);
  assert.equal(JSON.stringify(save), before);
});

test('完整重开使用游戏风格的自绘复选框', () => {
  assert.match(styles, /\.reincarnate-opening input \{[^}]*appearance: none;/s);
  assert.match(styles, /\.reincarnate-opening input:checked::before/);
  assert.match(autoplayButton(true), /自动历练 · 开/);
  assert.match(autoplayButton(false), /自动历练 · 关/);
  assert.match(source, /重走十五岁那一程/);
  assert.doesNotMatch(source, /AI 代打|AI 正在挑选|从序章完整开始|自动入库|永久珍品/);
});

test('指南使用自动历练、归处与本世珍品的新称呼', () => {
  const guide = ['basics', 'medicine', 'builds', 'mortal', 'cultivation']
    .map((tab) => guideContent(tab))
    .join('');
  assert.match(guide, /自动历练/);
  assert.match(guide, /收入藏器阁/);
  assert.match(guide, /收入丹囊/);
  assert.match(guide, /本世珍品/);
  assert.doesNotMatch(guide, /AI 代打|AI 模式|自动入库|永久珍品/);
});

test('弹窗眉题不混用英文副标题', () => {
  assert.doesNotMatch(
    source,
    /炼丹炉 \/ ALCHEMY|藏器阁 \/ ARTIFACT COLLECTION|妖物志 \/ BESTIARY|洞府 \/ CULTIVATION|道法有迹 \/ THE CULTIVATOR’S HANDBOOK|修行暂歇 \/ PAUSED/,
  );
});

test('战斗中按 E 开启自动历练且移动键仍可接管', () => {
  assert.match(source, /<kbd>E<\/kbd> 开启自动历练/);
  assert.match(
    source,
    /key === 'e' && !event\.repeat && !save\.autoplay && game\?\.state === 'playing'/,
  );
  assert.match(
    controls(freshSave(), false, { available: false, active: false }, true),
    /data-action="autoplay"/,
  );
  assert.match(autoplayButton(false, true), /按 E 或点击开启自动走位、拾取与选择升级/);
  assert.match(autoplayButton(true), /点击或移动键切回手动/);
  assert.match(source, /if \(save\.autoplay\) handleAction\('autoplay'\);\s+keys\.add\(key\)/);
});

test('手机竖屏窗口文字贴顶，只有全屏或独立窗口额外避让安全区', () => {
  const start = styles.indexOf(
    '@media (pointer: coarse) and (max-width: 650px) and (orientation: portrait)',
  );
  assert.notEqual(start, -1);
  const portraitHud = styles.slice(start);
  assert.match(
    portraitHud,
    /\.game-hud\.compact-hud \{[^}]*--compact-safe-top: 0px;[^}]*top: 0;[^}]*height: calc\(36px \+ var\(--compact-safe-top\)\);[^}]*flex-wrap: nowrap;[^}]*padding: var\(--compact-safe-top\) 6px 0;/s,
  );
  assert.match(
    portraitHud,
    /:root:is\(:fullscreen, :-webkit-full-screen\) \.game-hud\.compact-hud \{[^}]*--compact-safe-top: env\(safe-area-inset-top, 0px\);/s,
  );
  assert.match(portraitHud, /@media \(display-mode: standalone\), \(display-mode: fullscreen\)/);
  assert.match(portraitHud, /\.compact-hud \.compact-actions \{[^}]*flex-wrap: nowrap;/s);
  assert.match(
    portraitHud,
    /\.compact-hud \.compact-actions \.round-button \{[^}]*order: 0;[^}]*width: 28px;[^}]*height: 28px;/s,
  );
  assert.match(portraitHud, /animation: compact-auto-cycle 2s linear infinite;/);
  assert.match(portraitHud, /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none;/s);
  assert.doesNotMatch(portraitHud, /grid-template-columns: repeat\(4, 32px\)/);
});

test('升级卡片写出伤害倍率，觉醒卡片说明觉醒一击', () => {
  const save = freshSave('none', [], 'dual', () => 0.99);
  const game = new Game(save, 0, 0, () => 0.99);
  const evolve = choiceCard(game, save, { type: 'evolve', id: 'sword', level: 7 }, 0);
  assert.match(evolve, /觉醒一击/);
  assert.match(evolve, /8 倍单次伤害，妖王至多损失 5% 气血/);
  assert.match(evolve, /伤害 ×2\.60 → ×4\.68 · 施法间隔 −30%/);
  assert.match(evolve, /class="choice-recipe-compact">配套五重功法：太玄剑经 或 血煞真经<\/div>/);
  const upgrade = choiceCard(game, save, { type: 'weapon', id: 'sword', level: 3 }, 1);
  assert.match(upgrade, /伤害 ×1\.32 → ×1\.64/);
  const fresh = choiceCard(game, save, { type: 'weapon', id: 'nail', level: 1 }, 2);
  assert.match(fresh, /配方齐备后，升级可选仙器觉醒/);
});

test('洞府去除重复灵根盘，寿元、根基与闭关仍完整展示', () => {
  const save = freshSave();
  const before = JSON.stringify(save);
  const panel = cultivationPanel(save, 0).body;
  assert.doesNotMatch(
    panel,
    /root-pentagon|spirit-root-summary|data-action="root-guide"|data-action="reincarnate"/,
  );
  for (const marker of ['lifespan-summary', 'realm-road', 'training-grid', 'data-action="retreat"'])
    assert.ok(panel.includes(marker), marker);
  assert.equal(JSON.stringify(save), before);
});

test('境界题句保留原字句，八字短句单列、较长凡人题句按语义分列', () => {
  for (const cultivation of [0, 1, 352, 10000, 100000]) {
    const save = freshSave();
    save.cultivation = cultivation;
    const text = realmVerse(realmInfo(cultivation));
    const html = lobbyView(
      save,
      0,
      0,
      false,
      { available: false, active: false },
      null,
      true,
      true,
      false,
    );
    const poem = html.match(/class="vertical-poem[^"]*">([^]*?)<\/span>/)![1];
    assert.equal(poem.replace(/<br>/g, ''), text);
    assert.equal(poem.includes('<br>'), text.replace(/[，。·\s]/g, '').length > 8);
  }
});

test('仙门先列四项所得，报价对照实际研习，满阶不展示不存在的下一阶价格', () => {
  const save = freshSave();
  save.stones = 100000;
  joinSect(save, SECTS[0].id);
  const plan = studyPlan(save);
  const html = mortalTabContent(save, 'sects', 'all');
  assert.ok(
    html.indexOf('data-sect-benefit="manual"') < html.indexOf('data-sect-benefit="medicine"'),
  );
  assert.ok(
    html.indexOf('data-sect-benefit="medicine"') < html.indexOf('data-sect-benefit="mastery"'),
  );
  assert.match(
    html,
    new RegExp(`<strong>${plan.stones} 灵石</strong><span>${plan.years} 年岁</span>`),
  );
  save.mortal.mastery[SECTS[0].id] = MAX_MASTERY;
  const full = mortalTabContent(save, 'sects', 'all');
  assert.doesNotMatch(full, /class="sect-study-quote"/);
  assert.match(full, /本门精研已满/);
});

function mainSectDues(save: ReturnType<typeof freshSave>) {
  const html = mortalTabContent(save, 'sects', 'all');
  const costs = html.slice(
    html.indexOf('class="mortal-study sect-costs"'),
    html.indexOf('data-disclosure="sect-study-rules"'),
  );
  const summary = costs.match(/data-sect-dues>([^]*?)<\/p>/)?.[1];
  assert.ok(summary, '供奉须在主卡花费区可见，不能仅依赖页首或底部规则');
  return summary
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('入宗前主卡明示当前境界供奉，真仙只显示免供奉，不改存档', () => {
  for (const step of [0, 3, 6, 9, 12, 15, 18, 21, 24]) {
    const save = freshSave();
    save.cultivation = Array.from({ length: step }, (_, i) => realmCost(i)).reduce(
      (a, b) => a + b,
      0,
    );
    if (step === 24) save.completed = [6];
    const before = structuredClone(save);
    const dues = sectDues(save);
    const text = mainSectDues(save);
    assert.ok(text.includes('城镇游历与办事计入账期；秘境、闭关不计。'));
    if (dues.stones) {
      assert.ok(text.includes(`每 ${dues.years} 人间年缴 ${dues.stones} 灵石`));
      assert.doesNotMatch(text, /本期|下期|已到期/);
    } else {
      assert.match(text, /真仙免供奉/);
      assert.doesNotMatch(text, /每 .*人间年缴|本期|下期/);
    }
    assert.deepEqual(save, before);
  }
});

test('主卡区分本期原账单和突破借寿后的下期标准，满阶仍展示供奉', () => {
  const save = freshSave('heaven', ['metal'], 'orthodox', () => 0.5);
  save.stones = 1000;
  assert.equal(joinSect(save, SECTS[0].id), true);
  advanceMortal(save, 120);
  save.cultivation = realmCost(0) + realmCost(1) + realmCost(2);
  save.lifespanBonus = 30;
  save.mortal.mastery[SECTS[0].id] = MAX_MASTERY;
  const before = structuredClone(save);
  const text = mainSectDues(save);
  assert.match(text, /本期 50 灵石 · 18\.0 人间年后到期/);
  assert.match(text, /下期：每 56 人间年缴 100 灵石/);
  const full = mortalTabContent(save, 'sects', 'all');
  assert.doesNotMatch(
    full.slice(
      full.indexOf('class="mortal-study sect-costs"'),
      full.indexOf('data-disclosure="sect-study-rules"'),
    ),
    /精研费用/,
  );
  assert.deepEqual(save, before);

  save.mortal.years = save.mortal.member!.dueAt - 0.01;
  assert.match(mainSectDues(save), /不足 0\.1 人间年后到期/);
  save.mortal.years = save.mortal.member!.dueAt;
  assert.match(mainSectDues(save), /本期 50 灵石 · 已到期/);

  save.cultivation = Array.from({ length: 24 }, (_, i) => realmCost(i)).reduce((a, b) => a + b, 0);
  save.completed = [6];
  assert.match(mainSectDues(save), /真仙免供奉/);
  assert.doesNotMatch(mainSectDues(save), /本期 50|已到期|下期/);
});

test('各宗专长作为第四项福利，入口位于福利内且费用区不再重复；未入宗只给说明', () => {
  for (const sect of SECTS) {
    const save = freshSave();
    save.stones = 1000;
    assert.equal(joinSect(save, sect.id), true);
    const before = structuredClone(save);
    const html = mortalTabContent(save, 'sects', 'all');
    const benefits = html.slice(
      html.indexOf('class="sect-benefits"'),
      html.indexOf('class="mortal-study sect-costs"'),
    );
    assert.deepEqual(
      [...benefits.matchAll(/data-sect-benefit="([^"]+)"/g)].map((m) => m[1]),
      ['manual', 'medicine', 'mastery', 'specialty', 'art'],
    );
    const fourth = benefits.slice(
      benefits.indexOf('data-sect-benefit="specialty"'),
      benefits.indexOf('data-sect-benefit="art"'),
    );
    assert.match(fourth, /<b>四<\/b>/);
    assert.ok(fourth.includes(SECT_SPECIALTIES[sect.id].text));
    assert.ok(fourth.includes('本门专长 · ' + SECT_SPECIALTIES[sect.id].title));
    assert.match(
      benefits.slice(benefits.indexOf('data-sect-benefit="art"')),
      new RegExp(`镇派绝学 · ${SECT_ARTS.find((a) => a.id === sect.id)!.name}`),
    );
    assert.equal((html.match(/data-action="sect-service-open"/g) ?? []).length, 1);
    assert.doesNotMatch(
      html.slice(html.indexOf('class="mortal-study sect-costs"')),
      /data-action="sect-service-open"/,
    );
    assert.deepEqual(save, before);
  }
  const html = mortalTabContent(freshSave(), 'sects', 'all');
  assert.match(html, /data-sect-benefit="specialty"/);
  assert.doesNotMatch(html, /data-action="sect-service-open"|data-action="mortal-leave"/);
});
