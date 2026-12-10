// 原生 popover 提供顶层绘制与外部关闭，说明卡不会被设置面板的滚动区裁切。
export function bindStrongAutoplayHelp(host: HTMLElement) {
  const button = host.querySelector<HTMLButtonElement>('[data-strong-help]');
  const card = host.querySelector<HTMLElement>('#strong-ai-help');
  if (!button || !card) return () => {};
  const events = new AbortController();
  const options = { signal: events.signal };
  let pinned = false;
  let closing = false;
  let hoverDismissed = false;
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  const open = () => card.matches(':popover-open');
  const position = () => {
    if (!open()) return;
    const rect = button.getBoundingClientRect();
    const width = card.offsetWidth;
    card.style.left = `${Math.max(16, Math.min(rect.right - width, innerWidth - width - 16))}px`;
    const height = card.offsetHeight;
    const below = rect.bottom + 8;
    card.style.top = `${Math.max(16, below + height <= innerHeight - 16 ? below : rect.top - height - 8)}px`;
  };
  const show = () => {
    clearTimeout(leaveTimer);
    if (!open()) card.showPopover();
    button.setAttribute('aria-expanded', 'true');
    position();
  };
  const hide = (focus = false, explicit = false) => {
    if (explicit) hoverDismissed = true;
    pinned = false;
    closing = true;
    if (open()) card.hidePopover();
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
    closing = false;
  };
  button.addEventListener(
    'click',
    () => {
      if (pinned) hide(false, true);
      else {
        hoverDismissed = false;
        pinned = true;
        show();
      }
    },
    options,
  );
  button.addEventListener(
    'focus',
    () => {
      if (!closing && button.matches(':focus-visible')) show();
    },
    options,
  );
  for (const element of [button, card]) {
    element.addEventListener(
      'pointerenter',
      (event) => {
        if (event.pointerType === 'mouse' && !hoverDismissed) show();
      },
      options,
    );
    element.addEventListener(
      'pointerleave',
      () => {
        if (element === button) hoverDismissed = false;
        leaveTimer = setTimeout(() => {
          if (
            !pinned &&
            !card.contains(document.activeElement) &&
            !button.matches(':focus-visible')
          )
            hide();
        }, 150);
      },
      options,
    );
    element.addEventListener(
      'focusout',
      (event) => {
        const target = event.relatedTarget as Node | null;
        if (!pinned && target !== button && !card.contains(target)) hide();
      },
      options,
    );
  }
  card
    .querySelector('[data-strong-help-close]')
    ?.addEventListener('click', () => hide(true, true), options);
  card.addEventListener(
    'toggle',
    () => {
      button.setAttribute('aria-expanded', String(open()));
      if (!open()) pinned = false;
    },
    options,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && open()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        hide(true, true);
      }
    },
    { ...options, capture: true },
  );
  window.addEventListener('resize', position, options);
  document.addEventListener('scroll', position, { ...options, capture: true });
  return () => {
    clearTimeout(leaveTimer);
    events.abort();
    if (open()) card.hidePopover();
  };
}
