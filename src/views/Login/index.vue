<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, nextTick, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import AltchaWidget from '@/components/AltchaWidget.vue';
import AgreementModal from '@/components/AgreementModal.vue';
import GlassCheckbox from '@/components/liquid-glass/GlassCheckbox.vue';
import { useGlassControlTheme } from '@/composables/useGlassControlTheme.js';
import TokenLoginPanel from './TokenLoginPanel.vue';
import { userAgreementContent, privacyPolicyContent } from '@/data/agreementData.js';
import DOMPurify from '@/utils/dompurify.js'; // 修复：添加 DOMPurify 防止 XSS
import { getLoginDeviceIdHash } from '@/utils/device-trust.js';
import { canRenderAltcha, getAltchaChallengeUrl } from '@/utils/altcha.js';
import { getImageUrl } from '@/utils/asset-helper.js';
import { isPasskeySupported } from '@/utils/api/auth-api.js';
import { useConfirmDialog } from '@/composables/useConfirmDialog.js';
import { REMEMBER_ME_STORAGE_KEY, setPersistentSessionEnabled } from '@/utils/auth-storage.js';
import { consumeLoginTarget } from '@/utils/login-redirect.js';
import { clearLoginIntent, deliverLoginIntent, peekLoginIntent } from '@/utils/login-intent.js';
import { logger } from '@/utils/logger.js';
import { Fingerprint } from 'lucide-vue-next';
import { normalizeLoginId, validateEmail } from '@/utils/auth-validation.js';
import { canPlaySweep, preloadSweep, sweepTurn } from '@/utils/liquid-sweep.js';

const props = defineProps({
  show: {
    type: Boolean,
    default: true,
  },
  isModal: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['close', 'success']);
const router = useRouter();
const authStore = useAuthStore();
const { login, resetPassword } = authStore;
const loginHeroSrcset = [
  `${getImageUrl('@/assets/images/main1-768.webp')} 768w`,
  `${getImageUrl('@/assets/images/main1-1280.webp')} 1280w`,
  `${getImageUrl('@/assets/images/main1-1920.webp')} 1920w`,
].join(', ');

const loginForm = reactive({
  loginId: '', // 统一为 loginId，可以是 email 或 username
  password: '',
  rememberMe: true,
  agreedToTerms: false,
});

// 一次性 token 登录面板（管理员代发通道）：在两套布局的链接区各有一个入口
const tokenPanelOpen = ref(false);

const showPassword = ref(false);
const isSubmitting = ref(false);
const authError = ref('');
// 连续「账号或密码错误」的次数。到第 3 次追加一句排查提示 —— 登录框是
// `autocomplete="current-password"`，密码管理器会自动填入**它保存的旧密码**，
// 用户看到一串圆点会以为是自己输入的（2026-11-15 实证：同一账号 3 次「密码错」
// 之后用令牌登录、手打同一个密码却命中 same_password，说明手打是对的）。
const failedLoginAttempts = ref(0);
// 「忘记密码」的频控倒计时：服务端 429 会告诉我们还要等几秒（见 auth-api.resetPassword），
// 这里只负责把它显示成按钮上的倒计时，避免用户反复点、反复失败。
const forgotCooldownLeft = ref(0);
const forgotCooldownUntil = ref(0);
let forgotCooldownTimer = null;
const { alert: showAlert } = useConfirmDialog();
const emailInvalid = ref(false);
const passwordInvalid = ref(false);
const altchaChallengeUrl = computed(() => getAltchaChallengeUrl('login'));
// 渲染能力用 canRenderAltcha（与构建期开关解耦），原因见 utils/altcha.js 注释：
// CI 构建不注入 VITE_ALTCHA_ENABLED，只看开关会让「服务端要验证码、前端不渲染」死锁。
const altchaEnabled = computed(() => canRenderAltcha());
const altchaWidgetRef = ref(null);
const altchaPayload = ref('');
const altchaState = ref('unverified');
const altchaError = ref('');
const shouldShowAltcha = ref(false);
const loginDeviceIdHash = ref('');
const mobileFormOpen = ref(false);
const mobileSuccess = ref(false);
const mobileClosing = ref(false);
const mobileKeyboardOpen = ref(false);
let mobileSuccessTimer = null;
let mobileClosingTimer = null;

const loginButtonDisabled = computed(() => {
  return isSubmitting.value || !loginForm.agreedToTerms;
});

// 通行密钥（指纹/面容）登录入口：能力检测驱动 —— 支持的浏览器才显示，
// 微信/QQ 内置浏览器（无 WebAuthn）整按钮隐藏而非置灰，避免「点了报错」。
const passkeySupported = ref(false);
const isPasskeySubmitting = ref(false);
const passkeyError = ref('');

// 协议弹窗状态
const showAgreementModal = ref(false);
const agreementModalType = ref('user'); // 'user' 或 'privacy'
const agreementModalTitle = computed(() => {
  return agreementModalType.value === 'user' ? '方块之家用户服务协议' : '方块之家隐私政策';
});
const agreementModalContent = computed(() => {
  const rawContent =
    agreementModalType.value === 'user' ? userAgreementContent : privacyPolicyContent;
  return DOMPurify.sanitize(rawContent); // 修复：对协议内容进行 XSS 消毒
});

// 打开协议弹窗
const openAgreementModal = (type) => {
  agreementModalType.value = type;
  showAgreementModal.value = true;
};

// 关闭协议弹窗
const closeAgreementModal = () => {
  showAgreementModal.value = false;
};

/**
 * 勾选行（`<label>` 包着玻璃勾选框 + 文案）的点击转发。
 *
 * 玻璃形态下勾选框是一颗 `<button>`，标签里的文字不再是它的 label；而兜底形态下
 * 原生 input 仍在 label 里，浏览器会自己转发 —— 两种形态都要「点文字 = 切换一次」。
 * 所以这里统一接管，并且**跳过** a/button/input：点「用户协议」只弹窗、不切换。
 */
/* 弹窗在深色主题下是深色卡（#1c1c1e），要深色 tokens；整页登录页无论主题都是浅色卡。 */
const glassTheme = useGlassControlTheme();
const checkboxTheme = computed(() => (props.isModal ? glassTheme.value : 'light'));

const onCheckboxRowClick = (event, key) => {
  if (event.target?.closest?.('a, button, input, select, textarea')) return;
  /* 兜底形态：原生 input 还在这一行里，外层 <label> 的点击转发已经会切换它一次；
     这里再切一次就是「点一下、切两下、等于没切」（2026-12-10 实测 ?glass=0 全 false）。 */
  if (event.currentTarget?.querySelector?.('input[type="checkbox"]')) return;
  loginForm[key] = !loginForm[key];
};

const AGREED_TO_TERMS_KEY = 'boh_agreed_to_terms';
let loginDeviceIdHashPromise = null;

// 邮箱后缀相关
const showEmailSuffixes = ref(false);
// 后缀顺序按使用频率排；**不能有重复项** —— 重复会让 v-for 的 :key 撞车，
// 同一个后缀渲染成两个按钮（2026-11-16 移除了一处重复的 @qq.com）。
const emailSuffixes = ref([
  '@qq.com',
  '@163.com',
  '@126.com',
  '@gmail.com',
  '@outlook.com',
  '@hotmail.com',
  '@sina.com',
  '@sohu.com',
  '@aliyun.com',
]);

const warmLoginDeviceIdHash = () => {
  if (loginDeviceIdHash.value) return Promise.resolve(loginDeviceIdHash.value);
  if (loginDeviceIdHashPromise) return loginDeviceIdHashPromise;

  loginDeviceIdHashPromise = getLoginDeviceIdHash()
    .then((hash) => {
      loginDeviceIdHash.value = String(hash || '').trim();
      return loginDeviceIdHash.value;
    })
    .catch(() => {
      loginDeviceIdHash.value = '';
      return '';
    })
    .finally(() => {
      loginDeviceIdHashPromise = null;
    });

  return loginDeviceIdHashPromise;
};

const altchaStatusMessage = computed(() => {
  if (!shouldShowAltcha.value) return '';
  if (altchaState.value === 'verified') return '人机验证已完成。';
  if (altchaState.value === 'verifying') return '人机验证进行中...';
  if (altchaState.value === 'expired') return '验证已过期，请重新完成。';
  if (altchaState.value === 'error') return '人机验证加载失败，请重试。';
  return '请先完成人机验证。';
});

const resetAltcha = async ({ hide = false } = {}) => {
  altchaPayload.value = '';
  altchaState.value = 'unverified';
  altchaError.value = '';
  if (hide) {
    shouldShowAltcha.value = false;
  }
  await nextTick();
  await altchaWidgetRef.value?.reset?.();
};

const handleAltchaStateChange = (nextState) => {
  altchaState.value = String(nextState || '').trim() || 'unverified';
  if (altchaState.value === 'verified') {
    altchaError.value = '';
    return;
  }
  if (altchaState.value === 'expired') {
    altchaPayload.value = '';
    altchaError.value = '人机验证已过期，请重新完成。';
    return;
  }
  if (altchaState.value === 'error') {
    altchaPayload.value = '';
    altchaError.value = '人机验证加载失败，请点击重试。';
    return;
  }
  if (altchaState.value !== 'verifying') {
    altchaPayload.value = '';
  }
};

const handleAltchaVerified = () => {
  altchaError.value = '';
};

const handleAltchaExpired = () => {
  altchaPayload.value = '';
  altchaState.value = 'expired';
  altchaError.value = '人机验证已过期，请重新完成。';
};

const retryAltcha = async () => {
  authError.value = '';
  await resetAltcha();
};

const handleClose = (clearIntent = true) => {
  // 主动关闭登录框（未登录）要清掉暂存意图；但「登录成功」后关闭弹窗时不能清，
  // 否则 deliverLoginIntent 还没拿到导航后的消费机会就把意图丢了 —— 那里传 false。
  if (clearIntent) clearLoginIntent();
  if (props.isModal) {
    emit('close');
    // 重置表单
    loginForm.loginId = '';
    loginForm.password = '';
    // ⚠️ 不要在这里把 rememberMe 置 false（2026-11-16）：它是用户偏好，不是表单内容。
    // 旧代码这么做，导致「关掉弹窗再打开」就悄悄变成不记住 —— 本次登录会把会话写进
    // sessionStorage，用户下次开浏览器发现又没登录，却以为自己勾过。
    mobileFormOpen.value = false;
    mobileSuccess.value = false;
    mobileClosing.value = false;
    if (mobileSuccessTimer) window.clearTimeout(mobileSuccessTimer);
    if (mobileClosingTimer) window.clearTimeout(mobileClosingTimer);
    mobileSuccessTimer = null;
    mobileClosingTimer = null;
    authError.value = '';
    emailInvalid.value = false;
    passwordInvalid.value = false;
    void resetAltcha({ hide: true });
  }
};

const openMobileLogin = () => {
  mobileFormOpen.value = true;
};

const updateMobileViewport = () => {
  if (typeof window === 'undefined') return;
  const viewport = window.visualViewport;
  const height = viewport?.height || window.innerHeight;
  document.documentElement.style.setProperty('--boh-visual-height', `${height}px`);
  mobileKeyboardOpen.value = Boolean(viewport && window.innerHeight - viewport.height > 120);
};

const handleMobileInputFocus = (event) => {
  mobileFormOpen.value = true;
  window.setTimeout(() => {
    event?.target?.scrollIntoView?.({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  }, 80);
};

/**
 * 登录成功后的收尾：算目标地址 → 导航。
 *
 * `sweepControl`（被按下的提交按钮）只在「整页登录、且动效可用」时传进来：这时导航
 * 会被包进一次官方扫波转场（`utils/liquid-sweep.js`），页面在彩带后面翻过去。
 * 弹窗模式没有换页，但「登录层消失」本身就是一次真实的界面变化 —— 用卡片中心当
 * 起波点，同样包一次转场（见下方 modalSweepPoint）。
 * 其余情形（程序化调用、带意图回跳、reduced-motion、?glass=0、无 View Transitions）
 * 一律走原来的直给路径 —— 探针 probe-login-intent 就是程序化调用这一路，不受影响。
 */
/**
 * 弹窗模式的起波点：登录卡片中心的 x、屏幕顶边。
 * 提交按钮此刻多半已被「登录成功」态替换、量不到可见尺寸，所以按卡片量。
 * y 取 0 是与 `DEFAULT_TUNE.from = 'top'`（线性带从顶边扫下来）对齐 ——
 * 给 center 会变成一整颗发光圆环，把页面盖住（见 utils/liquid-sweep.js 注释）。
 */
const modalSweepPoint = () => {
  const card = document.querySelector('.boh-login-modal-container');
  if (!card) return null;
  const rect = card.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  const clamp = (v, max) => Math.min(Math.max(v, 0), max);
  return {
    x: clamp(rect.left + rect.width / 2, window.innerWidth),
    y: 0,
  };
};

const finishLoginSuccess = async ({ sweepControl = null } = {}) => {
  // 登录前被守卫拦下时记过目标地址（router/index.ts 的 rememberLoginTarget）。
  const target = consumeLoginTarget();
  // 只读，不在这里消费：deliverLoginIntent 会在「导航落定后」才真正消费存储，
  // 这样导航失败时意图仍在，不会在回跳前就丢掉。消费者只用广播 event.detail。
  const intent = peekLoginIntent();

  if (props.isModal) {
    const closeModal = async () => {
      emit('success');
      // 关闭弹窗时**不要**清意图，交给 deliver 在导航后消费。
      handleClose(false);
      /* 等 <Transition name="login-modal-fade"> 的 220ms 退场走完再让转场抓「新」快照。
         不等的话，新快照里弹窗还是全不透明的 —— 彩带后面什么也没变，等于白播。 */
      await new Promise((resolve) => setTimeout(resolve, 260));
      await nextTick();
    };

    const at = modalSweepPoint();
    if (intent || !at || !canPlaySweep()) {
      await closeModal();
    } else {
      await sweepTurn({ at, change: closeModal });
    }
  }

  /* 有意不把「带意图回跳」这一路包进转场：那条链路的导航回调里还夹着
     deliverLoginIntent 的消费与广播（游客点赞/报名回跳），让它在 view transition
     里多等一帧只会给状态机加时序风险，换来的观感提升几乎为零（这类登录很少见）。 */
  if (intent) {
    await deliverLoginIntent(intent, {
      navigate: async () => {
        if (target) await router.replace(target);
        else if (!props.isModal) await router.push('/');
        // router.replace 确认路由后，Vue 仍需下一帧渲染并挂载目标消费者。
        await nextTick();
      },
    });
    return;
  }

  const turn = (navigate) => {
    if (!sweepControl) return navigate();
    return sweepTurn({ control: sweepControl, change: navigate });
  };

  if (target) {
    await turn(() => router.replace(target));
    return;
  }
  if (!props.isModal) await turn(() => router.push('/'));
};

// 令牌登录成功：会话已由面板建立（面板 emit('success')），收尾统一在此处理 ——
// 弹窗模式走与 finishLoginSuccess 同款链路（emit success + handleClose，后者
// emit('close') → App 层置 showLoginModal=false 关闭弹窗并复位表单）；
// 复位令牌面板开关；两种模式都导航到 /reset-password 引导设置新密码
// （15 分钟宽限窗内免当前密码）。
// ⚠️ 弹窗的关闭链路在父级（showLoginModal 挂在 App），面板自己关不掉它。
const handleTokenLoginSuccess = () => {
  clearLoginIntent();
  tokenPanelOpen.value = false;
  if (props.isModal) {
    emit('success');
    handleClose();
  }
  void router.replace('/reset-password');
};

const showMobileSuccess = () => {
  // Login is a frequent, functional action: acknowledge it with a quiet
  // success state, then return along the same path to the account island.
  if (mobileSuccessTimer) window.clearTimeout(mobileSuccessTimer);
  if (mobileClosingTimer) window.clearTimeout(mobileClosingTimer);
  mobileSuccess.value = true;
  mobileClosingTimer = window.setTimeout(() => {
    mobileClosing.value = true;
    mobileClosingTimer = null;
  }, 720);
  mobileSuccessTimer = window.setTimeout(() => {
    finishLoginSuccess();
    mobileSuccess.value = false;
    mobileClosing.value = false;
    mobileFormOpen.value = false;
    mobileSuccessTimer = null;
  }, 1480);
};

// 处理邮箱输入事件
const handleEmailInput = () => {
  // 当用户输入时，根据输入内容决定是否显示后缀列表
  const email = loginForm.loginId;
  if (email && !email.includes('@')) {
    showEmailSuffixes.value = true;
  } else {
    showEmailSuffixes.value = false;
  }
};

// 处理邮箱输入框获得焦点事件
const handleEmailFocus = () => {
  const email = loginForm.loginId;
  if (email && !email.includes('@')) {
    showEmailSuffixes.value = true;
  }
};

// 处理点击其他地方隐藏后缀列表
const handleClickOutside = (event) => {
  const emailInputContainer = event.target.closest('.email-input-container');
  if (!emailInputContainer) {
    showEmailSuffixes.value = false;
  }
};

// 添加邮箱后缀
const addEmailSuffix = (suffix) => {
  const email = loginForm.loginId;
  if (email && !email.includes('@')) {
    loginForm.loginId = email + suffix;
  }
  showEmailSuffixes.value = false;
};

const togglePassword = () => {
  showPassword.value = !showPassword.value;
};

const startForgotCooldown = (seconds) => {
  const total = Math.max(0, Math.trunc(Number(seconds) || 0));
  if (!total) return;
  forgotCooldownUntil.value = Date.now() + total * 1000;
  forgotCooldownLeft.value = total;
  if (forgotCooldownTimer) window.clearInterval(forgotCooldownTimer);
  forgotCooldownTimer = window.setInterval(() => {
    const left = Math.ceil((forgotCooldownUntil.value - Date.now()) / 1000);
    forgotCooldownLeft.value = left > 0 ? left : 0;
    if (left <= 0 && forgotCooldownTimer) {
      window.clearInterval(forgotCooldownTimer);
      forgotCooldownTimer = null;
    }
  }, 1000);
};

const handleForgotPassword = async () => {
  if (forgotCooldownLeft.value > 0) return;

  const normalizedLoginId = normalizeLoginId(loginForm.loginId);
  const emailValidationMessage = validateEmail(normalizedLoginId);
  if (emailValidationMessage) {
    authError.value = '请先输入有效的邮箱地址，然后再点击“忘记密码”';
    return;
  }

  isSubmitting.value = true;
  try {
    const result = await resetPassword(normalizedLoginId);
    if (result.success) {
      // 用全局对话框而不是原生 alert()：原生弹窗会阻塞主线程、样式与本产品完全不一致，
      // 在移动端还会挡住状态栏（2026-11-16 统一收口）。
      await showAlert({
        title: '重置密码',
        message: '重置密码链接已发送至您的邮箱，请查收。',
        tone: 'success',
      });
    } else {
      authError.value = result.message;
      if (Number(result.retryAfterSeconds) > 0) startForgotCooldown(result.retryAfterSeconds);
    }
  } catch (_error) {
    authError.value = '发送重置邮件失败，请稍后再试';
  } finally {
    isSubmitting.value = false;
  }
};

const handleLogin = async (event) => {
  const normalizedLoginId = normalizeLoginId(loginForm.loginId);
  emailInvalid.value = !normalizedLoginId;
  if (emailInvalid.value) {
    authError.value = '请输入账号';
    return;
  }

  if (!loginForm.agreedToTerms) {
    authError.value = '请先阅读并同意用户协议和隐私政策';
    return;
  }

  passwordInvalid.value = !String(loginForm.password || '');
  if (passwordInvalid.value) {
    authError.value = '请输入密码';
    return;
  }

  // 闸门已经展示但没勾：本地先拦下。服务端对空 payload 会记一笔失败事件
  // （requireCaptcha 的阈值越推越高），用户却只看到「请先完成人机验证」来回重复。
  if (altchaEnabled.value && shouldShowAltcha.value && !altchaPayload.value) {
    authError.value = '请先完成下方的人机验证';
    return;
  }

  // ⚠️ 必须先于 login() 设置：EF 返回后 adoptEdgeSession 会走 supabase.auth.setSession，
  // 那一步就会把令牌写进 storage —— 晚设一步就写到错误位置，「记住我」等于没生效。
  // 语义见 utils/auth-storage.js：勾选=localStorage（关浏览器仍登录），不勾=sessionStorage。
  setPersistentSessionEnabled(loginForm.rememberMe);

  // 快照必须在 await 之前取：下面 `await warmLoginDeviceIdHash()` 会让出事件循环，
  // 期间任何对 altchaPayload 的清理都会让真正发出去的证明变成空串。
  const altchaPayloadSnapshot = altchaPayload.value;
  isSubmitting.value = true;
  authError.value = '';
  // 预取扫波模块：登录这一跳不该先卡 ~400ms 在动态 import 上（实测首帧差 425ms）
  preloadSweep();

  try {
    if (!loginDeviceIdHash.value) {
      loginDeviceIdHash.value = await warmLoginDeviceIdHash();
    }

    const result = await login(normalizedLoginId, loginForm.password, loginForm.rememberMe, {
      // 服务端按风险决定要不要校验；恒传可让「第 3 次失败后要求验证码」立刻生效
      altchaPayload: altchaPayloadSnapshot,
      deviceIdHash: loginDeviceIdHash.value,
    });
    if (result.success) {
      failedLoginAttempts.value = 0;
      /* 两种「确认成功」只取其一：
         · 整页登录 + 动效可用 → 扫波转场本身就是确认，直接翻页（实测量级 1.6s）；
         · 其余（弹窗 / reduced-motion / ?glass=0 / 无 View Transitions）→ 原来的本地仪式
           （720ms 收起表单 + 1480ms 翻页）。两者叠加会变成「先静默收一下、再被彩带推一次」
           的三秒双重确认 —— 这是本次刻意避开的第一种「看起来很炫但很烦」。 */
      const submitControl = event?.submitter || null;
      if (!props.isModal && submitControl && canPlaySweep()) {
        void finishLoginSuccess({ sweepControl: submitControl });
      } else {
        showMobileSuccess();
      }
    } else {
      authError.value = result.message || '登录失败，请重试';
      // 只有真正的凭据失败才计数：闸门类（429/人机验证）失败不该把用户往
      // 「你密码记错了」的方向引导。
      failedLoginAttempts.value =
        result.code === 'INVALID_CREDENTIALS' ? failedLoginAttempts.value + 1 : 0;
      if (failedLoginAttempts.value >= 3) {
        authError.value = `${authError.value} 如果确认密码没错，可能是浏览器密码管理器自动填入了旧密码：请清空密码框手动重新输入，或换无痕窗口再试。`;
      }
      if (altchaEnabled.value && result.requireCaptcha) {
        const wasHidden = !shouldShowAltcha.value;
        shouldShowAltcha.value = true;
        if (!wasHidden || altchaPayload.value) {
          await resetAltcha();
        }
      } else if (altchaEnabled.value && shouldShowAltcha.value && altchaPayload.value) {
        await resetAltcha();
      }
    }
  } catch (error) {
    authError.value = '系统错误，请稍后再试';
    if (altchaEnabled.value && shouldShowAltcha.value && altchaPayload.value) await resetAltcha();
    logger.error('login', 'Login failed', error);
  } finally {
    isSubmitting.value = false;
  }
};

const handleRegister = () => {
  if (props.isModal) {
    handleClose();
  }
  router.push('/join');
};

// 通行密钥登录：WebAuthn 仪式由 supabase-js 托管（无需输入用户名），
// 成功后的会话采纳与封禁检查在 store 内与密码登录走同一条链。
// 失败文案由 toPasskeyLoginMessage 统一给出 —— 首次使用会引导到 设置→账户安全 注册。
const handlePasskeyLogin = async () => {
  if (isPasskeySubmitting.value) return;
  isPasskeySubmitting.value = true;
  authError.value = '';
  passkeyError.value = '';

  try {
    // 通行密钥没有「记住我」勾选：沿用历史语义 —— 这台设备上的通行密钥登录即视为记住本机。
    setPersistentSessionEnabled(true);
    const result = await authStore.loginWithPasskey();
    if (result.success) {
      showMobileSuccess();
    } else {
      passkeyError.value = result.message || '通行密钥登录失败，请使用密码登录。';
    }
  } catch (error) {
    logger.error('login', 'Passkey login failed', error);
    passkeyError.value = '通行密钥登录失败，请使用密码登录。';
  } finally {
    isPasskeySubmitting.value = false;
  }
};

onMounted(() => {
  const rememberedFlag = localStorage.getItem(REMEMBER_ME_STORAGE_KEY);
  if (rememberedFlag === '1' || rememberedFlag === '0') {
    loginForm.rememberMe = rememberedFlag === '1';
  }

  void isPasskeySupported().then((supported) => {
    passkeySupported.value = supported;
  });

  const rememberedEmail = localStorage.getItem('boh_remember_email');
  if (rememberedEmail && loginForm.rememberMe) {
    loginForm.loginId = rememberedEmail;
  }

  // 读取协议勾选状态
  const agreedToTermsFlag = localStorage.getItem(AGREED_TO_TERMS_KEY);
  if (agreedToTermsFlag === '1') {
    loginForm.agreedToTerms = true;
  }

  // AOS（Animate On Scroll）由外部脚本按需注入，项目内未引入 —— 用 window 前缀表达「可能不存在」，
  // 也让 no-undef 不误判（typeof 对未声明标识符安全，属性访问不检查）。
  if (typeof window.AOS !== 'undefined') {
    window.AOS.init({
      duration: 800,
    });
  }
  document.body.classList.add('is-loaded');

  document.addEventListener('click', handleClickOutside);
  updateMobileViewport();
  window.visualViewport?.addEventListener('resize', updateMobileViewport);
  window.visualViewport?.addEventListener('scroll', updateMobileViewport);
  void warmLoginDeviceIdHash();
});

watch(
  () => props.show,
  async (visible) => {
    // Every opening starts at the account-choice surface. Do not let a
    // previous form state leak into the next modal instance.
    mobileFormOpen.value = false;
    mobileSuccess.value = false;
    mobileClosing.value = false;
    if (!visible) {
      if (mobileSuccessTimer) window.clearTimeout(mobileSuccessTimer);
      if (mobileClosingTimer) window.clearTimeout(mobileClosingTimer);
      mobileSuccessTimer = null;
      mobileClosingTimer = null;
    }
    if (!props.isModal || !altchaEnabled.value) return;

    if (visible) {
      if (shouldShowAltcha.value) {
        await nextTick();
        await resetAltcha();
      }
      return;
    }

    await resetAltcha();
  },
);

watch(shouldShowAltcha, async (required) => {
  if (!altchaEnabled.value) return;
  if (!required) {
    await resetAltcha();
    return;
  }
  if (props.isModal && !props.show) return;
  await nextTick();
  await resetAltcha();
});

// 监听协议勾选状态变化并保存
watch(
  () => loginForm.agreedToTerms,
  (agreed) => {
    localStorage.setItem(AGREED_TO_TERMS_KEY, agreed ? '1' : '0');
  },
);

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
  window.visualViewport?.removeEventListener('resize', updateMobileViewport);
  window.visualViewport?.removeEventListener('scroll', updateMobileViewport);
  document.documentElement.style.removeProperty('--boh-visual-height');
  if (mobileSuccessTimer) window.clearTimeout(mobileSuccessTimer);
  if (mobileClosingTimer) window.clearTimeout(mobileClosingTimer);
  if (forgotCooldownTimer) window.clearInterval(forgotCooldownTimer);
  forgotCooldownTimer = null;
});
</script>

<template>
  <!-- ⚠️ 两套外壳（模态框 / 独立页）各有一份几乎相同的表单模板 —— 2026-11-16 C3 **未完成**。
       硬约束：这两份必须**成对修改**，它们已经漂移过一次（弹窗有「注册 BOH ID」，独立页没有，
       2026-11-16 补齐）。
       单源化的正确做法是抽 `LoginForm.vue`（模板 + 表单状态一起搬），但
       `style.scoped.css` 有 1802 行、表单规则与外壳规则高度交织（模态块 522-970 混着两者），
       拆 CSS 必须配合 390×844 与 1280 两档截图肉眼验收 ⇒ 留给独立一轮，别在改别的功能时顺手搬。 -->
  <div
    v-if="!isModal || show"
    :class="[
      isModal ? 'boh-login-modal-overlay' : 'login-page',
      {
        'mobile-form-open': mobileFormOpen,
        'mobile-login-success': mobileSuccess,
        'mobile-login-closing': mobileClosing,
        'mobile-keyboard-open': mobileKeyboardOpen,
      },
    ]"
    @click="isModal ? handleClose() : null"
  >
    <!-- 模态框模式保持原有布局 -->
    <template v-if="isModal">
      <div class="boh-login-modal-container" @click.stop>
        <button v-if="isModal" class="boh-login-modal-close" @click="handleClose" aria-label="关闭">
          &times;
        </button>

        <div v-if="mobileSuccess" class="mobile-success-state" aria-live="polite">
          <div class="boh-login-logo"></div>
          <strong>登录成功</strong>
        </div>

        <div class="boh-login-modal-header">
          <div class="boh-login-logo"></div>
          <h2>方块之家</h2>
          <p>这里不只有方块。</p>
          <div v-if="!mobileFormOpen" class="mobile-login-entry" aria-label="BOH 账户入口">
            <button type="button" class="mobile-login-primary" @click="openMobileLogin">
              <span class="mobile-login-pill-mark" aria-hidden="true"></span>
              <span>登录 BOH</span>
            </button>
            <button type="button" class="mobile-login-secondary" @click="handleRegister">
              注册 BOH 账户
            </button>
          </div>
        </div>

        <div v-if="authError && mobileFormOpen" class="boh-auth-error">
          {{ authError }}
        </div>

        <form v-if="mobileFormOpen" class="boh-login-form" @submit.prevent="handleLogin($event)">
          <div class="boh-form-group">
            <label for="loginId">邮箱 / 方块 ID</label>
            <div class="email-input-container">
              <input
                type="text"
                id="loginId"
                v-model="loginForm.loginId"
                placeholder="请输入邮箱或方块 ID"
                autocapitalize="off"
                autocomplete="username"
                enterkeyhint="next"
                autocorrect="off"
                spellcheck="false"
                :class="{ 'boh-invalid': emailInvalid }"
                @input="handleEmailInput"
                @focus="handleEmailFocus"
                @focusin="handleMobileInputFocus"
                required
              />
              <div v-if="showEmailSuffixes && emailSuffixes.length > 0" class="email-suffixes">
                <button
                  v-for="suffix in emailSuffixes"
                  :key="suffix"
                  class="email-suffix-btn"
                  @click="addEmailSuffix(suffix)"
                >
                  {{ suffix }}
                </button>
              </div>
            </div>
            <div class="boh-error-message">请输入有效的方块 ID 或邮箱地址</div>
          </div>

          <div class="boh-form-group">
            <label for="password">密码</label>
            <div class="boh-password-wrap">
              <input
                :type="showPassword ? 'text' : 'password'"
                id="password"
                v-model="loginForm.password"
                placeholder="请输入你的密码"
                autocomplete="current-password"
                enterkeyhint="done"
                :class="{ 'boh-invalid': passwordInvalid }"
                @focus="handleMobileInputFocus"
                required
              />
              <button type="button" class="boh-toggle-password" @click="togglePassword">
                {{ showPassword ? '隐藏' : '显示' }}
              </button>
            </div>
            <div class="boh-error-message">请输入密码</div>
          </div>

          <div v-if="altchaEnabled && shouldShowAltcha" class="login-altcha-wrap">
            <AltchaWidget
              ref="altchaWidgetRef"
              v-model="altchaPayload"
              :challenge="altchaChallengeUrl"
              :disabled="isSubmitting"
              auto="off"
              @statechange="handleAltchaStateChange"
              @verified="handleAltchaVerified"
              @expired="handleAltchaExpired"
            />
            <p class="altcha-status" :class="{ 'is-error': altchaError }">
              {{ altchaError || altchaStatusMessage }}
            </p>
            <button
              v-if="altchaError || altchaState === 'expired'"
              type="button"
              class="altcha-retry-btn"
              :disabled="isSubmitting"
              @click="retryAltcha"
            >
              {{ isSubmitting ? '请稍候...' : '重新加载人机验证' }}
            </button>
          </div>

          <!-- Agreement Checkbox -->
          <div class="agreement-section">
            <label class="agreement-checkbox" @click="onCheckboxRowClick($event, 'agreedToTerms')">
              <GlassCheckbox
                :checked="loginForm.agreedToTerms"
                :theme="checkboxTheme"
                label="我已阅读并同意用户协议和隐私政策"
                @change="loginForm.agreedToTerms = $event"
              />
              <span class="agreement-text">
                我已阅读并同意
                <a href="#" class="agreement-link" @click.prevent="openAgreementModal('user')"
                  >用户协议</a
                >
                和
                <a href="#" class="agreement-link" @click.prevent="openAgreementModal('privacy')"
                  >隐私政策</a
                >
              </span>
            </label>
          </div>

          <div class="boh-form-links">
            <label class="boh-remember-me" @click="onCheckboxRowClick($event, 'rememberMe')">
              <GlassCheckbox
                :checked="loginForm.rememberMe"
                :theme="checkboxTheme"
                label="记住我"
                @change="loginForm.rememberMe = $event"
              />
              <span>记住我</span>
            </label>
            <div class="boh-links-group">
              <a
                href="#"
                :aria-disabled="forgotCooldownLeft > 0"
                @click.prevent="handleForgotPassword"
              >
                {{ forgotCooldownLeft > 0 ? `${forgotCooldownLeft} 秒后可重试` : '忘记密码？' }}
              </a>
              <a href="#" @click.prevent="tokenPanelOpen = !tokenPanelOpen">令牌登录</a>
              <a href="/join" @click.prevent="handleRegister">注册 BOH 账户</a>
            </div>
          </div>

          <button type="submit" class="boh-login-btn" :disabled="loginButtonDisabled">
            {{ isSubmitting ? '登录中...' : '登录' }}
          </button>

          <button
            v-if="passkeySupported"
            type="button"
            class="boh-passkey-btn"
            :disabled="isPasskeySubmitting || isSubmitting"
            @click="handlePasskeyLogin"
          >
            <Fingerprint :size="16" :stroke-width="2" aria-hidden="true" />
            <span>{{ isPasskeySubmitting ? '正在验证…' : '指纹 / 面容一键登录' }}</span>
          </button>
          <p v-if="passkeyError" class="boh-passkey-error">{{ passkeyError }}</p>
        </form>

        <TokenLoginPanel v-if="tokenPanelOpen" @success="handleTokenLoginSuccess" />
      </div>
    </template>

    <!-- 页面模式：左右布局 -->
    <template v-else>
      <div class="login-split-container" @click.stop>
        <!-- 左侧图片区域 -->
        <div class="login-image-section">
          <img
            :src="getImageUrl('@/assets/images/main1-1280.webp')"
            :srcset="loginHeroSrcset"
            sizes="(max-width: 900px) 100vw, 50vw"
            alt="方块之家"
            class="login-hero-image"
            fetchpriority="high"
            decoding="async"
            width="1280"
            height="854"
          />
          <div class="login-image-overlay">
            <div class="login-brand">
              <div class="login-brand-logo"></div>
              <h1>方块之家</h1>
              <p>这里不只有方块。</p>
            </div>
          </div>
        </div>

        <!-- 右侧登录表单区域 -->
        <div class="login-form-section">
          <div class="login-form-wrapper">
            <div v-if="mobileSuccess" class="mobile-success-state" aria-live="polite">
              <div class="boh-login-logo"></div>
              <strong>登录成功</strong>
            </div>
            <div class="login-form-header">
              <div class="boh-login-logo"></div>
              <h2>欢迎回来</h2>
              <p>登录 BOH 账户</p>
              <div v-if="!mobileFormOpen" class="mobile-login-entry" aria-label="BOH 账户入口">
                <button type="button" class="mobile-login-primary" @click="openMobileLogin">
                  <span class="mobile-login-pill-mark" aria-hidden="true"></span>
                  <span>登录 BOH</span>
                </button>
                <button type="button" class="mobile-login-secondary" @click="handleRegister">
                  注册 BOH 账户
                </button>
              </div>
            </div>

            <div v-if="authError && mobileFormOpen" class="boh-auth-error">
              {{ authError }}
            </div>

            <form
              v-if="mobileFormOpen"
              class="boh-login-form"
              @submit.prevent="handleLogin($event)"
            >
              <div class="boh-form-group">
                <label for="loginId">邮箱 / 方块 ID</label>
                <div class="email-input-container">
                  <input
                    type="text"
                    id="loginId"
                    v-model="loginForm.loginId"
                    placeholder="请输入邮箱或方块 ID"
                    autocapitalize="off"
                    autocorrect="off"
                    spellcheck="false"
                    autocomplete="username"
                    enterkeyhint="next"
                    :class="{ 'boh-invalid': emailInvalid }"
                    @input="handleEmailInput"
                    @focus="handleEmailFocus"
                    @focusin="handleMobileInputFocus"
                    required
                  />
                  <div v-if="showEmailSuffixes && emailSuffixes.length > 0" class="email-suffixes">
                    <button
                      v-for="suffix in emailSuffixes"
                      :key="suffix"
                      class="email-suffix-btn"
                      @click="addEmailSuffix(suffix)"
                    >
                      {{ suffix }}
                    </button>
                  </div>
                </div>
                <div class="boh-error-message">请输入有效的方块 ID 或邮箱地址</div>
              </div>

              <div class="boh-form-group">
                <label for="password">密码</label>
                <div class="boh-password-wrap">
                  <input
                    :type="showPassword ? 'text' : 'password'"
                    id="password"
                    v-model="loginForm.password"
                    placeholder="请输入你的密码"
                    autocomplete="current-password"
                    enterkeyhint="done"
                    :class="{ 'boh-invalid': passwordInvalid }"
                    @focus="handleMobileInputFocus"
                    required
                  />
                  <button type="button" class="boh-toggle-password" @click="togglePassword">
                    {{ showPassword ? '隐藏' : '显示' }}
                  </button>
                </div>
                <div class="boh-error-message">请输入密码</div>
              </div>

              <div v-if="altchaEnabled && shouldShowAltcha" class="login-altcha-wrap">
                <AltchaWidget
                  ref="altchaWidgetRef"
                  v-model="altchaPayload"
                  :challenge="altchaChallengeUrl"
                  :disabled="isSubmitting"
                  auto="off"
                  @statechange="handleAltchaStateChange"
                  @verified="handleAltchaVerified"
                  @expired="handleAltchaExpired"
                />
                <p class="altcha-status" :class="{ 'is-error': altchaError }">
                  {{ altchaError || altchaStatusMessage }}
                </p>
                <button
                  v-if="altchaError || altchaState === 'expired'"
                  type="button"
                  class="altcha-retry-btn"
                  :disabled="isSubmitting"
                  @click="retryAltcha"
                >
                  {{ isSubmitting ? '请稍候...' : '重新加载人机验证' }}
                </button>
              </div>

              <!-- Agreement Checkbox -->
              <div class="agreement-section">
                <label
                  class="agreement-checkbox"
                  @click="onCheckboxRowClick($event, 'agreedToTerms')"
                >
                  <GlassCheckbox
                    :checked="loginForm.agreedToTerms"
                    :theme="checkboxTheme"
                    label="我已阅读并同意用户协议和隐私政策"
                    @change="loginForm.agreedToTerms = $event"
                  />
                  <span class="agreement-text">
                    我已阅读并同意
                    <a href="#" class="agreement-link" @click.prevent="openAgreementModal('user')"
                      >用户协议</a
                    >
                    和
                    <a
                      href="#"
                      class="agreement-link"
                      @click.prevent="openAgreementModal('privacy')"
                      >隐私政策</a
                    >
                  </span>
                </label>
              </div>

              <div class="boh-form-links">
                <label class="boh-remember-me" @click="onCheckboxRowClick($event, 'rememberMe')">
                  <GlassCheckbox
                    :checked="loginForm.rememberMe"
                    :theme="checkboxTheme"
                    label="记住我"
                    @change="loginForm.rememberMe = $event"
                  />
                  <span>记住我</span>
                </label>
                <div class="boh-links-group">
                  <a
                    href="#"
                    :aria-disabled="forgotCooldownLeft > 0"
                    @click.prevent="handleForgotPassword"
                  >
                    {{ forgotCooldownLeft > 0 ? `${forgotCooldownLeft} 秒后可重试` : '忘记密码？' }}
                  </a>
                  <a href="#" @click.prevent="tokenPanelOpen = !tokenPanelOpen">令牌登录</a>
                  <!-- 与模态框那份对齐（2026-11-16）：此前只有弹窗里有「注册 BOH ID」，
                       独立登录页缺这一条 —— 两份模板已经漂移过一次，见文件头说明。 -->
                  <a href="/join" @click.prevent="handleRegister">注册 BOH 账户</a>
                </div>
              </div>

              <button type="submit" class="boh-login-btn" :disabled="loginButtonDisabled">
                {{ isSubmitting ? '登录中...' : '登录' }}
              </button>

              <button
                v-if="passkeySupported"
                type="button"
                class="boh-passkey-btn"
                :disabled="isPasskeySubmitting || isSubmitting"
                @click="handlePasskeyLogin"
              >
                <Fingerprint :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ isPasskeySubmitting ? '正在验证…' : '指纹 / 面容一键登录' }}</span>
              </button>
              <p v-if="passkeyError" class="boh-passkey-error">{{ passkeyError }}</p>
            </form>

            <TokenLoginPanel v-if="tokenPanelOpen" @success="handleTokenLoginSuccess" />

            <div class="login-footer">
              <p>还没有账号? <a href="/join" @click.prevent="handleRegister">立即注册</a></p>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- 协议弹窗：移入登录外壳内以保证本组件**单根**（它是 Teleport to body，DOM 位置不变）。
         2026-12-08：原先它是与登录外壳并列的第二根；多根 fragment 被 App 的 <Transition>
         包着会报「Component inside <Transition> renders non-element root node that cannot be animated」。 -->
    <AgreementModal
      :visible="showAgreementModal"
      :title="agreementModalTitle"
      @update:visible="(val) => (showAgreementModal = val)"
      @close="closeAgreementModal"
    >
      <div v-html="agreementModalContent"></div>
      <!-- 已通过 DOMPurify 消毒 -->
    </AgreementModal>
  </div>
</template>

<style scoped>
@import './style.scoped.css';
</style>
