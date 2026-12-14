import { itemArt } from '../items/item-art.ts';
import { assetUrl } from './asset-url.ts';

export function icon(id: string, color = 'currentColor', cls = '') {
  const art = itemArt(id);
  if (art)
    return `<span class="icon item-art ${cls}" aria-hidden="true" style="background-image:url('${assetUrl(art.src)}');background-size:400% ${art.rows * 100}%;background-position:${(art.column / 3) * 100}% ${(art.row / (art.rows - 1)) * 100}%"></span>`;
  return `<span class="icon ${cls}" aria-hidden="true" style="color:${color}">◇</span>`;
}
const smallIconPaths: Record<string, string> = {
  sound: '<path d="m11 5-6 5H2v4h3l6 5ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="m11 5-6 5H2v4h3l6 5ZM16 9l6 6m0-6-6 6"/>',
  settings:
    '<path d="m10 2-.6 3-2.3 1.3-2.9-1-2 3.4 2.3 2v2.6l-2.3 2 2 3.4 2.9-1 2.3 1.3.6 3h4l.6-3 2.3-1.3 2.9 1 2-3.4-2.3-2v-2.6l2.3-2-2-3.4-2.9 1L14.6 5 14 2Z"/><circle cx="12" cy="12" r="3"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  gem: '<path d="m12 2 8 10-8 10-8-10Zm0 0v20M4 12h16"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  book: '<path d="M3 4q5-1 9 3 4-4 9-3v15q-5-1-9 3-4-4-9-3ZM12 7v15"/>',
  refresh: '<path d="M20 7A9 9 0 1 0 21 15M20 2v6h-6"/>',
  advisor:
    '<path d="M5.4 9.2A7.8 7.8 0 0 1 14.8 4.6M18.6 14.8A7.8 7.8 0 0 1 9.2 19.4"/><path d="M12 4.6Q13 11 19.4 12 13 13 12 19.4 11 13 4.6 12 11 11 12 4.6Z" fill="currentColor" fill-opacity=".22"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.1" cy="5.9" r="1.1" fill="currentColor" stroke="none"/><circle cx="5.9" cy="18.1" r=".95" fill="currentColor" stroke="none"/>',
  auto: '<g class="auto-cycle-arc"><path d="M12 4a8 8 0 1 1-8 8"/><path d="m1.5 14.5 2.5-2.5 2.5 2.5"/></g><path d="m10 8.5 5.5 3.5-5.5 3.5Z" fill="currentColor" stroke="none"/>',
};
export const smallIcon = (id: string) => {
  const compact = id === 'auto' || id === 'gear';
  return `<svg${compact ? ' width="24" height="24"' : ''} viewBox="0 0 24 24" class="small-icon" fill="none" stroke="currentColor" stroke-width="${compact ? 2 : 1.5}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${smallIconPaths[id === 'gear' ? 'settings' : id] || smallIconPaths.gem}</svg>`;
};
