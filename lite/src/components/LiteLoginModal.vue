<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { APUS_BRAND } from '@lite/config/brand';

const props = defineProps({
  open: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);

const auth = useAuthStore();

const loginId = ref('');
const password = ref('');
const rememberMe = ref(true);
const loading = ref(false);
const error = ref('');
const needCaptcha = ref(false);
const inputRef = ref(null);
const cardRef = ref(null);
let previouslyFocused = null;

watch(
  () => props.open,
  async (open) => {
    if (!open) {
      previouslyFocused?.focus?.();
      previouslyFocused = null;
      return;
    }
    previouslyFocused = document.activeElement;
    error.value = '';
    needCaptcha.value = false;
    loading.value = false;
    if (!loginId.value) {
      loginId.value = localStorage.getItem('boh_remember_email') || '';
    }
    await nextTick();
    inputRef.value?.focus();
  },
);

function close() {
  if (loading.value) return;
  emit('close');
}

async function submit() {
  if (loading.value) return;
  error.value = '';
  needCaptcha.value = false;

  if (!loginId.value.trim() || !password.value) {
    error.value = '请填写账号和密码';
    return;
  }

  loading.value = true;
  try {
    const result = await auth.login(loginId.value.trim(), password.value, rememberMe.value);
    if (result?.success) {
      password.value = '';
      emit('close');
      return;
    }
    error.value = result?.message || '登录失败，请重试';
    needCaptcha.value = Boolean(result?.requireCaptcha);
  } catch (err) {
    error.value = err?.message || '登录失败，请重试';
  } finally {
    loading.value = false;
  }
}

function trapFocus(event) {
  const focusable = cardRef.value?.querySelectorAll('button, input, a[href]');
  if (!focusable?.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function handleKeydown(event) {
  if (event.key === 'Escape') {
    close();
    return;
  }
  if (event.key === 'Tab') trapFocus(event);
}

watch(
  () => props.open,
  (open) => {
    if (open) window.addEventListener('keydown', handleKeydown);
    else window.removeEventListener('keydown', handleKeydown);
  },
);

onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown));
</script>

<template>
  <Teleport to="body">
    <Transition name="login-fade">
      <div v-if="open" class="login-overlay" @click.self="close">
        <div
          ref="cardRef"
          class="login-card"
          role="dialog"
          aria-modal="true"
          aria-label="登录方块之家"
        >
          <button type="button" class="login-close" aria-label="关闭" @click="close">×</button>

          <p class="login-eyebrow">{{ APUS_BRAND.productName }}</p>
          <h2 class="login-title">登录方块之家</h2>
          <p class="login-sub">使用主站同一账号，登录后可直接参与抽奖与交换礼物。</p>

          <form class="login-form" @submit.prevent="submit">
            <label class="login-field">
              <span>方块 ID 或邮箱</span>
              <input
                ref="inputRef"
                v-model="loginId"
                type="text"
                autocomplete="username"
                placeholder="例如 boh_1234 或 you@example.com"
              />
            </label>

            <label class="login-field">
              <span>密码</span>
              <input
                v-model="password"
                type="password"
                autocomplete="current-password"
                placeholder="请输入密码"
              />
            </label>

            <label class="login-remember">
              <input v-model="rememberMe" type="checkbox" />
              <span>记住账号</span>
            </label>

            <p v-if="error" class="login-error" role="alert">{{ error }}</p>
            <p v-if="needCaptcha" class="login-hint">
              该账号触发了人机验证，请稍后重试，或前往主站完成验证。
            </p>

            <button type="submit" class="login-submit" :disabled="loading">
              {{ loading ? '登录中…' : '登录' }}
            </button>
          </form>

          <p class="login-foot">
            还没有账号？
            <a
              :href="`https://www.blockofhome.cn/#/join`"
              target="_blank"
              rel="noopener noreferrer"
            >
              去主站注册
            </a>
          </p>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.login-overlay {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.5);
}

.login-card {
  position: relative;
  width: 100%;
  max-width: 392px;
  padding: 28px;
  background: var(--lite-bg);
  color: var(--lite-fg);
  border: 1px solid var(--lite-line);
  box-sizing: border-box;
}

.login-close {
  position: absolute;
  top: 10px;
  right: 12px;
  border: 0;
  background: none;
  font-size: 22px;
  line-height: 1;
  color: var(--lite-muted);
  cursor: pointer;
}

.login-eyebrow {
  margin: 0 0 6px;
  font-size: 11px;
  letter-spacing: 0.16em;
  color: var(--lite-muted);
}

.login-title {
  margin: 0 0 8px;
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.login-sub {
  margin: 0 0 22px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--lite-muted);
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.login-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--lite-muted);
}

.login-field input {
  height: 42px;
  padding: 0 12px;
  border: 1px solid var(--lite-line);
  background: transparent;
  color: var(--lite-fg);
  font-size: 14px;
  outline: none;
}

.login-field input:focus {
  border-color: var(--lite-fg);
}

.login-remember {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--lite-muted);
}

.login-error {
  margin: 0;
  font-size: 13px;
  color: #d70015;
}

.login-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--lite-muted);
}

.login-submit {
  height: 44px;
  border: 0;
  background: var(--lite-fg);
  color: var(--lite-bg);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.login-submit:disabled {
  opacity: 0.6;
  cursor: default;
}

.login-foot {
  margin: 18px 0 0;
  font-size: 12px;
  color: var(--lite-muted);
}

.login-foot a {
  color: var(--lite-fg);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.login-fade-enter-active,
.login-fade-leave-active {
  transition: opacity 0.22s var(--lite-ease);
}

.login-fade-enter-from,
.login-fade-leave-to {
  opacity: 0;
}
</style>
