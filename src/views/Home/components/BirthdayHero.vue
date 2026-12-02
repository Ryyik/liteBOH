<template>
  <section ref="stageRef" class="birthday-hero" aria-label="今日生日">
    <article class="bh-card">
      <div class="bh-depth">
        <!-- 左侧：文案 -->
        <div class="bh-content">
          <p class="bh-eyebrow">今天 · 生日特辑</p>

          <div v-if="primary" class="bh-hero-group">
            <div class="bh-avatar">
              <img
                v-if="primary.avatarUrl"
                :src="primary.avatarUrl"
                :alt="primary.name"
                class="bh-avatar-img"
                loading="lazy"
                decoding="async"
              />
              <span v-else class="bh-avatar-fallback">{{ initial }}</span>
            </div>

            <h1 class="bh-title">
              祝 <span class="bh-title-name">{{ primary.name }}</span> 生日快乐
            </h1>

            <p class="bh-subtitle">{{ greeting }}</p>

            <div v-if="othersCount > 0" class="bh-others">
              今天还有 <strong>{{ othersCount }}</strong> 位伙伴一起过生日
            </div>

            <div class="bh-actions">
              <router-link to="/birthday" class="bh-button">
                去送上祝福
                <svg
                  class="bh-arrow"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                >
                  <path d="M5 12h14M12 5l7 7-7 7" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </router-link>
            </div>
          </div>
        </div>

        <!-- 右侧：蛋糕图片 + 玻璃纵深参照 -->
        <div class="bh-visual">
          <span class="bh-orb bh-orb-a" aria-hidden="true"></span>
          <span class="bh-orb bh-orb-b" aria-hidden="true"></span>
          <img :src="cakeImg" alt="生日蛋糕" class="bh-cake-img" loading="lazy" decoding="async" />
        </div>
      </div>
    </article>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import cakeImg from '@/assets/images/cake202512.webp?url';
import { useStageMotion } from '@/composables/useStageMotion.js';

const stageRef = ref(null);

/* 桌面指针倾斜 ±2.5°、位移 ±10px；触屏 / reduced-motion 由 composable 自行降级 */
useStageMotion(stageRef, { tilt: 2.5, shift: 10 });

const props = defineProps({
  // 生日人员列表：[{ name, avatarUrl }]
  people: {
    type: Array,
    default: () => [],
  },
  // 自定义问候语
  greeting: {
    type: String,
    default: '',
  },
});

// 预览模式：未传入 people 时使用示例数据，方便单独查看效果
const resolvedPeople = computed(() => {
  if (props.people && props.people.length > 0) return props.people;
  return [{ name: '小天光', avatarUrl: '' }];
});

const primary = computed(() => resolvedPeople.value[0] || null);

const initial = computed(() => {
  const name = primary.value?.name || '';
  return name ? name.charAt(0).toUpperCase() : 'B';
});

const othersCount = computed(() => Math.max(0, resolvedPeople.value.length - 1));

const defaultGreetings = [
  '新的一岁，愿你所盼皆所愿，所行皆坦途。',
  '愿你今天被世界温柔以待，岁岁年年，皆有归处。',
  '愿这盏烛光，照亮你接下来整整一年。',
  '又一岁，愿你的故事里，依然有方块之家。',
];
const greeting = computed(() => {
  if (props.greeting) return props.greeting;
  const name = primary.value?.name || '';
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return defaultGreetings[hash % defaultGreetings.length];
});
</script>

<style scoped>
/* ============================================================
   今日生日英雄区（builtin_key: birthday）
   设计语言对齐 Hero 规范 V1 + Beta6 液态玻璃：
   纯白页面 / 液态玻璃卡 / 无渐变 / 字号与 CTA 取 --hero-* token
   暗色由 --liquid-* / --hero-text* 自动翻转，无需暗色覆盖
   ============================================================ */

.birthday-hero {
  position: relative;
  isolation: isolate;
  width: 100%;
  padding: 0 var(--home-hero-gap, 12px);
  background: transparent;
  perspective: 1200px;
}

.bh-card {
  position: relative;
  width: 100%;
  max-width: var(--apple-container-max, 1200px);
  margin: 0 auto;
  min-height: clamp(420px, 62svh, 640px);
  background: var(--liquid-bg);
  -webkit-backdrop-filter: var(--liquid-filter-lg);
  backdrop-filter: var(--liquid-filter-lg);
  border-radius: var(--liquid-radius-lg);
  box-shadow:
    var(--liquid-highlight),
    0 0 0 1px var(--liquid-border-hairline),
    var(--liquid-shadow);
  transform: rotateX(var(--stage-rx, 0deg)) rotateY(var(--stage-ry, 0deg));
  transition: transform var(--duration-fast) var(--ease-out);
  animation: bhCardFade var(--duration-page) var(--ease-emphasized) both;
}

/* 纵深容器：preserve-3d 只写在这里，卡片的玻璃材质留在父级 */
.bh-depth {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  min-height: inherit;
  transform-style: preserve-3d;
  animation: bhDepthReveal var(--duration-page) var(--ease-emphasized) both;
}

/* ============ 左侧文案 ============ */
.bh-content {
  position: relative;
  z-index: 2;
  padding: clamp(40px, 6vw, 80px) clamp(28px, 5vw, 64px);
  text-align: left;
  transform: translateZ(0);
}

.bh-eyebrow {
  margin: 0 0 20px;
  font-size: var(--hero-eyebrow-size);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: var(--hero-eyebrow-tracking);
  text-transform: uppercase;
  color: var(--hero-accent);
}

.bh-hero-group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.bh-avatar {
  position: relative;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--liquid-bg-strong);
  box-shadow:
    var(--liquid-highlight-subtle),
    0 0 0 1px var(--liquid-border);
  transform: translateZ(10px);
}

.bh-avatar-img,
.bh-avatar-fallback {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bh-avatar-fallback {
  color: var(--hero-text);
  font-size: 28px;
  font-weight: 700;
}

.bh-title {
  margin: 0;
  font-size: var(--hero-headline-m);
  font-weight: 700;
  line-height: 1.08;
  letter-spacing: -0.025em;
  color: var(--hero-text);
}

.bh-title-name {
  color: var(--hero-accent);
}

.bh-subtitle {
  max-width: 46ch;
  margin: 0;
  color: var(--hero-text-secondary);
  font-size: var(--hero-sub-size);
  font-weight: 400;
  line-height: 1.5;
}

.bh-others {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background: var(--liquid-bg-subtle);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  backdrop-filter: var(--liquid-filter-sm);
  box-shadow: inset 0 0 0 1px var(--liquid-border-hairline);
  border-radius: var(--liquid-radius-pill);
  font-size: 14px;
  color: var(--hero-text-secondary);
}

.bh-others strong {
  color: var(--hero-accent);
  font-weight: 600;
}

.bh-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 4px;
}

.bh-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: var(--hero-cta-height);
  padding: 0 30px;
  border-radius: var(--liquid-radius-pill);
  font: inherit;
  font-size: var(--hero-cta-font-size);
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  cursor: pointer;
  background: var(--hero-accent);
  color: #fff;
  transition:
    background-color var(--duration-fast) ease,
    transform var(--duration-fast) ease;
}

.bh-arrow {
  width: 14px;
  height: 14px;
  transition: transform var(--duration-fast) ease;
}

.bh-button:hover .bh-arrow {
  transform: translateX(3px);
}

@media (hover: hover) {
  .bh-button:hover {
    background: var(--hero-accent-hover);
    transform: translateY(-1px);
  }
}

.bh-button:active {
  transform: scale(0.98);
  transition-duration: var(--duration-press);
}

.bh-button:focus-visible {
  outline: 3px solid var(--boh-accent-soft);
  outline-offset: 3px;
}

/* ============ 右侧蛋糕图片 ============ */
.bh-visual {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: clamp(24px, 4vw, 56px);
  transform-style: preserve-3d;
}

/* 玻璃纵深参照（纯装饰，不参与读屏与点击） */
.bh-orb {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  background: var(--liquid-bg-subtle);
  box-shadow:
    inset 0 1px 0 var(--liquid-border-strong),
    0 0 0 1px var(--liquid-border-hairline);
}

.bh-orb-a {
  width: 104px;
  height: 104px;
  top: 10%;
  right: 16%;
  transform: translateZ(-16px);
}

.bh-orb-b {
  width: 64px;
  height: 64px;
  right: 9%;
  bottom: 12%;
  transform: translateZ(12px);
}

.bh-cake-img {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 460px;
  height: auto;
  object-fit: contain;
  border-radius: var(--liquid-radius-md);
  box-shadow: var(--liquid-shadow-sm);
  transform: translate3d(calc(var(--stage-tx, 0px) * 0.6), calc(var(--stage-ty, 0px) * 0.6), 24px);
  transition: transform var(--duration-fast) var(--ease-out);
  animation: bhVisualFade var(--duration-page) var(--ease-emphasized) 0.08s both;
}

/* ============ 入场（动效常量取 tokens.css） ============
   ⚠️ 倾斜写在 .bh-card 的 transform 上，入场动画不能再动 transform：
   animation-fill-mode: both 会把最终帧的 transform 永久钉住，
   指针倾斜会被静默吃掉。位移改由 .bh-depth 承担。 */
@keyframes bhCardFade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes bhDepthReveal {
  from {
    transform: translateY(24px);
  }
  to {
    transform: translateY(0);
  }
}

@keyframes bhVisualFade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

/* ============ 响应式 ============ */
@media (max-width: 900px) {
  .bh-card {
    min-height: auto;
  }
  .bh-depth {
    grid-template-columns: minmax(0, 1fr);
  }
  .bh-orb {
    display: none;
  }
  .bh-content {
    text-align: center;
    padding: 48px 32px 0;
  }
  .bh-hero-group {
    align-items: center;
  }
  .bh-subtitle {
    margin-left: auto;
    margin-right: auto;
  }
  .bh-actions {
    justify-content: center;
  }
  .bh-visual {
    padding: 32px;
  }
  .bh-cake-img {
    max-width: 380px;
  }
}

@media (max-width: 768px) {
  .birthday-hero {
    padding: 0 16px;
  }
  .bh-content {
    padding: 40px 24px 0;
  }
  .bh-subtitle {
    font-size: 17px;
  }
  .bh-visual {
    padding: 28px 24px 36px;
  }
  .bh-cake-img {
    max-width: 320px;
  }
}

@media (max-width: 480px) {
  .birthday-hero {
    padding: 0 12px;
  }
  .bh-content {
    padding: 36px 20px 0;
  }
  .bh-avatar {
    width: 64px;
    height: 64px;
  }
  .bh-visual {
    padding: 24px 20px 32px;
  }
  .bh-cake-img {
    max-width: 280px;
  }
}

@media (orientation: landscape) and (max-height: 560px) {
  .bh-card {
    min-height: auto;
  }
  .bh-depth {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .bh-content {
    padding: 40px 32px;
  }
  .bh-visual {
    padding: 32px;
  }
  .bh-cake-img {
    max-width: 320px;
  }
}

@media (orientation: landscape) and (min-width: 768px) {
  .birthday-hero {
    padding: 0;
  }
  .bh-card {
    border-radius: 0;
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bh-card,
  .bh-depth,
  .bh-cake-img {
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
  }
  .bh-button,
  .bh-arrow {
    transition: none;
  }
}
</style>
