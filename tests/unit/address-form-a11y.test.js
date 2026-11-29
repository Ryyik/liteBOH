import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computed, reactive, ref } from 'vue';
import { DIALOG_BUSY_MESSAGE, isDialogBusy } from '../../src/composables/useConfirmDialog.js';
import {
  extractArrowFn,
  extractComputed,
  flattenSource,
  stripComments,
} from '../helpers/source.js';

/**
 * 地址表单（Task 20）：脏数据保护 + 字段错误可访问。
 *
 * 三个真实行为（本仓没有 jsdom / @vue/test-utils，组件挂不起来，所以把
 * `<script setup>` 里的纯逻辑抽出来跑，依赖全部注入）：
 *   ① `validateAddressForm` —— 错误文案落到哪些字段、首错聚焦谁、合法时不清空别的字段；
 *   ② `snapshotAddressForm` + `isFormDirty` —— 什么算「改过」，AI 粘贴文本算不算；
 *   ③ `closeAddressForm` —— 脏表单必须经确认，取消要保住编辑态。
 * 模板/接线（字段绑定、保存路径）走源码守卫，期望串与源码过同一个归一函数。
 */

const read = (path) => readFileSync(resolve(import.meta.dirname, '../../', path), 'utf8');
const source = read('src/components/AddressManager.vue');
const composer = read('src/views/Forum/components/PostComposer.vue');
const pipeline = read('src/views/Forum/composables/useForumDraftImagePipelines.js');
// 模板属性断行落在 `="` 之后时 squeeze 抹不平 ⇒ 标记类断言一律走 flattenSource（两边都过）
const mark = (text = source) => flattenSource(stripComments(text));
/** 期望串也必须过同一个归一函数（只归源码不归期望 = 没归）。 */
const flat = (snippet) => flattenSource(snippet);

const focusableRef = () => ({ value: { controlRef: { focus: vi.fn() } } });

const buildValidator = (values = {}) => {
  const form = reactive({ recipient: '', phone: '', region: '', detail: '', ...values });
  const fieldErrors = reactive({ recipient: '', phone: '', detail: '' });
  const recipientFieldRef = focusableRef();
  const phoneFieldRef = focusableRef();
  const detailFieldRef = focusableRef();
  const nextTick = (fn) => {
    fn();
    return Promise.resolve();
  };
  const validate = new Function(
    'form',
    'fieldErrors',
    'nextTick',
    'recipientFieldRef',
    'phoneFieldRef',
    'detailFieldRef',
    `${extractArrowFn(source, 'validateAddressForm')}\nreturn validateAddressForm;`,
  )(form, fieldErrors, nextTick, recipientFieldRef, phoneFieldRef, detailFieldRef);
  return { form, fieldErrors, validate, recipientFieldRef, phoneFieldRef, detailFieldRef };
};

const buildDirty = ({ editing = true, mutateForm = () => {}, mutatePaste = () => {} } = {}) => {
  const form = reactive({
    recipient: '张三',
    phone: '13800000000',
    region: '安徽省 合肥市',
    detail: '某路 1 号',
    tag: '',
    is_default: false,
  });
  const pastedText = ref('');
  const isEditing = ref(editing);
  const snapshotAddressForm = new Function(
    'form',
    'pastedText',
    `${extractArrowFn(source, 'snapshotAddressForm')}\nreturn snapshotAddressForm;`,
  )(form, pastedText);
  // 打开表单时拍快照（与 openCreateAddress / openEditAddress 同一句式）
  const formSnapshot = ref(snapshotAddressForm());
  const isFormDirty = new Function(
    'computed',
    'isEditing',
    'snapshotAddressForm',
    'formSnapshot',
    `${extractComputed(source, 'isFormDirty')}\nreturn isFormDirty;`,
  )(computed, isEditing, snapshotAddressForm, formSnapshot);
  mutateForm(form);
  mutatePaste(pastedText);
  return { isFormDirty, form, pastedText, snapshotAddressForm };
};

const buildClose = ({ dirty, confirmed = true, confirmImpl } = {}) => {
  const form = reactive({
    recipient: '张三',
    phone: '13800000000',
    region: '',
    detail: '',
    tag: '',
    is_default: false,
  });
  const pastedText = ref('粘贴的原文');
  const formSnapshot = ref('');
  const isEditing = ref(true);
  const editingId = ref('addr-1');
  const showAiPaste = ref(true);
  const fieldErrors = reactive({ recipient: '请填写收件人', phone: '请填写联系电话', detail: '' });
  const resetForm = vi.fn();
  const snapshotAddressForm = vi.fn(() => '{}');
  const confirm = vi.fn(confirmImpl ?? (async () => confirmed));
  const closeAddressForm = new Function(
    'form',
    'formSnapshot',
    'isFormDirty',
    'dialog',
    'isDialogBusy',
    'isEditing',
    'editingId',
    'pastedText',
    'showAiPaste',
    'fieldErrors',
    'resetForm',
    'snapshotAddressForm',
    `${extractArrowFn(source, 'closeAddressForm')}\nreturn closeAddressForm;`,
  )(
    form,
    formSnapshot,
    { value: dirty },
    { confirm },
    isDialogBusy,
    isEditing,
    editingId,
    pastedText,
    showAiPaste,
    fieldErrors,
    resetForm,
    snapshotAddressForm,
  );
  return {
    closeAddressForm,
    form,
    confirm,
    isEditing,
    editingId,
    pastedText,
    showAiPaste,
    fieldErrors,
    resetForm,
  };
};

describe('地址表单 · 字段校验（行为）', () => {
  it('三项全空：拒存、三条错误各自落到对应字段、焦点落在第一个错误上', () => {
    const { fieldErrors, validate, recipientFieldRef, phoneFieldRef, detailFieldRef } =
      buildValidator();
    expect(validate()).toBe(false);
    expect(fieldErrors).toEqual({
      recipient: '请填写收件人',
      phone: '请填写联系电话',
      detail: '请填写收货地址',
    });
    expect(recipientFieldRef.value.controlRef.focus).toHaveBeenCalledTimes(1);
    expect(phoneFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
    expect(detailFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
  });

  it('只有电话不合法时焦点落到电话，且收件人的错误保持为空', () => {
    const { fieldErrors, validate, recipientFieldRef, phoneFieldRef } = buildValidator({
      recipient: '张三',
      phone: '123',
      detail: '某路 1 号',
    });
    expect(validate()).toBe(false);
    expect(fieldErrors.recipient).toBe('');
    expect(fieldErrors.phone).toBe('电话长度需在 5-20 位之间');
    expect(fieldErrors.detail).toBe('');
    expect(phoneFieldRef.value.controlRef.focus).toHaveBeenCalledTimes(1);
    expect(recipientFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
  });

  it('只填了省市区也算地址合法（与旧口径一致），并把上一轮的错误清空', () => {
    const { fieldErrors, validate, recipientFieldRef, phoneFieldRef, detailFieldRef } =
      buildValidator({ recipient: '张三', phone: '13800000000', region: '安徽省 合肥市' });
    fieldErrors.recipient = '上一轮';
    fieldErrors.detail = '上一轮';
    expect(validate()).toBe(true);
    expect(fieldErrors).toEqual({ recipient: '', phone: '', detail: '' });
    expect(recipientFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
    expect(phoneFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
    expect(detailFieldRef.value.controlRef.focus).not.toHaveBeenCalled();
  });
});

describe('地址表单 · 脏数据判定（行为）', () => {
  it('没打开表单时永远不脏（避免空快照把关闭动作卡住）', () => {
    const { isFormDirty } = buildDirty({
      editing: false,
      mutateForm: (f) => (f.recipient = '李四'),
    });
    expect(isFormDirty.value).toBe(false);
  });

  it('刚打开时是干净的；改任一字段即脏，改回去又不脏', () => {
    const { isFormDirty, form } = buildDirty();
    expect(isFormDirty.value).toBe(false);
    form.recipient = '李四';
    expect(isFormDirty.value).toBe(true);
    form.recipient = '张三';
    expect(isFormDirty.value).toBe(false);
  });

  it('AI 粘贴的原文也算编辑内容：只粘贴不改字段同样是脏的', () => {
    const { isFormDirty } = buildDirty({ mutatePaste: (t) => (t.value = '张三 138…') });
    expect(isFormDirty.value).toBe(true);
  });
});

describe('地址表单 · 关闭前的确认（行为）', () => {
  it('脏表单关闭必须先问，取消则原样保住编辑态与已填内容', async () => {
    const ctx = buildClose({ dirty: true, confirmed: false });
    await ctx.closeAddressForm({});
    expect(ctx.confirm).toHaveBeenCalledTimes(1);
    expect(ctx.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'danger',
        message: expect.stringContaining('未保存'),
        cancelText: '继续编辑',
      }),
    );
    expect(ctx.isEditing.value).toBe(true);
    expect(ctx.editingId.value).toBe('addr-1');
    expect(ctx.form.recipient).toBe('张三');
    expect(ctx.resetForm).not.toHaveBeenCalled();
  });

  it('确认放弃才真正关：清空编辑态、粘贴、字段错误，并重新拍快照', async () => {
    const ctx = buildClose({ dirty: true, confirmed: true });
    await ctx.closeAddressForm({});
    expect(ctx.confirm).toHaveBeenCalledTimes(1);
    expect(ctx.isEditing.value).toBe(false);
    expect(ctx.editingId.value).toBeNull();
    expect(ctx.pastedText.value).toBe('');
    expect(ctx.showAiPaste.value).toBe(false);
    expect(ctx.fieldErrors).toEqual({ recipient: '', phone: '', detail: '' });
    expect(ctx.resetForm).toHaveBeenCalledTimes(1);
  });

  it('干净表单直接关，不打扰用户', async () => {
    const ctx = buildClose({ dirty: false });
    await ctx.closeAddressForm({});
    expect(ctx.confirm).not.toHaveBeenCalled();
    expect(ctx.isEditing.value).toBe(false);
  });

  it('保存成功后的强制关不再二次确认（否则每次都弹「放弃未保存」）', async () => {
    const ctx = buildClose({ dirty: true });
    await ctx.closeAddressForm({ force: true });
    expect(ctx.confirm).not.toHaveBeenCalled();
    expect(ctx.isEditing.value).toBe(false);
  });

  it('弹窗被占用（DIALOG_BUSY_MESSAGE）时归化成取消：不抛未处理 rejection，编辑态原样保住', async () => {
    const ctx = buildClose({
      dirty: true,
      confirmImpl: async () => {
        throw new Error(DIALOG_BUSY_MESSAGE);
      },
    });
    await expect(ctx.closeAddressForm({})).resolves.toBeUndefined();
    expect(ctx.isEditing.value).toBe(true);
    expect(ctx.editingId.value).toBe('addr-1');
    expect(ctx.resetForm).not.toHaveBeenCalled();
  });

  it('非互斥的异常照常上抛（不被静默吞成「点了没反应」）', async () => {
    const ctx = buildClose({
      dirty: true,
      confirmImpl: async () => {
        throw new Error('boom');
      },
    });
    await expect(ctx.closeAddressForm({})).rejects.toThrow('boom');
  });
});

describe('地址表单 · 绑定与保存路径（源码守卫）', () => {
  it('错误文案走 BohField 的 error 槽（input 上自带 aria-invalid），并被 aria-describedby 引用', () => {
    const text = mark();
    for (const field of ['recipient', 'phone', 'detail']) {
      expect(text).toContain(flat(`:error="fieldErrors.${field}"`));
      expect(text).toContain(flat(`:aria-describedby="fieldErrors.${field} ?`));
      expect(text).toContain(flat('`${formId}-' + field + '-error`'));
    }
    expect(text).toContain(flat('class="am-sr-only"'));
  });

  it('三个字段都挂了 ref，首错聚焦才有落点', () => {
    const text = mark();
    for (const field of ['recipient', 'phone', 'detail']) {
      expect(text).toContain(flat(`ref="${field}FieldRef"`));
    }
  });

  it('打开表单时拍快照（否则一打开就是脏的，关闭永远弹确认）', () => {
    for (const opener of ['openCreateAddress', 'openEditAddress']) {
      expect(extractArrowFn(source, opener)).toContain(
        'formSnapshot.value = snapshotAddressForm()',
      );
    }
  });

  it('保存路径先过校验，成功后强制关（不再触发二次确认）', () => {
    const save = extractArrowFn(source, 'saveAddress');
    expect(save).toContain('if (!validateAddressForm()) return');
    expect(save).toContain('closeAddressForm({ force: true })');
    expect(save).not.toContain("showNotice('请填写收件人')");
  });

  it('两个关闭入口都以「无参调用」出现，别把 MouseEvent 当 options 传进去', () => {
    const text = mark();
    expect(text.match(/@click="closeAddressForm\(\)"/g)).toHaveLength(2);
    expect(text).not.toMatch(/@click="closeAddressForm"/);
  });
});

describe('发帖器 · 失败图片给出具体原因（接线守卫）', () => {
  it('只列「失败且带原因」的图片，并保留原下标（编号仍是「第 N 张」）', () => {
    const images = [
      { uploadId: 'a', uploadStatus: 'success', uploadError: '', url: 'u1' },
      { uploadId: 'b', uploadStatus: 'failed', uploadError: '网络错误', url: 'u2' },
      { uploadId: 'c', uploadStatus: 'success', uploadError: '', url: 'u3' },
      { uploadId: 'd', uploadStatus: 'failed', uploadError: '超时', url: 'u4' },
    ];
    const failedImageEntries = new Function(
      'computed',
      'props',
      `${extractComputed(composer, 'failedImageEntries')}\nreturn failedImageEntries;`,
    )(computed, { postImages: images });
    expect(failedImageEntries.value).toEqual([
      { image: images[1], index: 1 },
      { image: images[3], index: 3 },
    ]);
  });

  it('失败提示区遍历过滤后的失败列表，而不是全部 postImages（否则成功图也输出空行）', () => {
    const text = mark(composer);
    const errBlock = text.slice(
      text.indexOf('post-image-upload-errors'),
      text.indexOf('post-image-upload-status-row'),
    );
    // 反证对象：v-for 直接遍历 postImages ⇒ 每张成功图也渲染一行（uploadError 为空 = 空行）
    expect(errBlock).not.toContain(flat('v-for="(image, index) in postImages"'));
    expect(errBlock).toContain(flat('v-for="{ image, index } in failedImageEntries"'));
    expect(errBlock).toContain(flat('{{ image.uploadError }}'));
    expect(errBlock).toContain(flat('role="alert"'));
  });

  it('渲染侧依赖的字段确实由管线写入（否则提示区永远不出现）', () => {
    const text = mark(pipeline);
    expect(text).toContain(flat("uploadStatus: 'failed'"));
    expect(text).toContain(flat('uploadError: error?.message'));
  });
});
