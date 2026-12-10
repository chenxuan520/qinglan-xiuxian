import test from 'node:test';
import assert from 'node:assert/strict';
import { bindStrongAutoplayHelp } from '../../src/ui/strong-autoplay-help.ts';

test('说明卡覆盖按钮时，Esc/关闭后产生的鼠标进入事件不会重新打开', (t) => {
  class Element extends EventTarget {
    visible = false;
    style = {};
    offsetWidth = 288;
    offsetHeight = 288;
    matches(selector: string) {
      return selector === ':popover-open' && this.visible;
    }
    getBoundingClientRect() {
      return { right: 280, top: 40, bottom: 84 };
    }
    setAttribute() {}
    contains() {
      return false;
    }
    showPopover() {
      this.visible = true;
    }
    hidePopover() {
      this.visible = false;
    }
    focus() {
      this.dispatchEvent(new Event('focus'));
    }
  }
  const button = new Element(),
    card = new Element(),
    close = new Element();
  Object.assign(card, { querySelector: () => close });
  const page = Object.assign(new EventTarget(), { activeElement: null });
  const values = { document: page, window: new EventTarget(), innerWidth: 568, innerHeight: 320 };
  for (const [key, value] of Object.entries(values)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key),
    );
  }
  const unbind = bindStrongAutoplayHelp({
    querySelector: (s: string) => (s === '[data-strong-help]' ? button : card),
  } as any);
  t.after(unbind);
  const enter = () =>
    button.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
  const leave = () => button.dispatchEvent(new Event('pointerleave'));
  for (const dismiss of [
    () =>
      page.dispatchEvent(
        Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }),
      ),
    () => close.dispatchEvent(new Event('click')),
  ]) {
    enter();
    assert.equal(card.visible, true);
    dismiss();
    assert.equal(card.visible, false);
    enter(); // 顶层卡片消失后，底下的按钮收到浏览器补发的 pointerenter。
    assert.equal(card.visible, false);
    leave();
  }
  enter();
  assert.equal(card.visible, true, '真正移出按钮后可以再次悬停查看');
  button.dispatchEvent(new Event('click'));
  button.dispatchEvent(new Event('click'));
  enter();
  assert.equal(card.visible, false, '点击关闭同样抑制迟到悬停');
  button.dispatchEvent(new Event('click'));
  assert.equal(card.visible, true, '显式点击仍可重新展开');
});
