export const channels = { music: '背景音乐', effects: '游戏音效', ui: '界面操作' } as const;
export type Channel = keyof typeof channels;
export type Mix = Record<Channel, number>;
export const mixKey = 'qinglan-audio-mix-v1';
export function readMix(): Mix {
  const levels = { music: 1, effects: 1, ui: 1 };
  try {
    const data = JSON.parse(localStorage.getItem(mixKey) ?? '{}');
    for (const key of Object.keys(channels) as Channel[]) {
      const value = data?.[key];
      if (Number.isFinite(value) && value >= 0 && value <= 1) levels[key] = value;
    }
  } catch {
    /* 禁用存储时使用默认音量。 */
  }
  return levels;
}
