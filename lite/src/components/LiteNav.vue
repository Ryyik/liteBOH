<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { liteImage } from '@lite/utils/image';
import { APUS_BRAND } from '@lite/config/brand';

const COMMUNITY_URL = 'https://www.blockofhome.cn';
const WORKS_URL = 'https://boh-06yvxb04vzi.qoder.zone';

const auth = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(auth);
const route = useRoute();
const router = useRouter();

const menuOpen = ref(false);
const accountOpen = ref(false);
const accountRef = ref(null);
const navRef = ref(null);
const menuButtonRef = ref(null);
const mobileMenuRef = ref(null);

const avatar = computed(() =>
  liteImage(userInfo.value.avatarUrl, 'f_auto,q_auto:good,c_fill,w_72,h_72'),
);
const initial = computed(() => (userInfo.value.username || 'B').slice(0, 1).toUpperCase());
const isLottery = computed(() => route.path === '/lotteries' || route.path === '/lottery');

function closeAll() {
  menuOpen.value = false;
  accountOpen.value = false;
}

function goOfficial() {
  closeAll();
  if (route.path !== '/') router.push('/');
}

function goLottery() {
  closeAll();
  if (!isLottery.value) router.push('/lotteries');
}

function openLogin() {
  closeAll();
  auth.showLoginModal = true;
}

async function logout() {
  closeAll();
  await auth.logout({ relatedStores: 'lite' });
  if (route.path !== '/') router.push('/');
}

function handleDocClick(event) {
  if (navRef.value && !navRef.value.contains(event.target)) closeAll();
}

function handleKeydown(event) {
  if (event.key !== 'Escape') return;
  const wasOpen = menuOpen.value || accountOpen.value;
  closeAll();
  if (wasOpen) menuButtonRef.value?.focus();
}

watch(
  () => route.fullPath,
  () => closeAll(),
);

watch(menuOpen, async (open) => {
  if (!open) return;
  await nextTick();
  mobileMenuRef.value?.querySelector('a, button')?.focus();
});

onMounted(() => {
  document.addEventListener('click', handleDocClick);
  document.addEventListener('keydown', handleKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocClick);
  document.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
  <header ref="navRef" class="lite-nav">
    <div class="nav-bar">
      <button class="brand" type="button" @click="goOfficial">
        <span class="brand-mark" aria-hidden="true"></span>
        <span class="brand-name">{{ APUS_BRAND.wordmark }}</span>
        <span class="brand-edition">{{ APUS_BRAND.shortName }}</span>
      </button>

      <nav class="nav-desktop" aria-label="主导航">
        <a class="nav-link" :href="COMMUNITY_URL" target="_blank" rel="noopener noreferrer">
          BOH社区
        </a>
        <a class="nav-link" :href="WORKS_URL" target="_blank" rel="noopener noreferrer">作品</a>
        <button
          type="button"
          class="nav-link"
          :class="{ 'is-active': isLottery }"
          @click="goLottery"
        >
          抽奖
        </button>

        <div v-if="isLoggedIn" ref="accountRef" class="account">
          <button
            type="button"
            class="account-btn"
            :aria-expanded="accountOpen"
            @click.stop="accountOpen = !accountOpen"
          >
            <span class="account-avatar">
              <img v-if="avatar" :src="avatar" :alt="userInfo.username" />
              <span v-else>{{ initial }}</span>
            </span>
            <span class="account-name">{{ userInfo.username || '我的账户' }}</span>
          </button>

          <div v-if="accountOpen" class="account-menu">
            <p class="account-menu__label">已登录</p>
            <p class="account-menu__name">{{ userInfo.username || 'BOH' }}</p>
            <button type="button" class="account-menu__logout" @click="logout">退出登录</button>
          </div>
        </div>

        <button v-else type="button" class="nav-link nav-login" @click="openLogin">登录</button>
      </nav>

      <button
        ref="menuButtonRef"
        type="button"
        class="hamburger"
        :class="{ 'is-open': menuOpen }"
        :aria-expanded="menuOpen"
        aria-controls="apus-mobile-menu"
        :aria-label="menuOpen ? '关闭菜单' : '打开菜单'"
        @click="menuOpen = !menuOpen"
      >
        <span></span>
        <span></span>
      </button>
    </div>

    <Transition name="menu-slide">
      <nav
        v-if="menuOpen"
        id="apus-mobile-menu"
        ref="mobileMenuRef"
        class="nav-mobile"
        aria-label="移动端导航"
      >
        <a class="nav-mobile__item" :href="COMMUNITY_URL" target="_blank" rel="noopener noreferrer">
          BOH社区
        </a>
        <a class="nav-mobile__item" :href="WORKS_URL" target="_blank" rel="noopener noreferrer">
          作品
        </a>
        <button
          type="button"
          class="nav-mobile__item"
          :class="{ 'is-active': isLottery }"
          @click="goLottery"
        >
          抽奖
        </button>
        <button v-if="!isLoggedIn" type="button" class="nav-mobile__item" @click="openLogin">
          登录
        </button>
        <button v-else type="button" class="nav-mobile__item" @click="logout">
          退出登录 · {{ userInfo.username }}
        </button>
      </nav>
    </Transition>
  </header>
</template>

<style scoped>
.lite-nav {
  position: fixed;
  inset: 0 0 auto;
  z-index: 40;
  background: var(--lite-bg);
  border-bottom: 1px solid var(--lite-line);
  color: var(--lite-fg);
}

.nav-bar {
  width: 100%;
  max-width: var(--lite-max);
  margin: 0 auto;
  height: 56px;
  padding: 0 var(--lite-gutter);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  box-sizing: border-box;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--lite-fg);
  font-size: 15px;
  font-weight: 600;
}

.brand-mark {
  width: 10px;
  height: 10px;
  background: var(--lite-fg);
}

.brand-edition {
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--lite-muted);
}

.nav-desktop {
  display: flex;
  align-items: center;
  gap: 28px;
  margin-left: auto;
}

.nav-link {
  border: 0;
  background: none;
  padding: 4px 0;
  font-size: 13px;
  letter-spacing: 0.01em;
  color: var(--lite-fg);
  cursor: pointer;
  white-space: nowrap;
  opacity: 0.7;
  transition: opacity 0.2s var(--lite-ease);
}

.nav-link:hover {
  opacity: 1;
}

.nav-link.is-active {
  opacity: 1;
  font-weight: 600;
}

.account {
  position: relative;
}

.account-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: none;
  padding: 0;
  cursor: pointer;
  color: var(--lite-fg);
}

.account-avatar {
  width: 26px;
  height: 26px;
  border: 1px solid var(--lite-line);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  background: var(--lite-bg-soft);
}

.account-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.account-name {
  font-size: 14px;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-menu {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  min-width: 168px;
  padding: 12px;
  background: var(--lite-bg);
  border: 1px solid var(--lite-line);
}

.account-menu__label {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--lite-muted);
}

.account-menu__name {
  margin: 4px 0 12px;
  font-size: 14px;
  font-weight: 600;
}

.account-menu__logout {
  width: 100%;
  border: 0;
  background: var(--lite-bg-soft);
  padding: 8px 10px;
  font-size: 13px;
  cursor: pointer;
  color: var(--lite-fg);
}

.hamburger {
  display: none;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  width: 32px;
  height: 32px;
  border: 1px solid var(--lite-line);
  background: none;
  cursor: pointer;
  padding: 0 7px;
  box-sizing: border-box;
}

.hamburger span {
  display: block;
  height: 1px;
  background: var(--lite-fg);
  transition: transform 0.25s var(--lite-ease);
}

.hamburger.is-open span:first-child {
  transform: translateY(3.5px) rotate(45deg);
}

.hamburger.is-open span:last-child {
  transform: translateY(-3.5px) rotate(-45deg);
}

.nav-mobile {
  display: none;
  flex-direction: column;
  border-top: 1px solid var(--lite-line);
  background: var(--lite-bg);
  padding: 8px var(--lite-gutter) 16px;
}

.nav-mobile__item {
  border: 0;
  background: none;
  text-align: left;
  padding: 14px 0;
  font-size: 16px;
  color: var(--lite-fg);
  border-bottom: 1px solid var(--lite-line);
  cursor: pointer;
}

.nav-mobile__item:last-child {
  border-bottom: 0;
}

.nav-mobile__item.is-active {
  font-weight: 600;
}

.menu-slide-enter-active,
.menu-slide-leave-active {
  transition:
    opacity 0.22s var(--lite-ease),
    transform 0.22s var(--lite-ease);
}

.menu-slide-enter-from,
.menu-slide-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

@media (max-width: 720px) {
  .nav-desktop {
    display: none;
  }

  .hamburger {
    display: flex;
  }

  .nav-mobile {
    display: flex;
  }
}
</style>
