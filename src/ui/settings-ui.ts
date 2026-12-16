import { channels, readMix, type Channel } from '../battle/audio-mix.ts';
import type { SaveData } from '../core/progress.ts';
import { offlinePanel } from '../services/offline.ts';
import { AUTOPLAY_BUILDS } from '../battle/autoplay-build.ts';
import { TREASURES } from '../core/data.ts';
import { damageNumbersControl } from '../battle/damage-numbers.ts';
import { AD_SECONDS } from '../ads/ad-rules.ts';
import { STRONG_AI_ENABLED } from '../core/build-mode.ts';
import { strongAutoplayClient } from '../battle/strong-autoplay-client.ts';
import {
  strongAutoplayUnlockContent,
  type StrongAutoplaySettingsView,
} from './strong-autoplay-settings.ts';

export function autoplayBuildContent(save: SaveData, strong?: StrongAutoplaySettingsView) {
  const build = save.autoplayBuild;
  const selected =
    STRONG_AI_ENABLED && strong?.preview
      ? 'strong'
      : !STRONG_AI_ENABLED && build.mode === 'strong'
        ? 'default'
        : build.mode;
  const current = AUTOPLAY_BUILDS.find((mode) => mode.id === selected)!;
  return `<div class="settings-build-row"><label class="settings-build-field">自动策略<select id="autoplay-build-mode" aria-label="自动策略">${AUTOPLAY_BUILDS.filter(
    (mode) => mode.id !== 'strong' || STRONG_AI_ENABLED,
  )
    .map(
      (mode) =>
        `<option value="${mode.id}" ${mode.id === selected ? 'selected' : ''}>${mode.name}</option>`,
    )
    .join(
      '',
    )}</select></label>${STRONG_AI_ENABLED && selected === 'strong' ? '<button class="settings-build-help" type="button" data-strong-help aria-label="了解超强自动策略" aria-controls="strong-ai-help" aria-expanded="false"><span aria-hidden="true">?</span></button><aside id="strong-ai-help" class="strong-ai-help" popover="auto" aria-labelledby="strong-ai-help-title"><div class="strong-ai-help-heading"><h3 id="strong-ai-help-title">超强 · 避险择法</h3><button type="button" data-strong-help-close aria-label="关闭策略说明">×</button></div><p>同时接管自动走位与自主择法，主动规避弹幕与妖王锁定阵，高效拾取玄铁；结合当前灵根、正魔路线与炼器阶数，动态搭配器法。</p><p>996 局实战对比亮点：</p><ul><li>双灵根通关率 <b>80.8% → 99.2%</b></li><li>三灵根通关率 <b>54.2% → 90.0%</b></li><li>高阶偏科锻造胜率 <b>+13.3%</b></li><li>平均拾铁提升近三成</li><li>终关七劫胜率同步提升</li></ul><small>对比结果来自固定开局的模拟实战，不保证每局通关。</small></aside>' : ''}</div><p>${current.description}</p>${
    selected === 'custom'
      ? `<div class="settings-build-targets">${build.targets
          .map(
            (id, slot) =>
              `<label class="settings-build-field">第${['一', '二', '三', '四', '五', '六'][slot]}顺位<select id="autoplay-build-target-${slot}" aria-label="自动历练优先培养的第${['一', '二', '三', '四', '五', '六'][slot]}顺位法宝"><option value="">不指定</option>${(
                ['orthodox', 'demonic'] as const
              )
                .map(
                  (school) =>
                    `<optgroup label="${school === 'orthodox' ? '正道' : '魔道'}法宝">${TREASURES.filter(
                      (t) => t.school === school,
                    )
                      .map(
                        (t) =>
                          `<option value="${t.id}" ${t.id === id ? 'selected' : ''}>${t.name}</option>`,
                      )
                      .join('')}</optgroup>`,
                )
                .join('')}</select></label>`,
          )
          .join(
            '',
          )}</div><p>${build.targets.some(Boolean) ? '按顺位优先拿取并培养；功法格有限，靠后的顺位可能来不及觉醒。须符合本局路线。' : '尚未指定法宝，暂按默认路线选择。'}</p>`
      : ''
  }${STRONG_AI_ENABLED && selected === 'strong' ? strongAutoplayUnlockContent(strong ?? { preview: false, unlocked: strongAutoplayClient?.unlocked ?? false, status: 'idle', seconds: AD_SECONDS }) : ''}<p class="panel-note">${selected === 'strong' ? '同时影响自动走位与自动选技。' : '只影响自动选技。'}设置随存档与轮回保留。</p>`;
}

export function settingsSoundNote(save: Pick<SaveData, 'sound' | 'volume'>) {
  if (!save.sound) return '当前静音，可先调整音量，再开启声音。';
  if (save.volume === 0) return '音量为零，调高后恢复播放。';
  return '总音量控制全部声音，分项音量保存在本机。';
}

function mixControls() {
  const levels = readMix();
  return (Object.keys(channels) as Channel[])
    .map((key) => {
      const value = Math.round(levels[key] * 100);
      return `<label class="settings-volume">${channels[key]} <output>${value}%</output><input type="range" min="0" max="100" value="${value}" data-channel="${key}" aria-label="${channels[key]}音量" /></label>`;
    })
    .join('');
}
export function settingsContent(
  save: SaveData,
  showDamageNumbers = true,
  ranking = '',
  strong?: StrongAutoplaySettingsView,
) {
  return `<div class="settings-copy"><div class="save-record"><div class="save-record-copy"><h3>此世存档</h3><p>把这一世的修为与旧事收进行囊。普通模式可续未尽历练；极限未完战斗重开会回到保存的战况并暂停。</p><small>导出存档文件，换设备也能接续这一世。</small></div><div class="save-actions"><button class="secondary-button" data-action="export-save">导出此世</button><button class="secondary-button" data-action="import-save">导入旧档</button><input id="save-import" type="file" accept=".json,application/json" hidden></div></div><section class="settings-autoplay" aria-labelledby="settings-autoplay-title"><div class="settings-section-heading"><h3 id="settings-autoplay-title">自动历练</h3><button class="secondary-button" data-action="autoplay" aria-label="自动历练" aria-pressed="${save.autoplay}">${save.autoplay ? '关闭' : '开启'}</button></div><p>开启后进入历练会自动走位、拾取与选择机缘；战斗中可随时切回手动。手机浏览器支持时，前台自动历练保持屏幕常亮，暂停或切到后台时解除。</p><div id="settings-autoplay-build">${autoplayBuildContent(save, strong)}</div></section><section class="settings-display">${damageNumbersControl(showDamageNumbers)}<p>关闭后不显示战斗伤害跳字，血条和伤害统计仍可查看。</p></section>${ranking}<section id="screen" hidden></section><section class="settings-sound" aria-labelledby="settings-sound-title"><div class="settings-section-heading"><h3 id="settings-sound-title">音乐与音效</h3><button class="secondary-button" data-action="settings-sound" aria-pressed="${save.sound}">${save.sound ? '关闭声音' : '开启声音'}</button></div><label class="settings-volume">总音量 <output>${Math.round(save.volume * 100)}%</output><input type="range" min="0" max="100" value="${Math.round(save.volume * 100)}" data-volume aria-label="音乐与音效音量" /></label>${mixControls()}<p data-settings-sound-note>${settingsSoundNote(save)}</p></section><details class="disclosure settings-section" data-disclosure="offline"><summary><span>离线资源</span><small data-offline-summary>按需缓存，断网游玩</small></summary>${offlinePanel()}</details></div>`;
}
