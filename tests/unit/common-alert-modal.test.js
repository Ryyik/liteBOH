import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractArrowFn, flattenSource, squeezeSource, stripComments } from '../helpers/source.js';

/**
 * CommonAlertModal 的可访问性与关闭语义。
 *
 * 分两层：
 *   · **行为**：`doConfirm` / `close` / `handleOverlayClick` 三个出口直接跑（本仓没有
 *     jsdom 与 @vue/test-utils，组件挂不起来 —— 见 tests/unit/scroll-stage.test.js），
 *     断言 emit 的先后与 closeOnOverlay 的闸门；
 *   · **接线**：role/aria 的 id 必须真的挂在标题与正文上、Esc 只能有一个出口、滚锁读同一个真源。
 */

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const source = read('src/components/CommonAlertModal.vue');
const code = () => squeezeSource(stripComments(source));
const mark = () => flattenSource(stripComments(source));
const flat = (snippet) => flattenSource(snippet);

const build = (props) => {
  const emit = vi.fn();
  const definitions = ['doConfirm', 'close', 'handleOverlayClick']
    .map((name) => extractArrowFn(source, name))
    .join('\n');
  const api = new Function(
    'props',
    'emit',
    `${definitions}\nreturn { doConfirm, close, handleOverlayClick };`,
  )(props, emit);
  return { ...api, emit };
};

describe('CommonAlertModal · 关闭出口（行为）', () => {
  it('确定：先同步 visible，再发 confirm', () => {
    const { doConfirm, emit } = build({ closeOnOverlay: true });
    doConfirm();
    expect(emit.mock.calls).toEqual([['update:visible', false], ['confirm']]);
  });

  it('关闭：与确定同一条两段式（visible + close），调用方只监听一处也不丢状态', () => {
    const { close, emit } = build({ closeOnOverlay: true });
    close();
    expect(emit.mock.calls).toEqual([['update:visible', false], ['close']]);
  });

  it('点遮罩按 closeOnOverlay 放行或拦截', () => {
    const allowed = build({ closeOnOverlay: true });
    allowed.handleOverlayClick();
    expect(allowed.emit).toHaveBeenCalledTimes(2);

    const blocked = build({ closeOnOverlay: false });
    blocked.handleOverlayClick();
    expect(blocked.emit).not.toHaveBeenCalled();
  });
});

describe('CommonAlertModal · 语义与接线（源码守卫）', () => {
  it('overlay 是 dialog，标题与正文各自有真实 id 并被引用', () => {
    const text = mark();
    const js = code();
    expect(text).toContain(flat('role="dialog"'));
    expect(text).toContain(flat('aria-modal="true"'));
    expect(text).toContain(flat(':aria-labelledby="titleId"'));
    // 只在有正文时挂 describedby：message 为空时指向一个空 <p> 会让读屏器读一段空白
    expect(text).toContain(flat(':aria-describedby="message ? messageId : undefined"'));
    // id 必须落在真正渲染标题/正文的节点上，只声明常量等于 describedby 指向空节点
    expect(text).toContain(flat('<h3 :id="titleId"'));
    expect(text).toContain(flat('<p :id="messageId"'));
    // 两个 id 同源且用 useId 保证多实例不撞
    expect(js).toContain('const titleId = `common-alert-title-${instanceId}`');
    expect(js).toContain('const messageId = `common-alert-message-${instanceId}`');
  });

  it('Esc 只有焦点陷阱一个出口（不再叠一层手写 keydown）', () => {
    const text = mark();
    expect(text).toContain(flat('createDialogFocusTrapDirective'));
    expect(text).toContain(flat('v-dialog-focus="close"'));
    expect(text).not.toContain(flat('@keydown.esc'));
  });

  it('打开时锁滚动，且走全站唯一真源 useBodyScrollLock', () => {
    const text = mark();
    expect(text).toContain(flat('useBodyScrollLock(() => props.visible'));
    expect(text).not.toContain(flat('body.style.overflow'));
  });

  it('确定按钮显式 type="button"（弹层不会被表单隐式提交）', () => {
    expect(mark()).toContain(flat('<button type="button" class="alert-confirm-btn"'));
  });
});
