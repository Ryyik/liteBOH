import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractArrowFn, flattenSource, squeezeSource, stripComments } from '../helpers/source.js';

/**
 * AdminConfirmModal / CommonAlertModal 的焦点圈定与归还。
 *
 * 圈定、Tab 夹紧、Esc、关闭后归还焦点四件事都收在共享指令
 * `createDialogFocusTrapDirective` 里（本仓没有 jsdom，指令的 DOM 行为只能由探针复核），
 * 所以单测锁的是**接线**：两个弹层都必须绑这条指令 + 滚锁，并且不得再手写第二份 Esc；
 * `handleConfirm/handleCancel` 这些真正可跑的出口则按行为断言。
 */

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const confirmSource = read('src/components/AdminConfirmModal.vue');
const alertSource = read('src/components/CommonAlertModal.vue');
const trapSource = read('src/views/DataManagement/composables/useDialogFocusTrap.js');
const code = (source) => squeezeSource(stripComments(source));
const mark = (source) => flattenSource(stripComments(source));
const flat = (snippet) => flattenSource(snippet);

const buildConfirm = ({ kind = 'confirm', draft = '' } = {}) => {
  const emit = vi.fn();
  const definitions = ['handleConfirm', 'handleCancel', 'handleTertiary']
    .map((name) => extractArrowFn(confirmSource, name))
    .join('\n');
  const api = new Function(
    'props',
    'inputValue',
    'emit',
    `${definitions}\nreturn { handleConfirm, handleCancel, handleTertiary };`,
  )({ kind }, { value: draft }, emit);
  return { ...api, emit };
};

describe('AdminConfirmModal · 三个出口（行为）', () => {
  it('确定型对话框点确定直接放行（payload 为 true）', () => {
    const { handleConfirm, emit } = buildConfirm({ kind: 'confirm' });
    handleConfirm();
    expect(emit.mock.calls).toEqual([['confirm', true]]);
  });

  it('prompt 型：空/纯空格输入不放行，避免把空串提交上去', () => {
    for (const draft of ['', '   ', '\n']) {
      const { handleConfirm, emit } = buildConfirm({ kind: 'prompt', draft });
      handleConfirm();
      expect(emit, `draft=${JSON.stringify(draft)}`).not.toHaveBeenCalled();
    }
  });

  it('prompt 型：有内容时提交的是 trim 后的值', () => {
    const { handleConfirm, emit } = buildConfirm({ kind: 'prompt', draft: '  方块之家  ' });
    handleConfirm();
    expect(emit.mock.calls).toEqual([['confirm', '方块之家']]);
  });

  it('取消 / 第三按钮各自只发自己的事件', () => {
    const cancel = buildConfirm();
    cancel.handleCancel();
    expect(cancel.emit.mock.calls).toEqual([['cancel']]);

    const tertiary = buildConfirm();
    tertiary.handleTertiary();
    expect(tertiary.emit.mock.calls).toEqual([['tertiary']]);
  });
});

describe('对话框焦点圈定与归还（接线守卫）', () => {
  it.each([
    ['AdminConfirmModal.vue', confirmSource, 'v-dialog-focus="handleCancel"'],
    ['CommonAlertModal.vue', alertSource, 'v-dialog-focus="close"'],
  ])('%s 复用共享指令 + 滚锁，且不手写第二份 Esc', (_label, source, binding) => {
    const text = code(source);
    const markup = mark(source);
    expect(text).toContain(flat('createDialogFocusTrapDirective'));
    expect(markup).toContain(flat(binding));
    expect(markup).toContain(flat('useBodyScrollLock(() => props.visible'));
    expect(markup).toContain(flat('aria-modal="true"'));
    expect(markup).toContain(flat(':aria-labelledby="titleId"'));
    // 指令已经负责 Esc 与焦点归还；再挂 @keydown.esc 会出现「一次 Esc 关两层」
    expect(text).not.toContain(flat('@keydown.esc'));
    expect(text).not.toContain(flat('body.style.overflow'));
  });

  it('归还焦点这件事只在共享指令里做一次（不在两个弹层里各抄一份）', () => {
    const trap = mark(trapSource);
    const unmounted = trap.slice(trap.indexOf('unmounted(el)'));
    expect(unmounted).toContain(flat('previouslyFocused'));
    expect(unmounted).toContain(flat('.focus({ preventScroll: true })'));
    for (const source of [confirmSource, alertSource]) {
      expect(code(source)).not.toContain(flat('previouslyFocused'));
    }
  });

  it('AdminConfirm 默认落点是安全的一侧：确认型停在取消，prompt 停在输入框', () => {
    const text = code(confirmSource);
    const markup = mark(confirmSource);
    expect(markup).toContain('ref="cancelButtonRef"');
    expect(text).toContain(
      squeezeSource(
        "if (props.kind === 'prompt') inputRef.value?.focus?.({ preventScroll: true })",
      ),
    );
    expect(text).toContain(
      squeezeSource('else cancelButtonRef.value?.focus?.({ preventScroll: true })'),
    );
    // 指令先进场把焦点移进弹层，再改落到安全默认点 ⇒ 必须晚于下一帧
    expect(text).toContain('requestAnimationFrame');
  });

  it('AdminConfirm 的说明文案也挂上 aria-describedby（标题与正文成对）', () => {
    const markup = mark(confirmSource);
    expect(markup).toContain(flat(':aria-describedby="message ? messageId : undefined"'));
    expect(markup).toContain(flat('<p v-if="message" :id="messageId"'));
  });
});
