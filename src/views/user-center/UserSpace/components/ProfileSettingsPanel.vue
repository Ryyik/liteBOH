<template>
  <div
    key="profile-settings"
    class="profile-subpage-shell"
    :class="{ 'is-immersive': immersiveSubpage }"
    :style="shellStyle"
  >
    <!-- 页头（2026-11-10 层级定稿：一级组 → 二级组页 → 三级表单）：
         一级首页才有「设置」标题 + 大返回 + 搜索；往下每一层只有一个返回条。 -->
    <!-- 页头只在一级首页出现（2026-11-10 用户口径）：二级 / 三级页不显示「设置」标题、
         大返回与搜索 —— 子页的返回交给它们自己的返回条（.gs-inline-bar）。 -->
    <!-- 页头**不做高度动画**（2026-11-26 实测修正）：
         2026-11-10 曾用 `<Transition name="gs-header-collapse">` 让高度/透明度一起过渡，
         想消除「点进二级页整页上跳」。逐帧实测（390×844，rAF 采样）发现那套从来没生效过，
         而且反而制造了用户这次报的「卡一下再上移」：

           t≈0ms    点组行 → gs-main 顶部 250 → 178px（搜索框 v-if 卸载，**瞬间** -72px）
           t=15ms   页头拿到 gs-header-collapse-leave-*，但 height **恒 72px 不动**
                    （它自己的 `min-height: 72px` 把 max-height 动画完全压住），
                    而 leave-from 的 max-height: 130px 又比真实高度多 58px
                    ⇒ 前约 130ms 完全没变化，这就是「卡一下」
           t=15→264ms 只剩 padding-top 78→0 在走，内容缓慢上移 78px
           t≈264ms  页头终于卸载，gs-main 顶部 158 → 70px，**再瞬间跳 88px**

         即：一次点击 = 两个瞬跳夹着一段空转 + 一段慢移。任何「让高度过渡更平滑」的
         写法都改不掉本质 —— 塌陷动画本身就是用户说的「选项上移到顶部」。
         正确做法照 iOS push：**布局同帧一步到位，只留横向滑入**（见下方 gsPaneForward）。
         ⇒ 这里直接 v-if，不要加回 Transition；padding-top 的过渡也一并删掉。 -->
    <UserCenterPageHeader
      v-if="isHome"
      title="设置"
      max-width="1200px"
      :show-back="showBack"
      @back="handleBack"
    />

    <div class="profile-subpage-body">
      <HomeCatMascot
        v-if="isHomeCatActive"
        class="settings-page-cat"
        pool="background"
        seed="settings-page"
        size="lg"
        decorative
      />

      <div ref="panelRootRef" class="glass-settings" :class="{ 'is-two-pane': twoPane }">
        <!-- 左栏：桌面 = 一级组目录（与手机首页同源，都是 GROUPS）；
             手机 = 只在首页出现搜索框（二级 / 三级页不带搜索，见下方 isHome）。 -->
        <div v-if="twoPane || isHome" class="gs-aside">
          <div v-if="isHome" class="gs-search" role="search">
            <BohField
              v-model="searchQuery"
              preserve
              class="gs-search-input"
              aria-label="搜索设置"
              inputmode="search"
              enterkeyhint="search"
              autocomplete="off"
              placeholder="搜索设置"
            >
              <template #icon><Search :size="16" :stroke-width="2" aria-hidden="true" /></template>
              <template v-if="searchQuery" #action>
                <button
                  type="button"
                  class="gs-search-clear"
                  aria-label="清除搜索"
                  @click="searchQuery = ''"
                >
                  <X :size="15" :stroke-width="2.4" aria-hidden="true" />
                </button>
              </template>
            </BohField>
          </div>

          <nav v-if="twoPane" class="gs-nav" aria-label="设置目录">
            <!-- 账户行：头像 + 昵称 + 邮箱，点它右栏回到「概览」（身份卡） -->
            <button
              type="button"
              class="gs-nav-account"
              :class="{ active: !railActiveId }"
              :aria-current="!railActiveId ? 'page' : undefined"
              @click="showOverview"
            >
              <FramedAvatar
                class="gs-nav-avatar"
                :src="avatarUrl"
                :initial="avatarInitial"
                :size="34"
                :frame-url="frameUrl"
                :frame-scale="frameScale"
              />
              <span class="gs-nav-text">
                <span class="gs-nav-name">{{ username || '未设置昵称' }}</span>
                <span class="gs-nav-sub">{{ userEmail || '未绑定邮箱' }}</span>
              </span>
            </button>

            <button
              v-for="entry in groupEntries"
              :key="entry.id"
              type="button"
              class="gs-nav-item"
              :class="{ active: railActiveId === entry.id }"
              :aria-current="railActiveId === entry.id ? 'page' : undefined"
              @click="onRowClick(entry)"
            >
              <component :is="entry.icon" :size="17" :stroke-width="1.9" aria-hidden="true" />
              <span class="gs-nav-label">{{ entry.label }}</span>
            </button>

            <div class="gs-nav-sep" aria-hidden="true"></div>
            <button type="button" class="gs-nav-item is-danger" @click="onRowClick(logoutEntry)">
              <LogOut :size="16" :stroke-width="1.9" aria-hidden="true" />
              <span class="gs-nav-label">退出登录</span>
            </button>
          </nav>
        </div>

        <div class="gs-main" :class="'is-direction-' + paneDirection">
          <!-- ①「个人信息」就地展开（宿主经 #inline-edit 插槽塞进来，左栏不动） -->
          <template v-if="editOpen && !isSearching">
            <slot name="inline-edit"></slot>
          </template>

          <!-- ② 右栏子页：导出 / 数据与隐私 / 账户安全表单（宿主经 #inline-panel 塞进来） -->
          <template v-else-if="inlinePanel">
            <SettingsSubpageHeader :title="inlinePanelTitle" @back="$emit('close-panel')" />
            <slot name="inline-panel"></slot>
          </template>

          <!-- ③ 列表 / 详情。左侧内容全部由 catalog 驱动，行样式只有这一处。 -->
          <template v-else>
            <!-- 二级页（如「密码与通行密钥」）与开关详情共用同一条返回条 -->
            <SettingsSubpageHeader
              v-if="activeEntry"
              :title="activeEntry.label"
              @back="showOverview"
            />

            <!-- 身份卡：桌面「概览」保留居中大头像（右栏没有组行列表可收，它是唯一内容）；
                 手机首页降级为下方「账户」卡片的首行（2026-11-24 B 层）。 -->
            <section
              v-if="!activeEntry && !isPortraitHome"
              class="gs-identity"
              aria-label="个人账户"
            >
              <div class="gs-id-hero">
                <button
                  type="button"
                  class="gs-id-avatar"
                  :aria-label="`更换头像（当前头像框：${frameDisplayName}）`"
                  @click="$emit('change-avatar')"
                >
                  <FramedAvatar
                    :src="avatarUrl"
                    :initial="avatarInitial"
                    :size="96"
                    :frame-url="frameUrl"
                    :frame-scale="frameScale"
                  />
                  <span class="gs-id-camera" aria-hidden="true">
                    <Camera :size="13" :stroke-width="2.6" />
                  </span>
                </button>
                <h2 class="gs-id-name">{{ username || '未设置昵称' }}</h2>
                <p v-if="bio" class="gs-id-bio">{{ bio }}</p>
                <button
                  v-if="userEmail"
                  type="button"
                  class="gs-id-sub gs-id-email"
                  :aria-label="`复制邮箱 ${userEmail}`"
                  :title="emailCopied ? '已复制' : '点击复制邮箱'"
                  @click="copyEmail"
                >
                  <span class="gs-id-email-text">{{ emailCopied ? '已复制' : userEmail }}</span>
                  <Check v-if="emailCopied" :size="12" :stroke-width="2.6" aria-hidden="true" />
                  <Copy v-else :size="12" :stroke-width="2" aria-hidden="true" />
                </button>
                <p v-else class="gs-id-sub">未绑定邮箱</p>
              </div>
            </section>

            <!-- 手机首页：账户降级为第一张卡的首行（2026-11-24 B 层，照 GPT 骨架）
                 ⚠️ 行里装的是「我是谁」而不是一条设置，所以它 click 直接开「个人信息」编辑，
                    头像自身仍是独立按钮（换头像），不整行都当换头像 —— 那会让想改昵称的人踩空。
                 ⚠️ 昵称/邮箱的复制动作没有消失：行尾显示昵称，下方保留邮箱复制（见 .gs-acct-mail）。 -->
            <section v-if="isPortraitHome" class="gs-group gs-acct" aria-label="个人账户">
              <div class="gs-rows">
                <button
                  type="button"
                  class="gs-row is-single-line gs-acct-row"
                  :aria-label="`账户：${username || '未设置昵称'}，打开个人信息`"
                  @click="emit('open-edit-profile')"
                >
                  <span class="gs-icon gs-acct-avatar">
                    <FramedAvatar
                      :src="avatarUrl"
                      :initial="avatarInitial"
                      :size="26"
                      :frame-url="frameUrl"
                      :frame-scale="frameScale"
                    />
                  </span>
                  <span class="gs-text">
                    <span class="gs-label">账户</span>
                  </span>
                  <span class="gs-side">
                    <span class="gs-value">{{ username || '未设置昵称' }}</span>
                    <ChevronRight
                      class="gs-chevron"
                      :size="16"
                      :stroke-width="2"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              </div>
              <p class="gs-acct-mail">
                <button
                  v-if="userEmail"
                  type="button"
                  class="gs-acct-mail-btn"
                  :aria-label="`复制邮箱 ${userEmail}`"
                  :title="emailCopied ? '已复制' : '点击复制邮箱'"
                  @click="copyEmail"
                >
                  {{ emailCopied ? '已复制' : userEmail }}
                  <Check v-if="emailCopied" :size="11" :stroke-width="2.6" aria-hidden="true" />
                  <Copy v-else :size="11" :stroke-width="2" aria-hidden="true" />
                </button>
                <span v-else>未绑定邮箱</span>
              </p>
            </section>

            <!-- 分组列表（首页 / 二级页 / 搜索结果共用同一段行渲染） -->
            <!-- 分组列表（首页 / 二级页 / 搜索结果共用同一段行渲染）
                 2026-11-24 C 层：行内只留一个标题，说明文字移到**卡片下方**的脚注
                 （GPT 的做法：`选择打开 ChatGPT 时的起始页面。` 在卡外，13px 灰字）。
                 ⚠️ desc 数据仍保留在每条 entry 上，只是不再渲染进行内：
                    搜索是按 [label, desc, group, keywords] 拼串匹配的（见 searchResults），
                    删数据会让「搜『通行密钥』『导出』」整条路径失效。 -->
            <section
              v-for="group in renderedGroups"
              :key="group.id"
              class="gs-group"
              :class="{ 'gs-danger': group.danger }"
            >
              <div v-if="group.label" class="gs-group-title">{{ group.label }}</div>
              <div class="gs-rows">
                <template v-for="item in group.rows" :key="item.uid">
                  <p v-if="item.note" class="gs-mail-example">{{ item.note }}</p>
                  <!-- 开关行不能用 <button> 包：里面就是开关本身，button 套 button 是非法
                       HTML（解析树会被改写，点一次切两次的老坑）。所以按 kind 选标签：
                       开关行 = <div>（点行仍切换，键盘靠开关自己），其余行维持 <button>。 -->
                  <component
                    :is="item.kind === 'toggle' ? 'div' : 'button'"
                    v-else
                    :type="item.kind === 'toggle' ? undefined : 'button'"
                    class="gs-row is-single-line"
                    :class="{
                      'is-static': item.static,
                      'gs-mail-freq-option': item.option,
                    }"
                    :aria-describedby="
                      item.desc && !item.static ? `gs-desc-${item.uid}` : undefined
                    "
                    @click="onRowClick(item)"
                  >
                    <span class="gs-icon" :class="item.iconClass">
                      <component :is="item.icon" :size="16" :stroke-width="2" aria-hidden="true" />
                    </span>
                    <span class="gs-text">
                      <span class="gs-label" :class="{ 'gs-label-danger': item.danger }">{{
                        item.label
                      }}</span>
                    </span>
                    <span class="gs-side">
                      <SettingToggle
                        v-if="item.kind === 'toggle'"
                        :model-value="!!item.on"
                        :label="item.label"
                        @update:model-value="onRowClick(item)"
                      />
                      <template v-else-if="!item.static && !item.option">
                        <span v-if="item.value" class="gs-value">{{ item.value }}</span>
                        <ChevronRight
                          class="gs-chevron"
                          :class="{
                            'is-expanded': item.expanded,
                            'gs-chevron-danger': item.danger,
                          }"
                          :size="16"
                          :stroke-width="2"
                          aria-hidden="true"
                        />
                      </template>
                      <span v-else-if="item.badge" class="gs-badge-max">{{ item.badge }}</span>
                    </span>
                  </component>
                </template>
              </div>
              <!-- 卡下脚注（2026-11-24 C 层）：把原行内副标题收到这里。
                   每张卡**最多一条** —— 逐行都配脚注等于没省空间，只是把双行搬到卡外。
                   规则见 groupFootnotes(): 单一可交互项取它自己的 desc；多项则合并成一句
                   短摘要（取每项 desc 的首句、去掉重复前缀）。 -->
              <p v-if="groupFootnotes(group)" :id="`gs-foot-${group.id}`" class="gs-footnote">
                {{ groupFootnotes(group) }}
              </p>
            </section>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import BohField from '@/components/ui/BohField.vue';
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue';
import UserCenterPageHeader from '@/components/UserCenterPageHeader.vue';
import HomeCatMascot from '@/components/HomeCatMascot.vue';
import {
  Bell,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Database,
  LogOut,
  Search,
  SearchX,
  Settings,
  Shield,
  UserRound,
  Wallet,
  X,
} from 'lucide-vue-next';
import { isPasskeySupported } from '@/utils/api/auth-api.js';

/* 重播首屏开场画（2026-09-24）：清除「已看过」标记并整页回首页。
   ⚠️ 标记 key 带构建指纹（boh-home-gate-passed:<build-id>，生产构建注入），必须前缀匹配清除；
   2026-09-24 晚：标记迁到 localStorage（24h 时间窗），同时兜底清一遍 sessionStorage 旧值；
   必须用 location.reload 而不是路由跳转 —— Home 组件要重新挂载才会重播开场画。 */
const replayHomeGate = () => {
  const collectPrefixKeys = (storage) => {
    const keys = [];
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith('boh-home-gate-passed')) keys.push(key);
      }
    } catch {
      /* ignore */
    }
    return keys;
  };
  try {
    collectPrefixKeys(localStorage).forEach((key) => localStorage.removeItem(key));
    collectPrefixKeys(sessionStorage).forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* storage 不可用时忽略 —— reload 后开场画由既有降级链决定 */
  }
  window.location.hash = '#/';
  window.location.reload();
};
import SettingToggle from '@/components/ui/SettingToggle.vue';
import SettingsSubpageHeader from './SettingsSubpageHeader.vue';
import FramedAvatar from './FramedAvatar.vue';
import { useAvatarFrame } from '@/composables/useAvatarFrame.js';
import { useGlobalAiPreferences } from '@/composables/useGlobalAiPreferences.js';
import { setSettingsImmersive, settingsWideViewport } from '@/composables/useSettingsChrome.js';
import { settingsRailGroup } from '@/config/settings-pages.js';
import { createSettingsCatalog } from './settings-catalog.js';

/* 小方挂件开关（2026-11-24）：偏好是模块级单例（App.vue 也在读同一个 reactive），
   所以这里直改即可 —— 关掉时 App 的 v-if 立刻卸掉挂件，不需要经宿主 emit。 */
const { preferences } = useGlobalAiPreferences();

const props = defineProps({
  showBack: {
    type: Boolean,
    default: true,
  },
  userEmail: {
    type: String,
    default: '',
  },
  cloudPlusUsageText: {
    type: String,
    default: '',
  },
  dataPrivacyStatusText: {
    type: String,
    default: '',
  },
  themeDisplayText: {
    type: String,
    default: '',
  },
  isHomeCatActive: {
    type: Boolean,
    default: false,
  },
  currentTheme: {
    type: String,
    default: '',
  },
  /* 主题**偏好**（light / dark / system / home-cat / anniversary-mc），与 currentTheme
     不同：currentTheme 是解析后的实际主题（system 会被解析成 light 或 dark）。
     C 层把主题行改成就地展开的 choice，需要它来标出当前选中的是哪一个 —— 用
     currentTheme 会把「跟随系统」误标成「浅色」。 */
  currentThemePreference: {
    type: String,
    default: '',
  },
  /**
   * 二级组页 id（'' = 一级首页）—— **由 URL 的 `?group=` 决定，不再是纯内存态**
   * （2026-11-26 修「刷新后落回一级页」）。
   * 组件自己只读它、不写它：写入一律 emit('open-group', id)，由宿主落 URL，
   * 再流回来。这样「刷新 / 前进后退 / 深链」与「点进去」走的是同一条路径。
   * ⚠️ 空串是合法值（= 首页），别写成 `default: null` 再从 null 归一 —— 那会让
   *    「返回首页」与「没传」两种状态无法区分。
   */
  activeGroup: {
    type: String,
    default: '',
  },
  hideOnlineStatus: {
    type: Boolean,
    default: false,
  },
  hideFollowData: {
    type: Boolean,
    default: false,
  },
  /**
   * 「关注的人邮件通知」开关状态（2026-10-29）。
   * 真源是 profiles.follow_mail_enabled，读写都在宿主（UserSpaceMain）——
   * 本组件是纯展示 + 转发 emit，不自己发请求，与 hideOnlineStatus 同一模式。
   * 默认 false：数据库默认也是 false，未登录 / 读失败时显示「关」是安全的一侧。
   */
  followMailEnabled: {
    type: Boolean,
    default: false,
  },
  /**
   * 去重窗口（分钟）：15 = 实时（Max+ Only），60 = 标准。真源 profiles.follow_mail_window_minutes，
   * 写入只经 boh_set_follow_mail_window RPC（服务端做 Max+ 校验），本组件只展示与转发。
   */
  followMailWindow: {
    type: Number,
    default: 60,
  },
  /** 当前用户是否有实时档权益（max/ultra 订阅且未过期）。判定在服务端 RPC，前端只消费。 */
  followMailCanRealtime: {
    type: Boolean,
    default: false,
  },
  /** 投递方式：false = 及时与摘要（首条即时 + 窗口末汇总一封），true = 减少干扰（只有摘要）。 */
  followMailDigest: {
    type: Boolean,
    default: false,
  },
  /**
   * 横屏两栏（2026-10-26）：宿主判定「横屏且够宽」才置 true。
   * 断点判断只放在 UserSpaceMain 一处（它同时负责把左栏切到缩小态），
   * 本组件只认结果 —— 组件内不再写第二份 matchMedia。
   */
  twoPane: {
    type: Boolean,
    default: false,
  },
  /* ── 身份卡（2026-10-26）── */
  avatarUrl: {
    type: String,
    default: '',
  },
  username: {
    type: String,
    default: '',
  },
  bio: {
    type: String,
    default: '',
  },
  /**
   * 个人信息是否在右栏就地展开（2026-10-26）。
   * 宿主把 EditProfilePanel 通过 #inline-edit 插槽塞进来 —— 表单状态（editProfileForm）
   * 留在宿主，面板只负责「右栏换内容、左目录不动」这件事，
   * 不为转发十几个字段再造一层 props 通道。
   */
  editOpen: {
    type: Boolean,
    default: false,
  },
  /**
   * 右栏子页（2026-10-26）：非空时右栏从「分组列表」换成 `#inline-panel` 插槽内容。
   * 值只用于判断「有没有子页」，具体画什么由宿主决定 —— 本组件不认识数据导出/账户安全。
   * 传进来的取值：'' | 'data-export' | 'data-management' | 'account-security'
   */
  inlinePanel: {
    type: String,
    default: '',
  },
  /** 子页标题（右栏返回条右侧） */
  inlinePanelTitle: {
    type: String,
    default: '',
  },
});

const emit = defineEmits([
  /** 2026-11-26：二级组页进出改由 URL `?group=` 承载，组件只发意图、不自己改状态 */
  'open-group',
  'close-group',
  'back',
  'open-cloud',
  /** 2026-10-26：资产 / 摄影集从主页收进设置后，这里多了两个出口 */
  'open-assets',
  /** 2026-11-02：收货地址从资产页搬进设置（礼物与实物订单都用这份） */
  'open-address',
  'open-photo-albums',
  /** 2026-10-26 身份卡：换头像（文件选择 + 裁剪）、头像框试戴、更多资料（入群时间/生日） */
  'change-avatar',
  'open-avatar-frames',
  'open-edit-profile',
  /** 右栏编辑态收起（切分类 / 开搜索 / 点返回时各触发一次） */
  'close-edit',
  /** 右栏子页收起（同一批触发点，回到分组列表） */
  'close-panel',
  'open-notification-settings',
  /** 2026-10-26：带面板 id（email / password / passkey / delete），宿主拼成 ?panel= 直落表单 */
  'open-security',
  'open-version-settings',
  'open-data-management',
  'open-data-export',
  'logout',
  'toggle-hide-online',
  'toggle-hide-follow-data',
  /** 2026-10-29：关注的人邮件通知开关（真源 profiles.follow_mail_enabled，读写留在宿主） */
  'toggle-follow-mail',
  /** 2026-10-29：选择去重窗口（15 = 实时 Max+，60 = 标准）。权益校验在服务端 RPC。 */
  'choose-mail-window',
  /** 2026-10-29 引入、2026-11-01 改名：选择投递方式（false = 及时与摘要，true = 减少干扰）。无权益门槛。 */
  'choose-mail-digest',
  /** 2026-11-24 C 层：主题就地选择。通用组里的主题行直接展开 5 个选项（单栏两栏都是）。
      2026-12-10：`open-theme` 死 emit 已删（左栏「更多 → 主题」与深链 `?setting=theme`
      走的是宿主 openThemeModal/openThemePanel，从不经过本组件）。 */
  'choose-theme',
]);

/* ---------- 身份卡（2026-10-26 Apple 账户页形态） ----------
   头像走 FramedAvatar（与编辑资料页、论坛作者头像同一渲染件，框的缩放口径单一）；
   佩戴态读 useAvatarFrame 的模块级单例 —— 弹层里换完框这里即时变，不需要宿主再传。 */
const { effectiveFrame } = useAvatarFrame();
const frameUrl = computed(() => effectiveFrame.value?.url || '');
const frameScale = computed(() => effectiveFrame.value?.scale || 0);
const frameDisplayName = computed(() => effectiveFrame.value?.name || '无框');
const avatarInitial = computed(() =>
  String(props.username || 'U')
    .charAt(0)
    .toUpperCase(),
);

/* ---------- 通行密钥（Passkey）能力检测 ----------
   与 AccountSecurity 菜单同一判定：不支持 WebAuthn 的浏览器不出现「通行密钥」这一行，
   否则点进去只剩一个注定失败的「添加」按钮。异步检测，抛错一律按不支持处理。 */
const passkeySupported = ref(false);
onMounted(async () => {
  try {
    passkeySupported.value = (await isPasskeySupported()) === true;
  } catch {
    passkeySupported.value = false;
  }
});

/* ---------- 设置目录（2026-11-10 平铺改版） ----------
   用户口径：「不要再做选项分组了，直接拼起来」「功能是一个组的可以聚合起来点进去是三级页面」
   「桌面左栏直接装总体的大目录」。

   于是本页只剩一层列表：组头是**视觉分段**（不可点、不承载任何设置），条目就是设置本身。
   唯一保留聚合的是「密码与通行密钥」—— 改密码 / 通行密钥各自是独立表单页，合一行点进去再选，
   正好是用户说的「三级页面」（首页 → 聚合页 → 表单）。

   ⚠️ GROUPS 的顺序就是首页与桌面左栏的来源顺序，改这里两处同时变（单一真源）。 */
const GROUPS = [
  {
    id: 'profile',
    label: '个人信息',
    desc: '昵称、简介、头像与头像框',
    icon: UserRound,
    iconClass: 'is-blue',
  },
  {
    id: 'security',
    label: '账户与安全',
    desc: '登录邮箱、密码、通行密钥与可见性',
    icon: Shield,
    iconClass: 'is-indigo',
  },
  {
    id: 'data',
    label: '数据',
    desc: '公共记忆、管理工具与数据导出',
    icon: Database,
    iconClass: 'is-teal',
  },
  {
    id: 'notify',
    label: '通知',
    desc: '应用内推送、邮件通知与提醒频率',
    icon: Bell,
    iconClass: 'is-green',
  },
  {
    id: 'storage',
    label: '内容与存储',
    desc: '资产、收货地址、摄影集与 Cloud+',
    icon: Wallet,
    iconClass: 'is-yellow',
  },
  {
    id: 'general',
    label: '通用',
    desc: '主题、首屏开场画与版本信息',
    icon: Settings,
    iconClass: 'is-blue',
  },
];
const GROUP_LABEL = Object.fromEntries(GROUPS.map((group) => [group.id, group.label]));

/** 当前打开的二级页 / 详情 —— **镜像 props.activeGroup，本身不再持有层级真源**
    （2026-11-26 修「在通行密钥页刷新，回来却是更换邮箱」）。
    真源是 URL 的 `?group=`：进/出都经宿主落 URL，再由 props 流回来。
    这里只做两件 props 做不到的事：归一成 catalog 认识的 id（脏值一律当首页）、
    以及记住方向（props 只带「现在在哪一层」，带不了「从哪边进来的」）。 */
const activeEntryId = computed(() => {
  const raw = String(props.activeGroup || '').trim();
  if (!raw) return '';
  const hit = catalog.value.find((entry) => entry.id === raw && entry.kind === 'group');
  return hit ? hit.id : '';
});
/** 进入 = forward（新内容从右滑入），返回 = back（从左滑回）—— iOS push/pop 的方向记忆 */
const paneDirection = ref('forward');
const panelRootRef = ref(null);

/* 切页 / 返回时把滚动位置归零。
   不重置的话，从列表中部点进二级页会停在半空 —— 这是「点进去很突兀」的一半原因
   （另一半是没有过渡动效，见 style 段的 gsPaneIn）。 */
const resetPaneScroll = () => {
  requestAnimationFrame(() => {
    const root = panelRootRef.value;
    if (!root) return;
    // 滚动容器是宿主的 .tab-page（不是 window），所以优先找它
    const scroller = root.closest('.tab-page');
    if (scroller && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    root.scrollIntoView?.({ block: 'start', behavior: 'auto' });
  });
};

const mailWindowLabel = computed(() => (props.followMailWindow === 15 ? '15 分钟' : '1 小时'));

const mailDigestLabel = computed(() => (props.followMailDigest ? '减少干扰' : '及时与摘要'));
const expandedChoiceId = ref('');
const toggleChoiceExpanded = (group) => {
  expandedChoiceId.value = expandedChoiceId.value === group ? '' : group;
};

/* 顶部留白必须跟着「导航岛在不在」走（2026-11-10 用户报障「顶部空隙过大」）。
   实测：`?tab=settings` 有 #unified-nav-container（78px），
   而 `?tab=settings&view=account-security` 这类子页里导航岛整个不渲染 ⇒ 固定写死 78px
   就白留一道 78px 空档，内容被压到屏幕中段。
   所以这里实测一次、并在子页开关时重测；同时把 --userspace-nav-h 覆写成实测值，
   让 sticky 返回条 / 左栏吸附也停到正确位置。 */
const navTopOffset = ref(78);
const syncNavTopOffset = () => {
  /* ⚠️ 2026-11-24：这段原来无条件把子页留白归零，前提是「设置子页一定隐藏导航岛」。
     那条前提**只在竖屏成立**了 —— 横屏两栏按用户要求保留导航岛（`settingsWideViewport`），
     于是这里的归零会把留白压成 0，岛直接压在右栏页头上（实测：横屏进「修改密码」，
     胶囊压在标题左侧、返回按钮被顶到左栏里）。
     现在先问「这个视口到底挂不挂岛」：挂 ⇒ 走实测；不挂 ⇒ 归零。 */
  if (!settingsWideViewport.value && (props.inlinePanel || props.editOpen)) {
    navTopOffset.value = 0;
    return;
  }
  const el = document.getElementById('unified-nav-container');
  if (!el) {
    navTopOffset.value = 0;
    return;
  }
  const h = Math.round(el.getBoundingClientRect().height);
  const minH = Math.round(Number.parseFloat(getComputedStyle(el).minHeight) || 0);
  navTopOffset.value = minH > 0 ? Math.min(h, minH) : h;
};
/* ⚠️ 只靠 prop 变化时测一次不够：导航岛是**路由切换后**才被卸载的（实测 L3 点击瞬间
   还有岛，下一帧才没），rAF 抢在它前面就测到旧高度。所以两条腿：
   ① 监听 body 下的增删（岛的挂载/卸载都会触发），② 再用 rAF 补一次同步。 */
let navIslandObserver = null;
const resyncNavTopOffset = () => {
  requestAnimationFrame(() => {
    syncNavTopOffset();
    requestAnimationFrame(syncNavTopOffset);
  });
};
watch(
  [() => props.inlinePanel, () => props.editOpen],
  ([panel, edit]) => {
    /* 乐观归零（2026-11-10 报障「点进二级/三级页会顿一下再上移」）：
       **竖屏**下设置子页一定隐藏导航岛，所以先把留白设成 0，再实测校准。
       原来只靠实测 ⇒ 先按 78px 画一帧、岛卸载后再跳成 0，视觉上就是内容整体上跳一下。
       ⚠️ 横屏（两栏）不能归零：那边按用户要求保留导航岛，归零会让岛压住页头。 */
    if (!settingsWideViewport.value && (panel || edit)) navTopOffset.value = 0;
    resyncNavTopOffset();
  },
  { immediate: true },
);
onMounted(() => {
  syncNavTopOffset();
  window.addEventListener('resize', syncNavTopOffset, { passive: true });
  if (typeof MutationObserver !== 'undefined') {
    navIslandObserver = new MutationObserver(syncNavTopOffset);
    /* subtree 必须为 true：岛不在 body 的直接子层，挂在中间容器里 */
    navIslandObserver.observe(document.body, { childList: true, subtree: true });
  }
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', syncNavTopOffset);
  navIslandObserver?.disconnect();
  navIslandObserver = null;
  /* 卸载 / 离开「我」页都要摘掉沉浸标记 —— 否则导航岛会在别的 tab 上继续隐藏
     （本页被 KeepAlive 缓存时 onBeforeUnmount 不跑，所以 onDeactivated 也挂一份）。 */
  setSettingsImmersive(false);
});
onDeactivated(() => setSettingsImmersive(false));
onActivated(() => setSettingsImmersive(immersiveSubpage.value));

/* 横竖切换：竖屏没有「右栏详情」。二级组页现在住 URL（props.activeGroup），
   本组件已经不能自己清它了 —— 交给宿主在断点变化时清 `?group=`
   （见 UserSpaceMain 的 settingsWideViewport watch）。这里只负责把方向复位， */
watch(
  () => props.twoPane,
  () => {
    paneDirection.value = 'forward';
  },
);

/* ---------- 绑定邮箱（点击复制） ---------- */
const emailCopied = ref(false);
let emailCopyTimer = null;

const emailDisplayText = computed(() => {
  if (emailCopied.value) return '已复制';
  return props.userEmail || '未绑定';
});

const copyEmail = async () => {
  const email = String(props.userEmail || '').trim();
  if (!email) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(email);
    } else {
      const ta = document.createElement('textarea');
      ta.value = email;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    emailCopied.value = true;
    clearTimeout(emailCopyTimer);
    emailCopyTimer = setTimeout(() => {
      emailCopied.value = false;
    }, 1600);
  } catch (_error) {
    /* 复制失败静默：邮箱仍完整展示在值区 */
  }
};

/* ---------- 设置目录条目（单一真源） ----------
   数据表已抽到 ./settings-catalog.js（2026-12-10，原 2151 行 god 文件里的 ~390 行数据表）。
   这里只做两件事：拼上 GROUPS 一级组行、把宿主侧依赖注入进去。

   ⚠️ desc 必须留在 keywords 里 —— 搜索按 keywords 匹配，删掉「通行密钥 / 导出 / 推送」
      这些词会让按描述搜功能的路径失效（probe-settings-glass 的跨子页命中靠它）。 */
const catalog = computed(() => {
  /* 一级组行：首页与桌面左栏列的**就是它们**（组不是标题，是入口）。
     2026-11-24 改版：组行只留 label，去掉 desc 与「N 项」徽标 ——
       · desc 是「昵称、简介、头像与头像框」这类枚举，进了页面自然看见，
         留着会把行撑成双行 68px（GPT 一级页每行只承载一个名字，44px）；
       · 「N 项」是为双行结构服务的信息压缩徽标，行变单行后没有存在理由。 */
  const groupRows = GROUPS.map((group) => ({
    id: `g-${group.id}`,
    groupId: group.id,
    isGroupRow: true,
    kind: 'group',
    label: group.label,
    keywords: `${group.label} ${group.desc}`,
    icon: group.icon,
    iconClass: group.iconClass,
    run: () => {},
  }));
  return groupRows.concat(
    createSettingsCatalog({
      emit,
      props,
      frameDisplayName,
      passkeySupported,
      mailWindowLabel,
      mailDigestLabel,
      emailDisplayText,
      toggleChoiceExpanded,
      replayHomeGate,
      copyEmail,
      preferences,
    }),
  );
});

/** 一级组行（首页与桌面左栏列的条目） */
const groupEntries = computed(() => catalog.value.filter((entry) => entry.isGroupRow));

/* ---------- 卡下脚注（2026-11-24 C 层） ----------
   把原来行内的副标题收到卡片下方一行灰字，行本身回到单行 44px。
   GPT 二级页正是这个版式：「起始页面」只有标题，`选择打开 ChatGPT 时的起始页面。`
   在卡外；整页 9 行只有 2 处脚注 —— **脚注是例外，不是标配**。

   ⚠️ **只有「卡里只有一个可交互项」时才出脚注。** 这条是实测改出来的：
      第一版规则给多行卡也出脚注（取首项的 desc），结果「账户与安全」页 6 行卡片
      下面挂着「登录与找回密码，点击更换」—— 那是第 1 行的说明，放在整卡下方
      读起来像在描述**整组**，语义是错的（截图确认：挂在「注销账号」下方，
      像在说注销账号可以点击更换）。
   ⚠️ 多项卡的说明没有丢：仍走每行的 `aria-describedby`（行上有 id 引用），
      读屏用户照样能听到，只是视觉上不重复占位。这是「减视觉噪音、不减信息」。
   ⚠️ 危险区不给脚注：红色行本身已是警告，再补一句是重复。 */
const groupFootnotes = (group) => {
  if (group.danger) return '';
  const rows = group.rows.filter((r) => !r.note && !r.option && !r.static && r.desc);
  // 只有一项 ⇒ 这句说明就是在描述这一项，挂卡下不会指错
  if (rows.length !== 1) return '';
  const text = String(rows[0].desc).split(/[。；]/)[0];
  return text.length > 60 ? `${text.slice(0, 58)}…` : text;
};

/** 二级页里的条目：属于该组的叶子条目（searchOnly 只进搜索，不进列表） */
const groupLeaves = (groupId) =>
  catalog.value.filter(
    (entry) => entry.group === groupId && !entry.isGroupRow && !entry.searchOnly,
  );

const activeEntry = computed(
  () => catalog.value.find((entry) => entry.id === activeEntryId.value) || null,
);

const logoutEntry = computed(() => catalog.value.find((entry) => entry.id === 'logout'));

/** 一级首页：只有它带「设置」页头、大返回与搜索；二级组页 / 三级表单都只有返回条 */
const isHome = computed(() => !activeEntry.value && !props.inlinePanel && !props.editOpen);

/* 手机首页（单栏 + 首页）：账户降级为卡片首行的唯一条件（2026-11-24 B 层）。
   ⚠️ 只降级这一档，桌面两栏**必须保留**居中大头像身份卡 ——
      桌面右栏的「概览」没有组行列表可以收进首行，身份卡是它唯一的内容。
      2026-11-10 那次「这个页面是空白的」报障就是右栏什么都没画，别再制造一次。
   ⚠️ 判定复用宿主给的 twoPane，不在这里自己读 matchMedia —— 断点只在宿主算一次
      （见 UserSpaceMain 的 isSettingsTwoPane），这里再算一份会出现两条断点漂移。 */
const isPortraitHome = computed(() => isHome.value && !props.twoPane);

/* 竖屏子页「沉浸态」（2026-11-24 用户口径：「二级三级页面都要占满屏幕，不挂导航栏了」）。
   三个条件缺一不可：
     · 不在首页（首页有「设置」标题 + 圆形返回 + 搜索，导航岛要留着）；
     · 不是两栏（横屏两栏照挂 —— 岛浮在左栏上方，不挡右栏表单，
       用户明确说「横屏还是挂导航栏的」）；
     · 真的进了子页（activeEntry / 编辑态 / 右栏表单三者之一）。
   这个值同时喂给 App 级导航岛（经 useSettingsChrome 单例）和本组件的外壳留白：
   导航岛一卸，78px 的顶部留白必须同时归零，否则会白留一道空档。 */
const immersiveSubpage = computed(() => !isHome.value && !props.twoPane);
const shellStyle = computed(() => {
  const top = immersiveSubpage.value ? 0 : navTopOffset.value;
  return { '--userspace-nav-h': `${top}px`, paddingTop: `${top}px` };
});

/* 把「我在竖屏子页里」广播给 App 级导航岛。
   ⚠️ 2026-11-26 起二级页住 URL（`?group=`），但**沉浸态仍然不能只靠路由判据**：
      `?group=` 是「哪一层」，而沉浸态还要看 `twoPane` 与 edit/inline 三种形态，
      路由里没有这些。所以这条广播保留，只是它的输入已有一半来自路由。
   ⚠️ 卸载时必须复位：本面板被 KeepAlive 缓存，离开「我」页不会触发 onUnmounted，
      但会触发 onDeactivated（下面 watch 里一并处理）—— 否则岛会在别的 tab 上继续隐藏。 */
watch(immersiveSubpage, (active) => setSettingsImmersive(active), { immediate: true });

/* 左栏高亮：左栏是一级组，所以三级表单打开时高亮它**所属的组**（而不是某一条）。
   editOpen / inlinePanel 是宿主状态，本组件按 props 反推 —— 组 id 固定是 g-<groupId>。
   2026-11-10：新增的右栏子页（主题 / 版本 / 收货地址 / 摄影集）也在这里登记，
   否则从「我」页或左栏直接跳进来时，左栏会一条都不亮。 */
const railActiveId = computed(() => {
  if (props.editOpen) return 'g-profile';
  if (props.inlinePanel) return settingsRailGroup(props.inlinePanel) || activeEntryId.value;
  return activeEntryId.value;
});

/* 选项行就地展开（手机）：把「提醒频率 / 投递方式」的选择项插在父行后面，
   与二级页的行同一套样式（.gs-row + .gs-mail-freq-option），不新造控件。 */
const expandRows = (entries) =>
  entries.flatMap((entry) => {
    const rows = [{ ...entry, uid: entry.id, expanded: expandedChoiceId.value === entry.id }];
    if (entry.kind !== 'choice' || expandedChoiceId.value !== entry.id) return rows;
    const options = entry.options.map((option) => ({
      uid: `${entry.id}-${option.value}`,
      option: true,
      label: option.label,
      desc: option.desc,
      /* 选中 → 勾（绿色）；未选中 → **选项自带的图标**，没有才退回 entry 的统一图标。
         ⚠️ 原来未选中一律用 entry.optionIcon，主题那样 5 个选项全画同一个灰点时
            五行图标完全一样、看不出区别（实测）。让选项能自带图标是这次改的。
         ⚠️ 选中态必须是勾而不是「显示自己的图标 + 绿色」—— 勾是唯一的「已选」信号。 */
      icon: entry.optionValue === option.value ? Check : option.icon || entry.optionIcon,
      iconClass: entry.optionValue === option.value ? 'is-green' : option.iconClass || 'is-gray',
      badge: option.badge,
      run: () => entry.choose(option.value),
    }));
    if (entry.note) options.push({ uid: `${entry.id}-note`, note: entry.note });
    return rows.concat(options);
  });

/** 搜索无结果时的占位行（走同一条行渲染，不再单独写一套空态样式） */
const NO_RESULT_ROW = {
  uid: 'no-result',
  static: true,
  icon: SearchX,
  iconClass: 'is-gray',
  label: '没有找到设置项',
  desc: '换个词试试，例如「主题」「密码」「推送」「导出」',
};

/**
 * 当前要渲染的分组。三个视图共用同一段行渲染：
 *   · 搜索中 → 单组「搜索结果」
 *   · 二级页（kind='group'）→ 单个无标题组，内容是这一组的条目
 *   · 首页 → 全部分组（桌面右栏不重复左栏目录，所以桌面「概览」返回空）
 */
const renderedGroups = computed(() => {
  if (isSearching.value) {
    const rows = searchResults.value.length
      ? searchResults.value.map((entry) => ({ ...entry, uid: `hit-${entry.id}` }))
      : [NO_RESULT_ROW];
    return [{ id: 'search', label: '搜索结果', rows }];
  }
  // 二级页：该组的条目（组名已由返回条承担，卡里不再重复一个组头）
  if (activeEntry.value) {
    if (activeEntry.value.kind !== 'group') return [];
    return [
      {
        id: activeEntry.value.groupId,
        label: '',
        rows: expandRows(groupLeaves(activeEntry.value.groupId)),
      },
    ];
  }
  // 桌面「概览」：身份卡下方补上「个人信息」的行 ——
  //   2026-11-10 用户报障「这个页面是空白的」：原实现在两栏下概览只画身份卡，
  //   右栏其余面积全空，看起来像没加载出来。概览 = 我是谁 + 个人信息的快捷入口。
  if (props.twoPane) {
    return [
      {
        id: 'profile',
        label: '',
        rows: expandRows(groupLeaves('profile')),
      },
    ];
  }
  // 一级首页：组行（一张卡）+ 退出登录（另一张卡）
  return [
    {
      id: 'groups',
      label: '',
      rows: groupEntries.value.map((entry) => ({ ...entry, uid: entry.id })),
    },
    { id: 'danger', label: '', danger: true, rows: [{ ...logoutEntry.value, uid: 'logout' }] },
  ];
});

/* ---------- 设置搜索 ----------
   索引 = catalog 本身（见上），命中后直接执行该行动作：搜到就能去，不必先找分组。
   iOS 设置同思路。 */
const searchQuery = ref('');
const isSearching = computed(() => searchQuery.value.trim().length > 0);

/* 编辑态 / 子页下一开搜就收起右栏：搜索结果是「另一份内容」，让它们和表单抢同一个位置
   只会出现「搜了但什么都没变」的死点（插槽先被 isSearching 藏掉了）。 */
watch(isSearching, (on) => {
  if (!on) return;
  if (props.editOpen) emit('close-edit');
  if (props.inlinePanel) emit('close-panel');
});

/* 归一化：小写 + 去掉所有空白。中文没有词边界，用子串匹配即可；
   多关键词按空格拆分、每条都必须命中（如「深色 主题」）。 */
const normalizeQueryText = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, '');

const searchResults = computed(() => {
  const terms = searchQuery.value.trim().split(/\s+/).map(normalizeQueryText).filter(Boolean);
  if (!terms.length) return [];
  return catalog.value.filter((entry) => {
    const haystack = normalizeQueryText(
      [entry.label, entry.desc, GROUP_LABEL[entry.group], entry.keywords].join(' '),
    );
    return terms.every((term) => haystack.includes(term));
  });
});

/* ---------- 行点击 ----------
   手机：一行的动作就是它的动作（切换 / 展开 / 跳页）。
   桌面：能出详情的就地出在右栏（开关 / 选项 / 聚合页），其余照旧执行 ——
        左栏是目录，右栏是这一项的详情。 */
const openEntry = (item) => {
  if (props.editOpen) emit('close-edit');
  if (props.inlinePanel) emit('close-panel');
  paneDirection.value = 'forward';
  /* 不在这里改 activeEntryId —— 它是 props.activeGroup 的镜像（computed，不可写）。
     交给宿主落 URL，再流回来；这样刷新 / 前进后退和点击是同一条路径。 */
  emit('open-group', item.id);
  resetPaneScroll();
};

/** 右栏回到「概览」（桌面）/ 回到首页列表（手机） */
const showOverview = () => {
  if (props.editOpen) emit('close-edit');
  if (props.inlinePanel) emit('close-panel');
  paneDirection.value = 'back';
  emit('close-group');
  resetPaneScroll();
};

const onRowClick = (item) => {
  if (!item || item.static || item.note) return;
  if (item.option) {
    item.run?.();
    return;
  }
  // 从搜索结果点走之后回到普通列表，别把搜索态留在背后
  if (isSearching.value) searchQuery.value = '';
  // 一级组 → 二级组页；其余（开关 / 选项 / 跳页 / 打开表单）就地执行
  if (item.kind === 'group') {
    openEntry(item);
    return;
  }
  item.run?.();
};

/** 页头返回：二级页先回上一级，否则回「我」 */
const handleBack = () => {
  if (activeEntryId.value) {
    showOverview();
    return;
  }
  emit('back');
};
</script>

<style scoped>
@import '../styles/settings-glass.css';

/* iOS 式灰画布（2026-09-30）：卡片是白的，必须压一层灰底才看得出「分离」。
   ⚠️ 2026-10-26：画布改由宿主 `.settings-shell`（tab-page）自己的 background 承担，
   见 styles/profile-base.css。原实现在这里用 `.profile-subpage-shell::before` + `bottom:-100dvh`
   撑到视口底，代价是把 body 的 scrollHeight 顶高 100dvh —— 竖屏下 body 于是成了**第二个滚动容器**
   （style.css 的 `overflow-x:hidden` 会让 `overflow-y:visible` 计算成 auto），
   表现就是「设置页两根滚动条 + 内容结束后多出一屏空白」。 */
.profile-subpage-shell {
  position: relative;
  z-index: 0;
  /* 顶部留白：全局导航栏是 position:fixed（实测高 130px，含动态状态卡），
     而 .settings-shell 的 padding-top 是 0 ⇒ 页面内容从 y=0 起、整块压在导航栏下。
     原值 `padding-top: 0` 导致「设置」标题与首个分组都被盖住（实测 header y=0）。
     --userspace-nav-h 由 UserSpace 宿主提供（实测 78px，不含状态卡）；
     同时改写 --user-center-nav-offset，让 sticky 的页头也停在导航栏下方。 */
  --user-center-nav-offset: var(--userspace-nav-h, 78px);
  padding-top: var(--userspace-nav-h, 78px);
  /* ⚠️ 这里**刻意没有 transition**（2026-11-26 实测删除）。
     原来写着 `transition: padding-top 240ms`，想让「进子页留白 78 ↔ 0」不硬跳。
     逐帧实测的结论相反：它正是用户报的「卡一下然后选项上移到顶部」的主体 ——
     页头那套高度过渡实际没生效（min-height 压住 max-height），屏幕上唯一在动的
     就是这个 padding，于是 240ms 里内容以 78px 的幅度**缓慢上爬**，
     看起来像「卡了一下才开始挪」。留白是布局量，不是可动画的视觉量：
     它一变，内容位置就必须同帧到位，否则每个中间帧都是「位置不对」的画面。
     ⇒ 留白一步到位，位移感交给横向滑入（见下方 gsPaneForward）。 */
}

/* 竖屏子页沉浸态（2026-11-24）：导航岛已卸载 ⇒ 留白归零（值由 shellStyle 写死，
   这里只补两件 padding 管不到的事）：
     ① 安全区：刘海屏顶部被状态栏吃掉一截，返回按钮必须有 8px + env() 的呼吸；
        有导航岛时那块空隙天然存在，岛一卸就没了 —— 不补的话按钮贴着顶部边缘。
     ② 横向：内容层在 ≤767px 是 padding 0（为通栏卡片），子页的页头与表单需要
        自己的 16px 沟槽，否则返回按钮贴屏幕左缘。 */
.profile-subpage-shell.is-immersive {
  padding-top: max(8px, env(safe-area-inset-top, 0px));
}

/* reduced-motion：本外壳已无 transition，这条只留作「别再加回来」的显式声明 */

/* ---------- 设置搜索 ---------- */
.gs-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 12px;
  box-sizing: border-box;
  background: var(--liquid-bg-strong);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
  border: 1px solid var(--liquid-border);
  border-radius: var(--liquid-radius-md);
}

/* 竖屏：搜索框与卡片共用同一条 16px 沟槽（2026-11-24 改版）
   旧版通栏贴边，是为了跟当时同样通栏的卡片对齐。卡片现在内缩了，
   搜索框若仍贴边就会比卡片宽出一圈，首屏第一条横线立刻显歪。
   圆角取 12px 而非卡片的 20px —— 让「输入框」和「卡片」在视觉上不是同一类东西。
   ⚠️ 这里**只改圆角，不再加 margin** —— 16px 沟槽由吸顶容器
      `.glass-settings:not(.is-two-pane) .gs-aside { margin-inline: 16px }` 提供。
      两处都写会变成 32px 内缩，搜索框比卡片窄一圈（改版首测就是这个症状）。 */
@media (max-width: 767px) {
  .gs-search {
    border-radius: 12px;
    padding: 0 16px;
  }
}

.gs-search-icon {
  flex-shrink: 0;
  display: inline-flex;
  color: var(--liquid-text-tertiary, #8b9098);
}

.gs-search-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--liquid-text-primary, #1d1d1f);
  font-family: inherit;
  font-size: 15px;
  outline: none;
  -webkit-appearance: none;
  appearance: none;
}

.gs-search-input::placeholder {
  color: var(--liquid-text-tertiary, #8b9098);
}

/* 清除按钮：底色走 --liquid-bg-nested（亮/暗各自派生），不写暗色裸值 */
.gs-search-clear {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--liquid-bg-nested);
  color: var(--liquid-text-secondary, #6e6e73);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.gs-search-clear:hover {
  color: var(--liquid-text-primary, #1d1d1f);
}

/* 猫咪彩蛋（保留） */
.settings-page-cat {
  position: absolute;
  right: 18px;
  top: -8px;
  width: 106px;
  height: 88px;
  opacity: 0.18;
  transform: rotate(7deg);
  pointer-events: none;
  z-index: 0;
}
/* ══ 横屏左右栏（2026-10-26）════════════════════════════════════
   左目录 208px + 右详情。断点判定只在宿主（UserSpaceMain）做一次，
   这里只认 .is-two-pane —— 单栏时下面整块不生效，竖屏零影响。
   右栏同一时间只挂一个分组（其余 v-show 隐藏），所以两栏不会出现
   「右边一长条、左边目录才用到一半」的失衡。 */
.glass-settings.is-two-pane {
  display: grid;
  /* 2026-11-10 用户口径「侧边目录再大一些长一些」：
     208 → 244px，且左栏拉伸到与右栏同高（align-self: stretch + .gs-nav flex:1），
     不再是一块「内容一少就短一截」的小卡片。 */
  grid-template-columns: 244px minmax(0, 1fr);
  gap: 30px;
  align-items: stretch;
}

.gs-aside {
  min-width: 0;
}

.glass-settings.is-two-pane .gs-aside {
  align-self: stretch;
}

/* 单栏（竖屏 / 窄屏）搜索框吸顶（2026-10-29）
   原状 sticky 只写在 .is-two-pane .gs-aside 上 —— 竖屏时搜索框在页面最顶上，
   滚过就再也找不到，15 个条目只能硬滚。这是「找不到」在竖屏下的那一半原因。
   ⚠️ 吸顶必须自带不透明底 + 模糊：否则下面的卡片会从搜索框底下透出来，看着像重影。
   ⚠️ top 用 --userspace-nav-h 而不是 0：滚动容器是宿主的 .tab-page，
      顶部还有导航岛，写 0 会被压在岛下面（与双栏那条同一口径）。
   ⚠️ 2026-11-24：搜索框内缩 16px 后，这层吸顶底**必须跟着收同一条沟槽** ——
      否则它会比搜索框左右各宽出 16px，成为一条横贯屏幕的白带
      （实测截图：搜索框缩进后，两侧露出两条白边）。它现在只负责遮住
      搜索框正后方滚过去的行，所以宽度对齐搜索框即可。 */
.glass-settings:not(.is-two-pane) .gs-aside {
  position: sticky;
  top: calc(var(--userspace-nav-h, 78px) + 8px);
  z-index: 4;
  margin-inline: 16px;
  padding: 8px 0 10px;
  background: var(--liquid-bg, rgba(255, 255, 255, 0.72));
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
}

/* 左栏吸顶：设置页整体在宿主的 .tab-page 里滚动（不是 window），
   目录跟着停在导航岛下方；矮窗下若目录比视口高，自身可滚。 */
.glass-settings.is-two-pane .gs-aside {
  position: sticky;
  top: calc(var(--userspace-nav-h, 78px) + 12px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: calc(100dvh - var(--userspace-nav-h, 78px) - 32px);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.gs-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 26px;
}

/* 单栏钻取动效（2026-11-26 第三版：布局瞬变 + 整体横移） ----------
   ⚠️ 这一版推翻了前两版的**前提**，理由必须留在这里：

   前两版（2026-10-29 无方向淡入 → 第二版方向化 + 45ms 错峰）都在「让内容改变位置的
   过程变平滑」，逐帧实测（390×844，rAF 采样，见 v2 的 64 帧记录）证明那条路走不通：
     · 一次点击里有**三处**位置变化，彼此不同步 —— 搜索框卸载(-72px，瞬跳)、
       padding-top 走过渡(-78px，慢爬 240ms)、页头卸载(-88px，瞬跳)。
       把其中一段动画化，只是把「一次硬跳」变成「硬跳 + 慢移 + 硬跳」。
     · 错峰 45/90ms 让最后一张卡片要 370ms 才到位，读起来更慢，不是更顺。

   iOS push 模型（本版）：**新页面在它最终的位置上被组出来，只做横向进入**。
   位置变化不进动画 —— 布局同帧一步到位（页头 v-if、留白无 transition，见上两处注释），
   屏幕上唯一的连续变化就是横向位移。这样任何一个中间帧都是「一次导航中的一个瞬间」，
   而不是「还没挪到位」。

   两个刻意选择：
     · **不再从 opacity 0 起**：repo 里已记过多次「入场从 0 起 = 白帧」
       （见 UserSpaceMain 的 tab-no-replay 长注释）。这里从 0.55 起 —— 内容始终可见，
       只承担「新的一层压上来」的层次感，不出空屏。
     · **取消错峰**：所有直接子元素同一时长、同一曲线一起走，整块读成「一页」。
       （`.gs-inline-bar` 也是直接子元素，随之一起进 —— 页头固定而内容在动会更像慢加载。）

   ⚠️ 双栏切分类不会重播：那边是 v-show（isGroupVisible），元素没重建。
   ⚠️ 为什么仍是 CSS animation 而不是 <Transition>：分支是 v-if / v-else-if，切换时元素
      本来就是新建的，animation 自动播放；Transition 必须包一层 div，会打断 .gs-main
      的 flex gap（组间 26px 全靠它）。 */
.gs-main.is-direction-forward > * {
  animation: gsPaneForward 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}

.gs-main.is-direction-back > * {
  animation: gsPaneBack 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}

@keyframes gsPaneForward {
  from {
    opacity: 0.55;
    transform: translateX(20px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes gsPaneBack {
  from {
    opacity: 0.6;
    transform: translateX(-14px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .gs-main.is-direction-forward > section,
  .gs-main.is-direction-forward > .gs-identity,
  .gs-main.is-direction-back > section,
  .gs-main.is-direction-back > .gs-identity {
    animation: none;
  }
}

/* ---------- 设置目录（2026-11-10 大目录） ----------
   左栏现在装的是整份设置（22 条 + 6 个组头），不再只是 5 个分类，
   所以行高压到 30px、组头 11px —— 目的一屏尽量看全；装不下时 .gs-aside 自己滚。 */
.gs-nav {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-height: 0;
  padding: 6px;
  border: 1px solid var(--liquid-border);
  border-radius: var(--liquid-radius-md, 12px);
  background: var(--liquid-bg-strong);
  backdrop-filter: var(--liquid-filter-sm);
  -webkit-backdrop-filter: var(--liquid-filter-sm);
}

.gs-nav-sep {
  height: 1px;
  margin: 4px 10px;
  background: var(--liquid-border, rgba(15, 23, 42, 0.1));
}

.gs-nav-item {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 40px;
  line-height: 20px;
  padding: 9px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  /* 状态色全部走既有 token（--rail-pill-bg / --rail-item-bg-hover 由
     side-rail.css 挂在 .user-space-page，暗色已翻转过）——
     这里写裸 rgba 会变成第 N 处需要跟着调色板走的字面量 */
  color: var(--liquid-text-secondary, #6e6e73);
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.01em;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.gs-nav-item :deep(svg) {
  flex: 0 0 auto;
}

.gs-nav-label {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

@media (hover: hover) and (pointer: fine) {
  .gs-nav-item:hover {
    background: var(--rail-item-bg-hover, rgba(15, 23, 42, 0.05));
  }
}

/* 选中：中性淡染 + 左缘蓝色短条 + 加粗字（三通道，单靠底色在玻璃底上不够读） */
.gs-nav-item.active {
  background: var(--rail-pill-bg, rgba(15, 23, 42, 0.075));
  color: var(--liquid-text-primary, #1d1d1f);
  font-weight: 600;
}

.gs-nav-item.active::before {
  content: '';
  position: absolute;
  left: 1px;
  top: 50%;
  width: 3px;
  height: 16px;
  margin-top: -8px;
  border-radius: 2px;
  background: var(--apple-blue, var(--boh-accent));
}

/* ══ 手机首页「账户」卡（2026-11-24 B 层：身份卡降级为卡片首行）══════════════
   替换原先 151px 高的居中大头像区（84px 头像 + 昵称 + 邮箱）。省下的空间
   正好装下两个分组 —— 这是「一屏看全 6 个分组」的直接来源。

   为什么头像容器走 --gs-icon-size（30px）而不是自定 26px：
   **文字必须与下面六个分组的文字左对齐**。行内文字起点 =
   卡片内缩 + 边框 + 行内边距 + 图标宽 + 图标间距 —— 任一档不同就会错开。
   实测过 26px 版本：账户行文字 68px、分组行 72px，差 4px，肉眼一眼看出台阶。
   头像本身仍画 26px（`svg`/图片不填满容器），留出的 2px 是圆形与线条图标的
   视觉重量差，不影响对齐。 */
.gs-acct-row .gs-acct-avatar {
  width: var(--gs-icon-size, 30px);
  height: var(--gs-icon-size, 30px);
  overflow: visible;
}

/* 邮箱行：卡片下方的一行灰字，与组标题同为 12/13px 档
   ⚠️ 必须放在卡片**外面**（不塞进行内）：行内已经有昵称占着 gs-side，
      再塞邮箱会把右侧挤成两段、并且让「点行=编辑个人信息」这个动作意图变模糊。
   ⚠️ 左缩进对齐**卡内文字**（不是卡片左边缘）：卡片内缩 16 + 边框 1 +
      行内边距（竖屏 14）+ 图标 30 + 间距 13。写死 32px 会让它比文字左出一大截
      （改版首测就是这么错的）。这里用同一组变量算，断点变了自动跟随。 */
.gs-acct-mail {
  margin: 7px 16px 0
    calc(
      16px + 1px + var(--gs-row-pad-x, 18px) + var(--gs-icon-size, 30px) + var(--gs-row-gap, 13px) -
        7px
    );
  font-size: 12px;
  line-height: 1.5;
  color: var(--liquid-text-tertiary, #8b9098);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gs-acct-mail-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 7px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .gs-acct-mail-btn:hover {
    background: var(--rail-item-bg-hover, rgba(15, 23, 42, 0.05));
    color: var(--liquid-text-secondary, #6e6e73);
  }
}

/* 双写伪类：与 .gs-id-email 同一处理 —— 全局 .bolek-page :focus-visible 特异性打平且靠后 */
.gs-acct-mail-btn:focus-visible:focus-visible {
  outline: 2px solid var(--liquid-accent, var(--boh-accent));
  outline-offset: 2px;
}

/* ══ 身份卡（2026-10-26 Apple 账户页形态）══════════════════════════════
   照参考图拆成两层：**上面的人像区不装卡片**（头像/昵称/邮箱直接坐在灰画布上），
   下面三行入口才是一张卡。原先把两段裹进同一张卡里，读起来像「列表顶上多了一块，
   里面又分两段」；Apple 的账户页正是「无容器的居中人像 + 下面一张行卡」。
   ⚠️ 它只在「账户」分类出现，见 showIdentityCard。 */
.gs-identity {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 居中段：Apple 账户页就是「头像→名字→邮箱」竖排居中，无底色无描边 */
.gs-id-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 10px 20px 0;
  text-align: center;
}

.gs-id-avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 96px;
  height: 96px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 160ms ease;
}

.gs-id-avatar:active {
  transform: scale(0.97);
}

/* 相机角标：z-index 必须压过头像框层（全局 .boh-avatar-frame 是 z-index:3） */
.gs-id-camera {
  position: absolute;
  right: -2px;
  bottom: -2px;
  z-index: 4;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2px solid var(--liquid-bg-strong, #fff);
  background: var(--boh-accent);
  color: #fff;
  pointer-events: none;
}

.gs-id-name {
  margin: 0;
  font-size: 21px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.012em;
  color: var(--liquid-text-primary, #1d1d1f);
  overflow-wrap: anywhere;
}

.gs-id-bio {
  margin: -4px 0 0;
  max-width: 34em;
  font-size: 13px;
  line-height: 1.5;
  color: var(--liquid-text-secondary, #6e6e73);
  /* 两行封顶：简介最长 160 字，全展示会把三行入口推出首屏 */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.gs-id-sub {
  margin: -4px 0 0;
  max-width: 100%;
  font-size: 13.5px;
  line-height: 1.45;
  color: var(--liquid-text-tertiary, #8b9098);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 身份卡里的邮箱行同时是「复制」按钮（2026-10-26）
   —— 原来列表里那行「绑定邮箱（点击复制）」是这份数据的第三份拷贝，删行留能力。 */
.gs-id-email {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 9px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  font-family: inherit;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.gs-id-email-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gs-id-email svg {
  flex: 0 0 auto;
  opacity: 0.7;
}

@media (hover: hover) and (pointer: fine) {
  .gs-id-email:hover {
    background: var(--rail-item-bg-hover, rgba(15, 23, 42, 0.05));
    color: var(--liquid-text-secondary, #6e6e73);
  }
}

/* 双写伪类：全局 .bolek-page :focus-visible 与这里特异性打平且更靠后，单写会静默失效 */
.gs-id-email:focus-visible:focus-visible {
  outline: 2px solid var(--liquid-accent, var(--boh-accent));
  outline-offset: 2px;
}

/* ---------- 侧栏账户行（对齐 macOS 系统设置：头像 + 昵称 + 邮箱两行） ----------
   2026-11-10：它不再是「目录里的一项」，而是「回到概览」的入口 ——
   所以单独成类，不复用 .gs-nav-item 的 34px 行高与 13px 字号。 */
.gs-nav-account {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  min-height: 56px;
  padding: 9px 12px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .gs-nav-account:hover {
    background: var(--rail-item-bg-hover, rgba(15, 23, 42, 0.05));
  }
}

.gs-nav-account.active {
  background: var(--rail-pill-bg, rgba(15, 23, 42, 0.075));
}

.gs-nav-avatar {
  flex: 0 0 auto;
}

.gs-nav-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  line-height: 1.25;
}

.gs-nav-name,
.gs-nav-sub {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.gs-nav-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--liquid-text-primary, #1d1d1f);
}

.gs-nav-sub {
  font-size: 11px;
  color: var(--liquid-text-tertiary, #8b9098);
}

/* ---------- 关注邮件「示例」说明（2026-11-01） ----------
   放在「投递方式」展开区末尾：把「周期 / 合并 / 即时」这几个抽象词落到具体封数上。
   刻意不加底色和边框（不用 .gs-note）—— 它是选项列表的收尾说明，不该比选项本身更重。
   左内边距与展开选项的文字列对齐：行内边距 + 从属缩进(14) + 图标宽 + 图标与文字间距。 */
.gs-mail-example {
  margin: 0;
  padding: 0 var(--gs-row-pad-x, 18px) 12px
    calc(var(--gs-row-pad-x, 18px) + 14px + var(--gs-icon-size, 30px) + var(--gs-row-gap, 13px));
  font-size: 12px;
  line-height: 1.55;
  color: var(--liquid-text-tertiary, #8b9098);
}

/* ---------- 暗色 ---------- */
[data-theme='dark'] .gs-nav-sub {
  color: var(--liquid-text-tertiary, #8b9098);
}

/* ---------- 竖屏：卡片退化为通栏（与 .gs-rows / .gs-search 同一处理） ---------- */
@media (max-width: 767px) {
  /* 身份卡把「账户」分组整体下推，竖屏节奏收紧到 16 —— 26 是两栏时的呼吸值 */
  .gs-main {
    gap: 16px;
  }

  .gs-identity {
    gap: 12px;
  }

  /* 竖屏一屏高度有限：头像与上下留白各收一档，名字与「我」页昵称同级 */
  .gs-id-hero {
    padding: 6px 20px 0;
    gap: 8px;
  }

  .gs-id-avatar {
    width: 84px;
    height: 84px;
  }

  .gs-id-name {
    font-size: 19px;
  }
}
</style>
