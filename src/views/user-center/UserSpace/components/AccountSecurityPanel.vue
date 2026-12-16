<template>
  <!-- 账户安全面板（2026-10-26 内嵌化）
       原先是一个独立路由页（/user-space/account-security）自带宽页头与返回；
       现在作为设置页右栏的一个子页渲染（inline），页头/返回交给设置壳，本组件只画内容。
       2026-12-08 死分支清扫：独立页头 / 返回 / `?panel=` 监听已删 —— 该路由已在
       router/routes/compat.ts 改成 redirect；2026-12-10 起唯一形态就是设置右栏内嵌，
       `is-inline` 直接写死在根节点，不再留恒真的 prop 分支。 -->
  <div class="settings-page account-security-page is-inline">
    <div class="settings-page-container">
      <Transition name="security-panel" mode="out-in">
        <!-- 菜单 -->
        <div v-if="activePanel === 'menu'" key="menu" class="glass-settings">
          <GroupedSettingList :groups="securityGroups" @row-click="onSecurityRow" />
        </div>

        <!-- 更换邮箱 -->
        <div v-else-if="activePanel === 'email'" key="email" class="glass-settings">
          <section class="gs-group">
            <div class="gs-rows">
              <div class="gs-row is-static">
                <span class="gs-icon is-blue">
                  <Mail :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label">更换邮箱</span>
                  <span class="gs-desc">当前绑定：{{ currentEmail }}</span>
                </span>
              </div>
            </div>
          </section>

          <section class="gs-group">
            <div class="sec-form gs-card">
              <div class="gs-banner info">
                <Info :size="16" :stroke-width="2" aria-hidden="true" />
                <span
                  >为防止账号被盗，确认邮件会同时发送到当前邮箱和新邮箱：请先在当前邮箱完成确认，再到新邮箱确认，两边都完成后更换即生效。生效前旧邮箱仍可登录。</span
                >
              </div>

              <label class="gs-field-label" for="new-email">新邮箱</label>
              <div class="gs-input-wrap">
                <span class="gs-input-icon">
                  <Mail :size="15" :stroke-width="2" aria-hidden="true" />
                </span>
                <input
                  id="new-email"
                  v-model.trim="emailForm.newEmail"
                  type="email"
                  class="gs-input"
                  placeholder="请输入新邮箱地址"
                  autocomplete="email"
                  :disabled="isUpdatingEmail"
                />
              </div>

              <label class="gs-field-label" for="email-current-password">当前密码</label>
              <div class="gs-input-wrap">
                <span class="gs-input-icon">
                  <Lock :size="15" :stroke-width="2" aria-hidden="true" />
                </span>
                <input
                  id="email-current-password"
                  v-model="emailForm.currentPassword"
                  type="password"
                  class="gs-input"
                  placeholder="请输入当前账号密码"
                  autocomplete="current-password"
                  :disabled="isUpdatingEmail"
                />
              </div>

              <div v-if="emailUpdateError" class="gs-banner error">
                <AlertCircle :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ emailUpdateError }}</span>
              </div>
              <div v-if="emailUpdateSuccess" class="gs-banner success">
                <CheckCircle2 :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ emailUpdateSuccess }}</span>
              </div>

              <div class="gs-actions sec-actions">
                <button
                  class="gs-btn primary"
                  :disabled="isUpdatingEmail"
                  @click="submitEmailChange"
                >
                  {{ isUpdatingEmail ? '提交中...' : '发送确认邮件' }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- 修改密码 -->
        <div v-else-if="activePanel === 'password'" key="password" class="glass-settings">
          <section class="gs-group">
            <div class="gs-rows">
              <div class="gs-row is-static">
                <span class="gs-icon is-blue">
                  <KeyRound :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label">修改密码</span>
                  <span class="gs-desc">{{
                    tokenLoginActive
                      ? '检测到你通过一次性 token 登录，本次可直接设置新密码。'
                      : '为安全起见，请先输入当前密码，再设置一个新的登录密码。'
                  }}</span>
                </span>
              </div>
            </div>
          </section>

          <section class="gs-group">
            <div class="sec-form gs-card">
              <div v-if="tokenLoginActive" class="gs-banner info">
                <Info :size="16" :stroke-width="2" aria-hidden="true" />
                <span
                  >检测到你刚通过一次性 token 登录（15 分钟内），本次修改无需输入当前密码。</span
                >
              </div>

              <template v-if="!tokenLoginActive">
                <label class="gs-field-label" for="current-password">当前密码</label>
                <div class="gs-input-wrap">
                  <span class="gs-input-icon">
                    <Lock :size="15" :stroke-width="2" aria-hidden="true" />
                  </span>
                  <input
                    id="current-password"
                    v-model="passwordForm.currentPassword"
                    type="password"
                    class="gs-input"
                    placeholder="请输入当前密码"
                    autocomplete="current-password"
                    :disabled="isUpdatingPassword"
                  />
                </div>
              </template>

              <label class="gs-field-label" for="new-password">新密码</label>
              <div class="gs-input-wrap">
                <span class="gs-input-icon">
                  <KeyRound :size="15" :stroke-width="2" aria-hidden="true" />
                </span>
                <input
                  id="new-password"
                  v-model="passwordForm.newPassword"
                  type="password"
                  class="gs-input"
                  placeholder="请输入新密码"
                  autocomplete="new-password"
                  :disabled="isUpdatingPassword"
                />
              </div>

              <label class="gs-field-label" for="confirm-password">确认新密码</label>
              <div class="gs-input-wrap">
                <span class="gs-input-icon">
                  <ShieldCheck :size="15" :stroke-width="2" aria-hidden="true" />
                </span>
                <input
                  id="confirm-password"
                  v-model="passwordForm.confirmPassword"
                  type="password"
                  class="gs-input"
                  placeholder="请再次输入新密码"
                  autocomplete="new-password"
                  :disabled="isUpdatingPassword"
                />
              </div>

              <p class="gs-hint">
                <Info :size="13" :stroke-width="2" aria-hidden="true" />
                建议使用至少 {{ PASSWORD_MIN_LENGTH }} 位密码，并同时包含字母与数字。
              </p>

              <div v-if="passwordUpdateError" class="gs-banner error">
                <AlertCircle :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ passwordUpdateError }}</span>
              </div>
              <div v-if="passwordUpdateSuccess" class="gs-banner success">
                <CheckCircle2 :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ passwordUpdateSuccess }}</span>
              </div>

              <div class="gs-actions sec-actions">
                <button
                  class="gs-btn primary"
                  :disabled="isUpdatingPassword"
                  @click="submitPasswordChange"
                >
                  {{ isUpdatingPassword ? '修改中...' : '确认修改密码' }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- 通行密钥 -->
        <div v-else-if="activePanel === 'passkey'" key="passkey" class="glass-settings">
          <section class="gs-group">
            <div class="gs-rows">
              <div class="gs-row is-static">
                <span class="gs-icon is-blue">
                  <Fingerprint :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label">通行密钥</span>
                  <span class="gs-desc"
                    >绑定在这台设备上，登录时用指纹 / 面容代替密码。凭据不会离开设备。</span
                  >
                </span>
              </div>
            </div>
          </section>

          <section class="gs-group">
            <div class="gs-group-title">已注册的通行密钥</div>
            <div class="gs-rows">
              <div v-if="isLoadingPasskeys" class="gs-row is-static">
                <span class="gs-text"><span class="gs-desc">加载中...</span></span>
              </div>
              <div v-else-if="passkeyListError" class="gs-row is-static">
                <span class="gs-text"
                  ><span class="gs-desc">{{ passkeyListError }}</span></span
                >
              </div>
              <div v-else-if="passkeyList.length === 0" class="gs-row is-static">
                <span class="gs-text">
                  <span class="gs-label">还没有注册通行密钥</span>
                  <span class="gs-desc">点击下方按钮添加，之后登录本站可直接用指纹 / 面容</span>
                </span>
              </div>
              <div v-for="item in passkeyList" :key="item.id" class="gs-row is-static">
                <span class="gs-icon is-blue">
                  <Fingerprint :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label">{{ item.friendly_name || '本机设备' }}</span>
                  <span class="gs-desc">添加于 {{ formatPasskeyDate(item.created_at) }}</span>
                </span>
                <span class="gs-side">
                  <button
                    type="button"
                    class="gs-btn ghost"
                    :disabled="isDeletingPasskey"
                    @click="removePasskey(item)"
                  >
                    {{ pendingDeletePasskeyId === item.id ? '确认删除' : '删除' }}
                  </button>
                </span>
              </div>
            </div>
          </section>

          <div v-if="passkeyError" class="gs-banner error">
            <AlertCircle :size="16" :stroke-width="2" aria-hidden="true" />
            <span>{{ passkeyError }}</span>
          </div>
          <div v-if="passkeySuccess" class="gs-banner success">
            <CheckCircle2 :size="16" :stroke-width="2" aria-hidden="true" />
            <span>{{ passkeySuccess }}</span>
          </div>

          <section class="gs-group">
            <div class="gs-actions sec-actions is-card">
              <button class="gs-btn primary" :disabled="isRegisteringPasskey" @click="addPasskey">
                {{ isRegisteringPasskey ? '请在设备上完成验证…' : '添加通行密钥' }}
              </button>
            </div>
          </section>
        </div>

        <!-- 登录设备 -->
        <div v-else-if="activePanel === 'sessions'" key="sessions" class="glass-settings">
          <section class="gs-group">
            <div class="gs-group-title">已登录的设备</div>
            <div class="gs-rows">
              <div v-if="sessionsLoading" class="gs-row is-static">
                <span class="gs-text"><span class="gs-desc">加载中…</span></span>
              </div>
              <div v-else-if="!sessionsList.length" class="gs-row is-static">
                <span class="gs-text">
                  <span class="gs-desc">{{
                    sessionsError || '暂时读不到登录记录，稍后再试。'
                  }}</span>
                </span>
              </div>
              <div v-for="item in sessionsList" :key="item.sessionId" class="gs-row is-static">
                <span class="gs-icon is-blue">
                  <MonitorSmartphone :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label">{{ describeDeviceLabel(item.userAgent) }}</span>
                  <span class="gs-desc">{{ sessionTimeLabel(item) }}</span>
                </span>
                <span class="gs-side">
                  <span v-if="item.isCurrent" class="gs-value">本机</span>
                  <button
                    v-else
                    type="button"
                    class="gs-btn ghost"
                    :disabled="sessionsBusy"
                    @click="revokeSession(item)"
                  >
                    {{ pendingRevokeId === item.sessionId ? '确认下线' : '下线' }}
                  </button>
                </span>
              </div>
            </div>
          </section>

          <div v-if="sessionsError && sessionsList.length" class="gs-banner error">
            <AlertCircle :size="16" :stroke-width="2" aria-hidden="true" />
            <span>{{ sessionsError }}</span>
          </div>
          <div v-if="sessionsNotice" class="gs-banner success">
            <CheckCircle2 :size="16" :stroke-width="2" aria-hidden="true" />
            <span>{{ sessionsNotice }}</span>
          </div>

          <section class="gs-group">
            <div class="gs-actions sec-actions is-card">
              <button class="gs-btn primary" :disabled="sessionsBusy" @click="signOutOthers">
                {{ sessionsBusy ? '处理中…' : '退出其他所有设备' }}
              </button>
            </div>
          </section>
        </div>

        <!-- 注销账号 -->
        <div v-else key="delete" class="glass-settings">
          <section class="gs-group">
            <div class="gs-rows">
              <div class="gs-row is-static">
                <span class="gs-icon is-red">
                  <TriangleAlert :size="16" :stroke-width="2" aria-hidden="true" />
                </span>
                <span class="gs-text">
                  <span class="gs-label gs-label-danger">注销账号</span>
                  <span class="gs-desc"
                    >提交申请后进入 14
                    天冷静期，期间登录即可取消注销；到期未登录将永久删除账号。</span
                  >
                </span>
              </div>
            </div>
          </section>

          <section v-if="isPrivilegedAccount" class="gs-group">
            <div class="sec-form gs-card">
              <div class="gs-banner error">
                <ShieldCheck :size="16" :stroke-width="2" aria-hidden="true" />
                <span>
                  管理员/版主账号不能自助注销。请先在后台把权限移交给其他账号，或联系平台处理。
                </span>
              </div>
            </div>
          </section>

          <section v-if="!isPrivilegedAccount" class="gs-group">
            <div class="sec-form gs-card">
              <p class="sec-step-badge">账号注销 · 步骤 {{ deleteAccountStep }}/3</p>

              <template v-if="deleteAccountStep === 1">
                <ul class="sec-risk-list">
                  <li>提交申请后进入 14 天冷静期，期间任意一次登录即可取消注销。</li>
                  <li>
                    冷静期结束仍未登录，你的登录身份、个人资料、积分与订阅记录将被永久删除且无法恢复。
                  </li>
                  <li>你发布的帖子、评论、消息等内容可能会被删除或失效。</li>
                  <li>注销完成后，该邮箱 90 天内不能重新注册。</li>
                  <li>提交申请后，你会立即退出当前登录状态。</li>
                </ul>

                <p class="sec-export-hint">
                  建议先在「设置 → 导出我的数据」中打包下载你的数据副本，注销后将无法再导出。
                  <router-link
                    :to="{ path: '/user-space', query: { tab: 'settings', view: 'data-export' } }"
                    class="sec-export-link"
                    >前往导出</router-link
                  >
                </p>

                <label class="sec-check-row">
                  <input
                    v-model="deleteRiskAccepted"
                    type="checkbox"
                    :disabled="isDeletingAccount"
                  />
                  <span>我已阅读并理解以上风险</span>
                </label>
              </template>

              <template v-else-if="deleteAccountStep === 2">
                <p class="sec-help-text">
                  请输入确认口令 <strong>{{ DELETE_ACCOUNT_CONFIRM_TEXT }}</strong> 继续。
                </p>
                <div class="gs-input-wrap">
                  <span class="gs-input-icon">
                    <Keyboard :size="15" :stroke-width="2" aria-hidden="true" />
                  </span>
                  <input
                    v-model.trim="deleteConfirmKeyword"
                    type="text"
                    class="gs-input"
                    :placeholder="`请输入：${DELETE_ACCOUNT_CONFIRM_TEXT}`"
                    :disabled="isDeletingAccount"
                  />
                </div>
              </template>

              <template v-else>
                <p class="sec-help-text">
                  为了安全，请输入当前账号密码完成最终确认。提交后将进入 14
                  天冷静期，期间登录即可取消。
                </p>
                <p class="sec-account-line">当前账号：{{ currentEmail }}</p>
                <div class="gs-input-wrap">
                  <span class="gs-input-icon">
                    <Lock :size="15" :stroke-width="2" aria-hidden="true" />
                  </span>
                  <input
                    v-model="deletePassword"
                    type="password"
                    class="gs-input"
                    placeholder="请输入当前账号密码"
                    autocomplete="current-password"
                    :disabled="isDeletingAccount"
                  />
                </div>
              </template>

              <div v-if="deleteAccountError" class="gs-banner error">
                <AlertCircle :size="16" :stroke-width="2" aria-hidden="true" />
                <span>{{ deleteAccountError }}</span>
              </div>

              <div class="gs-actions sec-actions">
                <button
                  v-if="deleteAccountStep < 3"
                  class="gs-btn danger"
                  :disabled="isDeletingAccount"
                  @click="goDeleteAccountNextStep"
                >
                  {{ deleteAccountStep === 1 ? '继续' : '下一步' }}
                </button>
                <button
                  v-else
                  class="gs-btn danger"
                  :disabled="isDeletingAccount"
                  @click="confirmDeleteAccount"
                >
                  {{ isDeletingAccount ? '正在提交...' : '确认申请注销' }}
                </button>
              </div>
            </div>
          </section>
        </div>
      </Transition>
    </div>

    <CommonAlertModal
      v-model:visible="alertState.visible"
      :type="alertState.type"
      :title="alertState.title"
      :message="alertState.message"
    />
  </div>
</template>

<script setup>
import GroupedSettingList from '@/components/ui/GroupedSettingList.vue';
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { storeToRefs } from 'pinia';
import {
  AlertCircle,
  CheckCircle2,
  Fingerprint,
  Info,
  KeyRound,
  Keyboard,
  Lock,
  Mail,
  MonitorSmartphone,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-vue-next';
import CommonAlertModal from '@/components/CommonAlertModal.vue';
import { useAuthStore } from '@/stores/auth';
import { supabase } from '@/utils/supabase-client.js';
import { isRecentTokenLogin } from '@/utils/recovery-access.js';
import {
  isPasskeySupported,
  registerPasskey,
  listPasskeys,
  deletePasskey,
  toPasskeyRegisterMessage,
  updateUserEmail,
  signOutOtherDevices,
} from '@/utils/api/auth-api.js';
import { normalizeAccountSecurityPanel } from '@/config/account-security-panels.js';
import {
  PASSWORD_MIN_LENGTH,
  validateCurrentPassword,
  validatePassword,
} from '@/utils/auth-validation.js';
import { logger } from '@/utils/logger.js';
import { describeDeviceLabel } from '@/utils/device-label.js';
import { listMyLoginSessions, revokeMyLoginSession } from '@/utils/api/login-sessions-api.js';

const DELETE_ACCOUNT_CONFIRM_TEXT = '确认注销';

/**
 * 内嵌形态（2026-10-26）：设置页把它塞进右栏，页头与返回由设置壳负责，本组件只画面板内容。
 * initialPanel 由宿主给（email / password / passkey / sessions / delete），换值就地换屏。
 */
const props = defineProps({
  initialPanel: {
    type: String,
    default: '',
  },
});

// 事件契约保留（宿主 UserSpaceMain 仍监听 @back）：当前没有触发点 ——
// 内嵌形态的返回由设置壳负责，独立渲染形态已随路由 redirect 一并删除（2026-12-08）。
defineEmits(['back']);

const router = useRouter();
const authStore = useAuthStore();
const { isLoggedIn, userInfo } = storeToRefs(authStore);

const activePanel = ref('menu');

const passwordForm = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});
const isUpdatingPassword = ref(false);
const passwordUpdateError = ref('');
const passwordUpdateSuccess = ref('');

// 一次性 token 登录宽限窗（15 分钟内）：免当前密码直接改密。
// 判定依据是 access_token 的 amr claim（GoTrue 服务端签发、客户端不可伪造）；
// 不能用 localStorage 标志 —— 偷会话的攻击者也能写标志，这道检查防的正是这类人。
// 过窗后恢复要求当前密码，把「刚建好的 token 会话被偷」的爆炸半径压到最小。
const tokenLoginActive = ref(false);

const refreshTokenLoginState = async () => {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    tokenLoginActive.value = isRecentTokenLogin(session);
  } catch (error) {
    logger.warn('account-security', '读取会话判定 token 登录态失败:', error);
    tokenLoginActive.value = false;
  }
};

// ---- 通行密钥（Passkey / WebAuthn）管理 ----
// 能力检测通过才在菜单里出现；注册/列表/删除走 supabase-js 的 passkey API，
// 凭据私钥留在设备（iCloud 钥匙串 / Google 密码管理器 / 平台安全芯片），服务端只存公钥。
const passkeySupported = ref(false);
const passkeyList = ref([]);
const isLoadingPasskeys = ref(false);
const passkeyListError = ref('');
const isRegisteringPasskey = ref(false);
const isDeletingPasskey = ref(false);
const passkeyError = ref('');
const passkeySuccess = ref('');
const pendingDeletePasskeyId = ref('');
let pendingDeletePasskeyTimer = null;

const formatPasskeyDate = (value) => {
  try {
    return new Date(value).toLocaleDateString('zh-CN');
  } catch {
    return String(value || '');
  }
};

const refreshPasskeyList = async () => {
  isLoadingPasskeys.value = true;
  passkeyListError.value = '';
  try {
    const { data, error } = await listPasskeys();
    if (error) {
      passkeyListError.value = error.message || '通行密钥列表读取失败。';
      passkeyList.value = [];
    } else {
      passkeyList.value = Array.isArray(data) ? data : [];
    }
  } catch (error) {
    logger.warn('account-security', '通行密钥列表读取失败:', error);
    passkeyListError.value = '通行密钥列表读取失败，请稍后再试。';
  } finally {
    isLoadingPasskeys.value = false;
  }
};

/* ---------------- 登录设备（2026-11-16） ----------------
 *
 * 数据真源是 GoTrue 自己的 `auth.sessions`（每个会话本来就记录 user_agent /
 * created_at / updated_at），经两个 SECURITY DEFINER 函数暴露给当前用户
 * （见迁移 2026111601），**没有自建设备表** —— 自建等于同一件事两份真源。
 *
 * 边界（函数里已强制，UI 只是配合）：
 *   · 只能看 / 只能删自己的会话；
 *   · 不能删「当前会话」—— 那等价于退出登录，那条链路还要解绑推送、清本地 PII；
 *   · 列表已过滤 Edge Function 产生的 Deno 会话。
 */
const sessionsLoading = ref(false);
const sessionsBusy = ref(false);
const sessionsError = ref('');
const sessionsNotice = ref('');
const sessionsList = ref([]);
const pendingRevokeId = ref('');
let pendingRevokeTimer = null;

const formatSessionTime = (value) => {
  const time = Date.parse(String(value || ''));
  if (!Number.isFinite(time)) return '';
  return new Date(time).toLocaleString('zh-CN', { hour12: false });
};

/** 当前会话看「登录时间」，其他设备看「最近活跃」——这两个问题不是同一个。 */
const sessionTimeLabel = (item) => {
  const time = formatSessionTime(item?.isCurrent ? item?.createdAt : item?.lastActiveAt);
  const safe = time || '未知时间';
  return item?.isCurrent ? `本次登录于 ${safe}` : `最近活跃 ${safe}`;
};

const loadSessions = async () => {
  sessionsLoading.value = true;
  sessionsError.value = '';
  try {
    const { ok, data, error } = await listMyLoginSessions();
    if (!ok) {
      sessionsError.value = error?.message || '登录设备读取失败，请稍后再试。';
      sessionsList.value = [];
      return;
    }
    sessionsList.value = data;
  } catch (error) {
    logger.warn('account-security', '登录设备读取失败:', error);
    sessionsError.value = '登录设备读取失败，请稍后再试。';
    sessionsList.value = [];
  } finally {
    sessionsLoading.value = false;
  }
};

const openSessionsPanel = () => {
  sessionsError.value = '';
  sessionsNotice.value = '';
  pendingRevokeId.value = '';
  activePanel.value = 'sessions';
  void loadSessions();
};

// 两次点击确认（与「删除通行密钥」同一手感）：下线会立刻让那台设备掉线，不能一点就走。
const revokeSession = async (item) => {
  if (!item || item.isCurrent || sessionsBusy.value) return;

  if (pendingRevokeId.value !== item.sessionId) {
    pendingRevokeId.value = item.sessionId;
    if (pendingRevokeTimer) window.clearTimeout(pendingRevokeTimer);
    pendingRevokeTimer = window.setTimeout(() => {
      pendingRevokeId.value = '';
      pendingRevokeTimer = null;
    }, 4000);
    return;
  }

  pendingRevokeId.value = '';
  if (pendingRevokeTimer) {
    window.clearTimeout(pendingRevokeTimer);
    pendingRevokeTimer = null;
  }

  sessionsBusy.value = true;
  sessionsError.value = '';
  sessionsNotice.value = '';
  try {
    const { ok, error, data } = await revokeMyLoginSession(item.sessionId);
    if (!ok) {
      sessionsError.value = error?.message || '下线失败，请稍后再试。';
      // 已经不在线（另一处先动手了）：刷一次列表，让界面回到真实状态
      if (String(data?.code || '') === 'NOT_FOUND') await loadSessions();
      return;
    }
    sessionsNotice.value = '该设备已下线。';
    await loadSessions();
  } catch (error) {
    logger.warn('account-security', '下线登录失败:', error);
    sessionsError.value = '下线失败，请稍后再试。';
  } finally {
    sessionsBusy.value = false;
  }
};

const signOutOthers = async () => {
  if (sessionsBusy.value) return;
  sessionsBusy.value = true;
  sessionsError.value = '';
  sessionsNotice.value = '';
  try {
    const { ok, error } = await signOutOtherDevices();
    if (!ok) {
      sessionsError.value = error?.message || '操作失败，请稍后再试。';
      return;
    }
    sessionsNotice.value = '其他设备上的登录已失效，这台设备不受影响。';
    await loadSessions();
  } catch (error) {
    logger.warn('account-security', '退出其他设备失败:', error);
    sessionsError.value = '操作失败，请稍后再试。';
  } finally {
    sessionsBusy.value = false;
  }
};

const openPasskeyPanel = () => {
  passkeyError.value = '';
  passkeySuccess.value = '';
  pendingDeletePasskeyId.value = '';
  activePanel.value = 'passkey';
  void refreshPasskeyList();
};

const addPasskey = async () => {
  if (isRegisteringPasskey.value) return;
  isRegisteringPasskey.value = true;
  passkeyError.value = '';
  passkeySuccess.value = '';
  try {
    const { error } = await registerPasskey();
    if (error) {
      passkeyError.value = toPasskeyRegisterMessage(error);
    } else {
      passkeySuccess.value = '通行密钥已添加，下次登录可直接使用指纹 / 面容。';
      await refreshPasskeyList();
    }
  } catch (error) {
    logger.warn('account-security', '通行密钥注册失败:', error);
    passkeyError.value = '通行密钥注册失败，请稍后再试。';
  } finally {
    isRegisteringPasskey.value = false;
  }
};

// 删除是破坏性操作但影响小（可重新注册）：两次点击确认，3 秒内不确认自动复位。
const removePasskey = async (item) => {
  if (isDeletingPasskey.value) return;
  if (pendingDeletePasskeyId.value !== item.id) {
    pendingDeletePasskeyId.value = item.id;
    if (pendingDeletePasskeyTimer) window.clearTimeout(pendingDeletePasskeyTimer);
    pendingDeletePasskeyTimer = window.setTimeout(() => {
      pendingDeletePasskeyId.value = '';
      pendingDeletePasskeyTimer = null;
    }, 3000);
    return;
  }

  isDeletingPasskey.value = true;
  passkeyError.value = '';
  passkeySuccess.value = '';
  pendingDeletePasskeyId.value = '';
  if (pendingDeletePasskeyTimer) {
    window.clearTimeout(pendingDeletePasskeyTimer);
    pendingDeletePasskeyTimer = null;
  }
  try {
    const { error } = await deletePasskey(item.id);
    if (error) {
      passkeyError.value = error.message || '删除失败，请稍后再试。';
    } else {
      passkeySuccess.value = '通行密钥已删除。';
      await refreshPasskeyList();
    }
  } catch (error) {
    logger.warn('account-security', '通行密钥删除失败:', error);
    passkeyError.value = '删除失败，请稍后再试。';
  } finally {
    isDeletingPasskey.value = false;
  }
};

const deleteAccountStep = ref(1);
const deleteRiskAccepted = ref(false);
const deleteConfirmKeyword = ref('');
const deletePassword = ref('');
const deleteAccountError = ref('');
const isDeletingAccount = ref(false);

const alertState = reactive({
  visible: false,
  type: 'success',
  title: '',
  message: '',
});

const currentEmail = computed(() => userInfo.value?.email || '未读取到邮箱');
const emailValue = computed(() => userInfo.value?.email || '未绑定');
/** 管理员/版主禁止自助注销（服务端 RPC 同样有闸门，这里只负责提前说清楚） */
const isPrivilegedAccount = computed(() =>
  ['admin', 'moderator', 'superadmin'].includes(String(userInfo.value?.role || 'user').trim()),
);

const showAlert = (type, title, message) => {
  alertState.type = type;
  alertState.title = title;
  alertState.message = message;
  alertState.visible = true;
};

const isBusy = () => isDeletingAccount.value || isUpdatingPassword.value || isUpdatingEmail.value;

/* 2026-11-10：表单底部那颗「返回」已删 —— 顶部返回条是唯一返回入口，
   同屏两个返回按钮既重复又让人犹豫点哪个（用户口径「底部返回按钮没必要」）。 */

const openPanelById = (panel) => {
  if (panel === 'email') openChangeEmailPanel();
  else if (panel === 'password') openChangePasswordPanel();
  else if (panel === 'passkey') openPasskeyPanel();
  else if (panel === 'sessions') openSessionsPanel();
  else if (panel === 'delete') openDeleteAccountPanel();
  else activePanel.value = 'menu';
};

const resetPasswordForm = () => {
  passwordForm.currentPassword = '';
  passwordForm.newPassword = '';
  passwordForm.confirmPassword = '';
  passwordUpdateError.value = '';
  passwordUpdateSuccess.value = '';
  isUpdatingPassword.value = false;
};

const openChangePasswordPanel = () => {
  resetPasswordForm();
  activePanel.value = 'password';
  void refreshTokenLoginState();
};

// ---- 更换邮箱（双重确认：新旧邮箱各收一封确认邮件） ----
const emailForm = reactive({
  newEmail: '',
  currentPassword: '',
});
const isUpdatingEmail = ref(false);
const emailUpdateError = ref('');
const emailUpdateSuccess = ref('');

const resetEmailForm = () => {
  emailForm.newEmail = '';
  emailForm.currentPassword = '';
  emailUpdateError.value = '';
  emailUpdateSuccess.value = '';
  isUpdatingEmail.value = false;
};

const openChangeEmailPanel = () => {
  resetEmailForm();
  activePanel.value = 'email';
};

const submitEmailChange = async () => {
  emailUpdateError.value = '';
  emailUpdateSuccess.value = '';

  isUpdatingEmail.value = true;
  try {
    const result = await updateUserEmail(emailForm.newEmail, emailForm.currentPassword);

    if (!result?.ok) {
      emailUpdateError.value = result?.error?.message || '更换邮箱失败，请稍后重试。';
      return;
    }

    if (result.changed) {
      // 直接生效（仅 autoconfirm=true 时出现，当前配置不会走到）
      emailUpdateSuccess.value = '邮箱已更新，下次登录请使用新邮箱。';
      emailForm.newEmail = '';
      emailForm.currentPassword = '';
      return;
    }

    emailUpdateSuccess.value = `确认邮件已发送到 ${result.pendingEmail} 和当前邮箱：请先在当前邮箱完成确认，再到新邮箱确认，两边都完成后新邮箱即可登录。生效前旧邮箱仍可登录。`;
    emailForm.currentPassword = '';
  } catch (error) {
    emailUpdateError.value = error?.message || '更换邮箱失败，请稍后再试。';
  } finally {
    isUpdatingEmail.value = false;
  }
};

const securityGroups = computed(() => [
  {
    key: 'asp-account',
    title: '账户',
    rows: [
      {
        key: 'email',
        icon: Mail,
        iconTone: 'blue',
        label: '绑定邮箱',
        desc: '用于登录与找回密码，点击更换',
        value: emailValue.value,
      },
    ],
  },
  {
    key: 'asp-security',
    title: '安全',
    rows: [
      {
        key: 'password',
        icon: KeyRound,
        iconTone: 'blue',
        label: '修改密码',
        desc: '输入当前密码并设置新密码，更新登录凭证',
      },
      ...(passkeySupported.value
        ? [
            {
              key: 'passkey',
              icon: Fingerprint,
              iconTone: 'blue',
              label: '通行密钥',
              desc: '用指纹 / 面容在本设备上快速登录，免输密码',
            },
          ]
        : []),
      {
        key: 'sessions',
        icon: MonitorSmartphone,
        iconTone: 'blue',
        label: '登录设备',
        desc: '查看已登录的设备，逐台下线或一次清掉其他设备',
      },
      {
        key: 'delete',
        icon: TriangleAlert,
        iconTone: 'red',
        label: '注销账号',
        desc: '高风险操作，申请注销后 14 天内登录可取消',
        danger: true,
      },
    ],
  },
]);

const onSecurityRow = (row) => {
  const open = {
    email: openChangeEmailPanel,
    password: openChangePasswordPanel,
    passkey: openPasskeyPanel,
    sessions: openSessionsPanel,
    delete: openDeleteAccountPanel,
  }[row.key];
  open?.();
};

const openDeleteAccountPanel = () => {
  resetDeleteAccountState();
  activePanel.value = 'delete';
};

const validateNewPassword = () => {
  const currentPassword = String(passwordForm.currentPassword || '');
  const newPassword = String(passwordForm.newPassword || '');
  const confirmPassword = String(passwordForm.confirmPassword || '');

  // token 登录宽限窗内：用户不知道当前密码（正因如此才有代发 token），跳过其校验；
  // 「新旧密码相同」的比对也只对知道当前密码的人有意义。
  if (!tokenLoginActive.value) {
    const currentPasswordMessage = validateCurrentPassword(currentPassword);
    if (currentPasswordMessage) {
      return `${currentPasswordMessage}。`;
    }
  }
  // 长度下限走全站唯一真源（原先这里硬编码 8，和注册/重置各写各的）
  const newPasswordMessage = validatePassword(newPassword);
  if (newPasswordMessage) {
    return `${newPasswordMessage}。`;
  }
  if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return '新密码需同时包含字母和数字。';
  }
  if (newPassword !== confirmPassword) {
    return '两次输入的新密码不一致。';
  }
  if (!tokenLoginActive.value && newPassword === currentPassword) {
    return '新密码不能与当前密码相同。';
  }
  return '';
};

const submitPasswordChange = async () => {
  passwordUpdateError.value = '';
  passwordUpdateSuccess.value = '';

  const validationMessage = validateNewPassword();
  if (validationMessage) {
    passwordUpdateError.value = validationMessage;
    return;
  }

  isUpdatingPassword.value = true;
  try {
    // token 登录宽限窗内不带当前密码（服务端 updatePassword 支持无 current 分支，
    // 与 /reset-password 既有找回流程同一代码路径）。
    const result = tokenLoginActive.value
      ? await authStore.updatePassword(passwordForm.newPassword)
      : await authStore.updatePassword(passwordForm.newPassword, passwordForm.currentPassword);

    if (!result?.success) {
      passwordUpdateError.value = result?.message || '密码修改失败，请稍后重试。';
      return;
    }

    passwordUpdateSuccess.value = '密码修改成功，下次登录请使用新密码。';
    passwordForm.currentPassword = '';
    passwordForm.newPassword = '';
    passwordForm.confirmPassword = '';
  } catch (error) {
    passwordUpdateError.value = error?.message || '密码修改失败，请稍后再试。';
  } finally {
    isUpdatingPassword.value = false;
  }
};

const resetDeleteAccountState = () => {
  deleteAccountStep.value = 1;
  deleteRiskAccepted.value = false;
  deleteConfirmKeyword.value = '';
  deletePassword.value = '';
  deleteAccountError.value = '';
  isDeletingAccount.value = false;
};

const goDeleteAccountNextStep = () => {
  deleteAccountError.value = '';

  if (deleteAccountStep.value === 1) {
    if (!deleteRiskAccepted.value) {
      deleteAccountError.value = '请先勾选"我已阅读并理解以上风险"。';
      return;
    }
    deleteAccountStep.value = 2;
    return;
  }

  if (String(deleteConfirmKeyword.value || '').trim() !== DELETE_ACCOUNT_CONFIRM_TEXT) {
    deleteAccountError.value = `请输入"${DELETE_ACCOUNT_CONFIRM_TEXT}"后继续。`;
    return;
  }

  deleteAccountStep.value = 3;
};

const confirmDeleteAccount = async () => {
  deleteAccountError.value = '';

  if (String(deleteConfirmKeyword.value || '').trim() !== DELETE_ACCOUNT_CONFIRM_TEXT) {
    deleteAccountError.value = `请输入"${DELETE_ACCOUNT_CONFIRM_TEXT}"后再确认注销。`;
    deleteAccountStep.value = 2;
    return;
  }

  const safePassword = String(deletePassword.value || '');
  const deletePasswordMessage = validateCurrentPassword(safePassword);
  if (deletePasswordMessage) {
    deleteAccountError.value = `${deletePasswordMessage}。`;
    return;
  }

  isDeletingAccount.value = true;
  try {
    const result = await authStore.requestAccountDeletion(safePassword);
    if (!result?.success) {
      deleteAccountError.value = result?.message || '提交注销申请失败，请稍后重试。';
      return;
    }

    resetDeleteAccountState();
    const scheduledAt = result?.scheduledAt ? new Date(result.scheduledAt) : null;
    const scheduledLabel =
      scheduledAt && !Number.isNaN(scheduledAt.getTime())
        ? scheduledAt.toLocaleDateString('zh-CN')
        : '14 天后';
    showAlert(
      'success',
      '注销申请已提交',
      `账号将在 ${scheduledLabel} 起被永久删除。期间登录即可取消；注销完成后该邮箱 90 天内不能重新注册。`,
    );
    setTimeout(() => {
      router.push('/');
    }, 400);
  } catch (error) {
    logger.error('account-security', '注销申请提交失败:', error);
    deleteAccountError.value = error?.message || '提交注销申请失败，请稍后再试。';
  } finally {
    isDeletingAccount.value = false;
  }
};

/** 面板 id 白名单归一（脏值一律回菜单，别把未知值塞进 activePanel） */
const normalizePanelId = (value) => normalizeAccountSecurityPanel(value);

/** 落到具体面板（onMounted 与下方 initialPanel watch 两个入口共用） */
const applyEntryPanel = (rawPanel) => {
  openPanelById(normalizePanelId(rawPanel));
};

onMounted(async () => {
  if (!isLoggedIn.value) {
    authStore.showLoginModal = true;
    return;
  }

  void isPasskeySupported().then((supported) => {
    passkeySupported.value = supported;
  });

  activePanel.value = 'menu';
  resetPasswordForm();
  resetEmailForm();
  resetDeleteAccountState();
  applyEntryPanel(props.initialPanel);
});

onUnmounted(() => {
  // 「确认下线」的 4s 自动复位计时器必须随组件销毁清掉，
  // 否则面板关掉后它还会去改一个已卸载的 ref（Vue 警告 + 状态泄漏）。
  if (pendingRevokeTimer) window.clearTimeout(pendingRevokeTimer);
  pendingRevokeTimer = null;
});

// 内嵌：宿主换 initialPanel（设置页连点两行）时实例被复用，不重挂载也要换屏
watch(
  () => props.initialPanel,
  (panel) => {
    if (!isLoggedIn.value) return;
    if (activePanel.value !== 'menu' && isBusy()) return;
    applyEntryPanel(panel);
  },
);
</script>

<style scoped>
.account-security-page .settings-page-container {
  padding-bottom: 60px;
}

/* 内嵌形态（2026-10-26）：右栏里没有自己的页头，也不该带「独立页壳」的东西 ——
   `.settings-page` 的 100dvh 高度 + 灰蓝渐变背景会把右栏染成一块大玻璃板，
   680px 居中容器又让表单比相邻分组卡片窄一截。这两样在内嵌时全部清掉。 */
.account-security-page.is-inline {
  min-height: 0;
  background: transparent;
  /* 对齐三兄弟（DataExport/DataPrivacy 经 .profile-subpage-shell 拿到的入场，
     2026-11-04 硬切审计 P1-6）：只摘动画，不挂 shell 类（它的 flex/gap/padding
     是另一套布局，挂上会破本组件样式）。keyframes 真源 profile-base.css。 */
  animation: userspace-subpage-in 260ms var(--ease-out) both;
}

.account-security-page.is-inline .settings-page-container {
  max-width: none;
  padding: 0;
}

/* ---------- 表单块 ---------- */
.sec-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 18px 16px;
}

.sec-actions {
  margin-top: 6px;
}

/* 独立成卡的纯按钮区（通行密钥「添加」）：没有表单字段，也要落在同一张卡上 */
.sec-actions.is-card {
  padding: 14px 16px;
}

.sec-actions .gs-btn {
  flex: 1;
}

/* ---------- 注销流程 ---------- */
.sec-step-badge {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  margin: 0 0 2px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 59, 48, 0.1);
  color: #ff3b30;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.sec-risk-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 12px 14px 12px 32px;
  border-radius: 12px;
  background: rgba(255, 59, 48, 0.05);
  border: 1px solid rgba(255, 59, 48, 0.12);
}

.sec-risk-list li {
  font-size: 13px;
  line-height: 1.55;
  color: var(--liquid-text-secondary, #6e6e73);
  list-style: disc;
}

.sec-export-hint {
  margin: 0;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--liquid-text-secondary, #6e6e73);
  background: rgba(0, 113, 227, 0.06);
  border: 1px solid rgba(0, 113, 227, 0.12);
}

.sec-export-link {
  color: var(--boh-accent);
  font-weight: 600;
  text-decoration: none;
  margin-left: 4px;
}

.sec-export-link:hover {
  text-decoration: underline;
}

.sec-check-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--liquid-text-primary, #1d1d1f);
  cursor: pointer;
}

.sec-check-row input {
  width: 16px;
  height: 16px;
  accent-color: #ff3b30;
}

.sec-help-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--liquid-text-secondary, #6e6e73);
}

.sec-help-text strong {
  color: var(--boh-accent);
  font-weight: 700;
}

.sec-account-line {
  margin: 0;
  font-size: 12px;
  color: var(--liquid-text-tertiary, #8b9098);
  word-break: break-all;
}

/* ---------- 面板切换动画 ---------- */
.security-panel-enter-active,
.security-panel-leave-active {
  transition:
    opacity 200ms var(--ease-out, ease-out),
    transform 200ms var(--ease-out, ease-out);
}

.security-panel-enter-from,
.security-panel-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

/* ---------- 暗色补充 ---------- */
[data-theme='dark'] .sec-step-badge {
  background: rgba(255, 105, 97, 0.14);
  color: #ff6961;
}

[data-theme='dark'] .sec-check-row {
  color: #f4f6f8;
}

[data-theme='dark'] .sec-help-text {
  color: #a7afba;
}

[data-theme='dark'] .sec-account-line {
  color: #8b9098;
}

[data-theme='dark'] .sec-risk-list li {
  color: #a7afba;
}

[data-theme='dark'] .sec-export-hint {
  color: #a7afba;
}

[data-theme='dark'] .sec-risk-list {
  background: rgba(255, 105, 97, 0.08);
  border-color: rgba(255, 105, 97, 0.16);
}

[data-theme='dark'] .sec-export-hint {
  background: rgba(41, 151, 255, 0.08);
  border-color: rgba(41, 151, 255, 0.14);
}

[data-theme='dark'] .sec-export-link,
[data-theme='dark'] .sec-help-text strong {
  color: #2997ff;
}

/* ---------- 手机横屏 ---------- */
@media (orientation: landscape) and (max-height: 520px) {
  .sec-form {
    padding: 10px 16px 12px;
    gap: 8px;
  }
}
</style>
