export interface SceneShift {
  game: object | null;
  from: number;
  to: number;
  since: number;
}

/** 根据本帧目标境更新过场状态：同一局内目标变化才开始过场；新局或首帧直接定格 */
export function nextSceneShift(
  prev: SceneShift | null,
  game: object,
  target: number,
  time: number,
): SceneShift {
  if (!prev || prev.game !== game) return { game, from: target, to: target, since: -Infinity };
  if (prev.to === target) return prev;
  return { game, from: prev.to, to: target, since: time };
}

/** 换境圆半径：前半程扩到短边安全内，后半程继续铺满四角；p=0.5 时完整一圈可见。 */
export function sceneShiftRadius(progress: number, width: number, height: number, scale: number) {
  const p = Math.min(1, Math.max(0, progress));
  const fit = Math.max(0, Math.min(width, height) / 2 / scale - 16 / scale);
  const max = Math.hypot(width, height) / 2 / scale + 40;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return p <= 0.5 ? smooth(p / 0.5) * fit : fit + smooth((p - 0.5) / 0.5) * (max - fit);
}
