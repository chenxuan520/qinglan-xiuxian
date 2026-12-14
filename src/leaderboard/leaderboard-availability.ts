import { STANDALONE } from '../core/build-mode.ts';
import { GAME_MIRROR_ORIGINS, GAME_SITE_URL } from '../core/setting.ts';

export function isMirrorOrigin(origin: string): boolean {
  return (GAME_MIRROR_ORIGINS as readonly string[]).includes(origin);
}

// 官网与本机预览走同源相对接口，镜像站走显式跨域官网接口；其他分发站点与单机版关闭。
export function leaderboardAvailable(
  origin = typeof location === 'undefined' ? '' : location.origin,
) {
  if (STANDALONE) return false;
  if (origin === new URL(GAME_SITE_URL).origin || isMirrorOrigin(origin)) return true;
  try {
    const url = new URL(origin);
    return (
      url.origin === origin &&
      ['http:', 'https:'].includes(url.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export function leaderboardApiBase(
  origin = typeof location === 'undefined' ? '' : location.origin,
): string {
  if (STANDALONE || !isMirrorOrigin(origin)) return '';
  return new URL(GAME_SITE_URL).origin;
}
