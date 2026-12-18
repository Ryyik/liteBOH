<template>
  <div class="segment-tabs-row" :class="{ 'is-lens': lens }">
    <!-- 左侧动作位（签到）：与 tab 组同一条基线 -->
    <div v-if="$slots['actions-start']" class="segment-tabs-action is-start">
      <slot name="actions-start" />
    </div>

    <div
      ref="tabsRef"
      class="segment-tabs"
      :class="{ 'is-lens': lens }"
      role="tablist"
      :aria-label="ariaLabel"
    >
      <!-- 官方透镜（lens 变体，2026-12-12）：吸附在选中项上的一枚可滑动玻璃胶囊。
           契约：选中项内 `data-glass-highlight` 的背景色 = 透镜色、圆角 = 透镜圆角；
           无 WebGL2 / ?glass=0 时高亮原地跳（兜底选中态）。 -->
      <GlassLensSurface v-if="lens" :value="modelValue" />
      <button
        v-for="s in sections"
        :key="s.id"
        :ref="setItemRef"
        type="button"
        role="tab"
        class="segment-tab"
        :class="{ active: modelValue === s.id, 'is-lens': lens }"
        :aria-selected="modelValue === s.id"
        @click="$emit('update:modelValue', s.id)"
      >
        <span
          v-if="lens && modelValue === s.id"
          class="segment-tab-highlight"
          data-glass-highlight
          aria-hidden="true"
        ></span>
        <span class="segment-tab-label">{{ s.label }}</span>
      </button>
      <!-- 下划线只服务文字档；透镜档的选中态是胶囊，不再留第二条指示器 -->
      <span
        v-if="!lens"
        class="segment-tab-indicator"
        :class="{ 'is-animatable': animatable }"
        :style="indicatorStyle"
        aria-hidden="true"
      ></span>
    </div>

    <!-- 右侧动作位（搜索）：与 tab 组同一条基线 -->
    <div v-if="$slots['actions-end']" class="segment-tabs-action is-end">
      <slot name="actions-end" />
    </div>
  </div>
</template>

<script setup>
// 抖音式纯文字页签（2026-09-09）：无背景无按钮框，当前项加粗放大 + 弹性滑动下划线。
// 随内容滚走（不吸附）；顶栏避让由 --segment-tabs-inset 提供（默认 = 导航 inset + 4px，与导航胶囊留出呼吸）。
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

/* 透镜壳按需加载：首页 / 云盘 / 资讯都复用本组件，只有 lens 宿主要付这份体积。
   加载失败 = 透镜退场，选中底仍由 [data-glass-highlight] 原地承担（官方兜底行为）。 */
const GlassLensSurface = defineAsyncComponent({
  loader: () => import('@/components/liquid-glass/GlassLensSurface.vue'),
  onError(error, retry, fail, attempts) {
    if (attempts <= 1) retry();
    else fail();
  },
});

const props = defineProps({
  sections: {
    type: Array,
    required: true,
  },
  modelValue: {
    type: String,
    default: '',
  },
  ariaLabel: {
    type: String,
    default: '分区切换',
  },
  /** 官方透镜变体：选中态由玻璃胶囊承担，文字下划线退场（默认关，各宿主显式开启）。 */
  lens: {
    type: Boolean,
    default: false,
  },
});

defineEmits(['update:modelValue']);

const tabsRef = ref(null);
const itemRefs = ref([]);
const indicator = ref({ x: 0, w: 0, ready: false });
/* ⚠️ 首次落位**不能**播过渡（2026-10-31 修「返回时指示器从官方滑到最新」）。
 *
 * 病灶：指示器初值是 `{ x: 0, w: 0 }`，而 `.segment-tab-indicator` 上写着
 * `transition: transform 300ms …`。于是首帧渲染在 x=0（= 第一席「官方」），
 * `measure()` 拿到「最新」的 offsetLeft 后改写 → 浏览器照规矩补间 300ms。
 * 用户看到的是「一条下划线从官方划到最新」，而且只在**重挂载**时出现
 * （从详情页返回、切页签回来），读起来就像「页面被重新加载了一遍」。
 *
 * 做法：只在**用户真的切换**（下面的 watch(modelValue)）时才放开过渡；
 * 其余的测量（首帧 / ResizeObserver / 字体就绪）一律瞬移落位。
 * 反过来「等 ready 后再 rAF 放开」不行 —— 字体就绪那次仍然会滑一下。 */
const animatable = ref(false);

const setItemRef = (el) => {
  if (el) itemRefs.value.push(el);
};

const measure = async () => {
  await nextTick();
  const idx = props.sections.findIndex((s) => s.id === props.modelValue);
  const el = itemRefs.value[idx];
  if (!el || !tabsRef.value) return;
  indicator.value = { x: el.offsetLeft, w: el.offsetWidth, ready: true };
};

const indicatorStyle = computed(() => ({
  width: `${indicator.value.w || 0}px`,
  transform: `translateX(${indicator.value.x || 0}px)`,
  opacity: indicator.value.ready ? 1 : 0,
}));

watch(
  () => props.modelValue,
  () => {
    // 只有这一条路径代表「用户切了分区」，滑动反馈是想要的
    animatable.value = true;
    void measure();
  },
);
watch(
  () => props.sections,
  () => {
    void measure();
  },
  { deep: true },
);

let resizeObserver = null;
onMounted(() => {
  void measure();
  if (typeof ResizeObserver === 'function' && tabsRef.value) {
    resizeObserver = new ResizeObserver(() => {
      void measure();
    });
    resizeObserver.observe(tabsRef.value);
  }
  // 字体加载完成后校准一次（文字宽度变化）
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready
      .then(() => {
        void measure();
      })
      .catch(() => {});
  }
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  itemRefs.value = [];
});
</script>

<style scoped>
/* 外行：左侧动作（签到） + 居中 tab 组 + 右侧动作（搜索）。
   避让与左右呼吸由这一层承担 —— 原先写在 .segment-tabs 的 padding 上。 */
.segment-tabs-row {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: var(
      --segment-tabs-inset,
      calc(var(--userspace-nav-h, 84px) + env(safe-area-inset-top, 0px) + 4px)
    )
    20px 2px;
}

/* 动作位：**绝对定位**贴在行两端。
   ⚠️ 不能用 flex + margin:auto —— 签到（约 70px）与搜索（34px）宽度不等，
   会把中间 tab 组推偏约 (70-34)/2 ≈ 18px。实测 2026-11-26：
   横屏 tabs.cx=783 期望 764、竖屏 214 期望 195，三条探针同时红。
   绝对定位后 tab 组由外层 justify-content:center 严格居中，与两侧按钮宽度无关。

   垂直对齐：tab 有 9px 下内距，动作位补同样下内距让图标与文字同一基线。 */
.segment-tabs-action {
  position: absolute;
  bottom: 2px;
  display: flex;
  align-items: center;
  padding-bottom: 9px;
}

.segment-tabs-action.is-start {
  left: 20px;
}

.segment-tabs-action.is-end {
  right: 20px;
}

.segment-tabs {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: flex-end;
  gap: clamp(20px, 5vw, 34px);
  /* 不再 flex:1 —— 宽度由内容决定，居中交给行的 justify-content */
  min-width: 0;
}

.segment-tab {
  position: relative;
  border: 0;
  background: transparent;
  padding: 2px 2px 9px;
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--liquid-text-secondary, #6e6e73);
  cursor: pointer;
  transition:
    color 180ms var(--ease-out, ease-out),
    transform 240ms cubic-bezier(0.34, 1.3, 0.64, 1),
    font-size 240ms cubic-bezier(0.34, 1.3, 0.64, 1);
}

.segment-tab:hover {
  color: var(--liquid-text-primary, #1d1d1f);
}

.segment-tab:active {
  transform: scale(0.96);
}

/* 键盘焦点（2026-10-20 补）：本组件此前**一条 focus 样式都没有**，
   键盘用户 Tab 到段控时完全看不出焦点在哪。outline 用页面主色、外扩 3px，
   且只在 :focus-visible 出现（鼠标点击不闪框）。 */
.segment-tab:focus-visible {
  outline: 2px solid var(--liquid-accent, var(--boh-accent));
  outline-offset: 3px;
  border-radius: 6px;
}

.segment-tab.active {
  color: var(--liquid-text-primary, #1d1d1f);
  font-weight: 600;
  font-size: 15.5px;
}

.segment-tab-indicator {
  position: absolute;
  bottom: 3px;
  left: 0;
  height: 3px;
  border-radius: 2px;
  background: var(--liquid-text-primary, #1d1d1f);
  /* 默认**无过渡**：首帧/重挂载/字体就绪这些非用户触发的测量必须瞬移落位，
     否则会看到下划线从第一席「官方」滑到当前席（见 script 里 animatable 的注释）。 */
  transition: none;
}

.segment-tab-indicator.is-animatable {
  transition:
    transform 300ms cubic-bezier(0.3, 1.15, 0.35, 1),
    width 300ms cubic-bezier(0.3, 1.15, 0.35, 1);
}

/* 透镜变体（2026-12-12，论坛分区页签启用）：选中态 = 官方玻璃胶囊，下划线退场。
   ⚠️ 规则必须排在 `.segment-tab.active` 之后 —— 两者特异性同为 (0,2,0)。
   透镜按高亮元素的几何落位，所以选中项**不再弹字号/位移**（动几何会让落点漂移）。 */
.segment-tabs.is-lens {
  gap: 2px;
  align-items: center;
}

/* 高度写死 36px：透镜按高亮元素几何落位，且签到/搜索要跟它同高同基线
   （见下面的 .segment-tabs-row.is-lens .segment-tabs-action）。 */
.segment-tab.is-lens {
  display: inline-flex;
  align-items: center;
  height: 36px;
  isolation: isolate;
  padding: 0 13px;
  border-radius: 999px;
  transition:
    color 180ms var(--ease-out, ease-out),
    background-color 160ms ease;
}

.segment-tab.is-lens:active {
  transform: none;
}

.segment-tab.is-lens.active {
  font-size: 14.5px;
}

/* 透镜档的动作位（签到 / 搜索）：与 36px 胶囊同底边、垂直居中 —— 文字档那套
   `bottom:2px + padding-bottom:9px` 是给下划线留的基线，套在胶囊上会高 4px。 */
.segment-tabs-row.is-lens .segment-tabs-action {
  bottom: 2px;
  height: 36px;
  padding-bottom: 0;
  align-items: center;
}

/* 选中底 = 官方透镜的「高亮元素」：背景色就是透镜色、圆角就是透镜圆角。
   ⚠️ 必须不透明 —— 官方 engine 只取 background-color 的 RGB、丢掉 alpha
   （glass-lens.tsx `color = [c[0], c[1], c[2]]`），写 rgba/半透明 token 会被画成实心深色，
   切换时「先黑一下」再恢复（2026-12-12 我的页签实测事故）。 */
.segment-tab-highlight {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--liquid-text-primary) 6%, #fff);
  pointer-events: none;
}

.segment-tab-label {
  position: relative;
  z-index: 1;
}

/* 暗色：文字色与暗表面的不透明合成值（透镜落定色 == DOM 选中底，切换无跳变）。
   ⚠️ 别用 rgba 或解析不到的懒加载变量；也别写成全局伪类包裹 —— 那种写法在本仓
   的 scoped 编译里会被整条丢掉（2026-12-12 实测：暗色选中底仍是亮色）。 */
html[data-theme='dark'] .segment-tab-highlight {
  background: color-mix(in srgb, var(--liquid-text-primary) 16%, var(--liquid-bg-strong));
}

@media (max-width: 480px) {
  .segment-tabs {
    gap: 16px;
  }

  /* 透镜档：5 枚胶囊在 375 宽下会把行撑出视口 —— 收窄横内距、贴紧排列。 */
  .segment-tabs.is-lens {
    gap: 0;
  }

  .segment-tab.is-lens {
    padding: 0 9px;
  }

  .segment-tabs-row {
    padding-left: 14px;
    padding-right: 14px;
  }

  .segment-tabs-action.is-start {
    left: 14px;
  }

  .segment-tabs-action.is-end {
    right: 14px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .segment-tab,
  .segment-tab-indicator {
    transition-duration: 1ms;
    animation-duration: 1ms;
  }
}
</style>
