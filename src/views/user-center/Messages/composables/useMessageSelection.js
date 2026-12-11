/**
 * useMessageSelection — 消息中心「选择态」单源（2026-12-11 Phase B 抽取）
 *
 * 只搬选择语义与它自己的副作用：
 *   · 模式开关 / 选中集合 / shift-click 锚点 / 退出时恢复详情；
 *   · 批量动作后的 clearSelectionKeepMode（只清选择、不退出模式）；
 *   · 选择模式期间给 <body> 挂 `boh-messages-selecting`（bottom-nav.css 消费）。
 *
 * 刻意留在组件里的：
 *   · 长按 / 右键 / 左滑手势（依赖 DOM 计时与 swipe 实例）；
 *   · 详情面板、列表取数、批量动作本身。
 *
 * 选择模式与详情面板互斥（plans/028，2026-10-18）：≥1024 下 onMounted 会自动
 * 打开首条详情 ⇒ `.detail-open` 常真；旧实现里底部动作条同时被
 * `v-if="isSelectMode && !selectedMessage"` 与
 * `@media (min-width:1024){ .detail-open .x-select-action-bar{display:none} }`
 * 两道条件按死，而页头那套动作又永久 display:none ⇒ 选择模式下 0 个可点动作、
 * 也退不出去。现在：进模式即收详情，退出再恢复（移动端详情是全屏抽屉，不恢复）。
 */
import { computed, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue';

export function useMessageSelection({ filteredMessages, selectedMessage, showOverlay, isMobile }) {
  const isSelectMode = ref(false);
  const selectedMessageIds = ref(new Set());
  // shift-click 范围多选的锚点
  const lastSelectedMessageId = ref(null);
  const selectModeRestoreId = ref(null);

  const enterSelectMode = (msgId = null) => {
    if (isSelectMode.value) return;
    selectModeRestoreId.value = selectedMessage.value?.id || null;
    isSelectMode.value = true;
    if (selectedMessage.value) {
      selectedMessage.value = null;
      showOverlay.value = false;
    }
    if (msgId) {
      selectedMessageIds.value = new Set([msgId]);
      lastSelectedMessageId.value = msgId;
    }
  };

  const exitSelectMode = () => {
    if (!isSelectMode.value) return;
    isSelectMode.value = false;
    selectedMessageIds.value = new Set();
    lastSelectedMessageId.value = null;
    const restoreId = selectModeRestoreId.value;
    selectModeRestoreId.value = null;
    if (!isMobile.value && restoreId) {
      const row = filteredMessages.value.find((m) => m.id === restoreId);
      if (row) selectedMessage.value = row;
    }
  };

  /** 批量动作后的收口（2026-11-21 改版）：只清选择、**保持选择模式**——
   *  连续批量处理不再每轮重进；退出统一走页头「取消」/ Esc。
   *  旧 resetSelectMode（动作即退模式）已删。 */
  const clearSelectionKeepMode = () => {
    selectedMessageIds.value = new Set();
    lastSelectedMessageId.value = null;
  };

  const toggleMessageSelection = (msgId, event) => {
    // 桌面 shift-click 范围多选（2026-11-21）：以最近一次点选为锚点，区间并入选择
    if (event?.shiftKey && lastSelectedMessageId.value) {
      const list = filteredMessages.value;
      const from = list.findIndex((m) => m.id === lastSelectedMessageId.value);
      const to = list.findIndex((m) => m.id === msgId);
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from];
        const next = new Set(selectedMessageIds.value);
        for (let i = lo; i <= hi; i++) next.add(list[i].id);
        selectedMessageIds.value = next;
        return;
      }
    }
    const next = new Set(selectedMessageIds.value);
    if (next.has(msgId)) {
      next.delete(msgId);
    } else {
      next.add(msgId);
    }
    selectedMessageIds.value = next;
    lastSelectedMessageId.value = msgId;
  };

  const isAllFilteredSelected = computed(() => {
    const current = filteredMessages.value;
    return current.length > 0 && current.every((m) => selectedMessageIds.value.has(m.id));
  });

  const selectAllFiltered = () => {
    const current = filteredMessages.value;
    if (isAllFilteredSelected.value) {
      selectedMessageIds.value = new Set();
    } else {
      selectedMessageIds.value = new Set(current.map((m) => m.id));
    }
  };

  // 选择模式期间给 <body> 挂标记：手机横屏要把底栏让位给贴底动作条（bottom-nav.css 消费）。
  // KeepAlive 下切走 tab 不走 onUnmounted ⇒ activated / deactivated 也要同步，否则底栏会永久消失。
  const syncSelectModeBodyClass = (on) => {
    document.body.classList.toggle('boh-messages-selecting', Boolean(on));
  };
  watch(isSelectMode, (on) => syncSelectModeBodyClass(on));
  onActivated(() => syncSelectModeBodyClass(isSelectMode.value));
  onDeactivated(() => syncSelectModeBodyClass(false));
  onUnmounted(() => syncSelectModeBodyClass(false));

  return {
    isSelectMode,
    selectedMessageIds,
    enterSelectMode,
    exitSelectMode,
    clearSelectionKeepMode,
    toggleMessageSelection,
    isAllFilteredSelected,
    selectAllFiltered,
  };
}
