/**
 * 头像选图的「读文件」一步：把 FileReader 的三个出口收敛成一个可判定的结果。
 *
 * 为什么单独抽出来：这段逻辑决定「失败/中止后要不要把编辑弹窗放回去」，
 * 而 FileReader 的回调没法在单测里真实触发。抽成纯函数 + 可注入 reader 之后，
 * 结果（dataUrl / reason）是**真实交付值**，可以直接断言；组件只负责按结果收尾。
 *
 * 契约：永不 reject —— 调用方必须能走到「恢复编辑层 + 提示」的收尾分支。
 *   成功 → `{ ok: true, dataUrl }`
 *   失败 → `{ ok: false, reason: 'error' }`（含 readAsDataURL 同步抛错）
 *   中止 → `{ ok: false, reason: 'abort' }`（用户/浏览器取消，提示口径与失败不同）
 * 先到的事件胜出；之后迟发的 onload/onerror 不再二次交付。
 */

/**
 * @param {Blob|File} file 用户选中的图片文件
 * @param {{ createReader?: () => FileReaderLike }} [options] 测试注入点（默认真 FileReader）
 * @returns {Promise<{ ok: true, dataUrl: string } | { ok: false, reason: 'error'|'abort' }>}
 */
export const readAvatarImage = (file, { createReader } = {}) =>
  new Promise((resolve) => {
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let reader;
    try {
      reader = createReader ? createReader() : new FileReader();
      reader.onload = (event) => settle({ ok: true, dataUrl: String(event?.target?.result || '') });
      reader.onerror = () => settle({ ok: false, reason: 'error' });
      reader.onabort = () => settle({ ok: false, reason: 'abort' });
      reader.readAsDataURL(file);
    } catch {
      settle({ ok: false, reason: 'error' });
    }
  });
