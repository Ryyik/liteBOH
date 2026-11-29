<template>
  <!-- 礼物提交结果页（BohModal 第五家族，2026-11-23 plans/045 阶段 2）
       ⚠️ 结构上有一处**不能照家族惯例摊平**：这一屏曾经出过用户报障
       「结算动画全部飘到页面外面」（2026-11-10）—— 内容实测 1005~1046px 高，
       而手机上视口只有 640~844px、横屏只有 390px。当时的修法是
       「卡片（动画本体）与关闭按钮钉住不动，只有下面的文字滚动」。
       迁进壳后这条不能丢，所以：
         · #head 槽 = **钉住不动**的部分（标语 + 翻转卡片 + 关闭按钮）；
         · 默认槽（壳的 body）= **唯一可滚动**的部分（全部文字与两个出口）。
       🔴 关掉壳的 closeOnBackdrop：这一屏是"钱已经付了/单已经提交"的确认态，
          误点遮罩关掉会让人以为没成功。出口只留两个按钮与右上角 X。
       🔴 不用壳的默认关闭钮（show-close=false）：它的直径 30px 且贴在 #head 的
          右上角，而本屏 #head 里是一张 2.08:1 的翻转卡片，X 必须浮在卡片右上、
          直径 34px（触控目标）。所以自己给按钮，塞进 #head 的绝对定位层。 -->
  <BohModal
    v-model="modalOpen"
    max-width="424px"
    flush
    :show-close="false"
    :close-on-backdrop="false"
  >
    <template #head>
      <!-- 🔴 `shop-sheet-tokens` 必须挂在这里（#head 槽与默认槽是**兄弟节点**，
           token 只能各自继承）。本组件挂到 body、不在 .store-page 里，
           商城域的 --boh-* 只由 store-tokens.css 那一份提供；
           少挂一处的表现是标题/标语回落成灰字（--boh-text-primary 为空 ⇒
           color-mix 退化成中灰，实测 rgb(110,110,115)），卡片底色也发灰。 -->
      <div class="payment-success-head shop-sheet-tokens">
        <button
          type="button"
          class="payment-success-close"
          aria-label="关闭礼物结果提示"
          @click="requestClose"
        >
          <X :size="19" aria-hidden="true" />
        </button>

        <p class="payment-success-kicker">BOH STORE</p>
        <div class="payment-card-scene" :class="{ 'is-flipping': isFlipping }" aria-hidden="true">
          <div class="payment-card-flip">
            <div class="payment-card-face payment-card-front">
              <PointsCard
                :points="points"
                :username="username"
                tier-label="BOH"
                :skin="skin"
                :image-url="imageUrl"
                compact
              />
            </div>
            <div class="payment-card-face payment-card-back">
              <span class="payment-card-back-mark"
                ><Check :size="25" :stroke-width="2.5" aria-hidden="true"
              /></span>
              <span class="payment-card-back-brand">方块商店</span>
              <strong>已提交</strong>
              <span class="payment-card-back-order">{{ orderNo }}</span>
              <span class="payment-card-back-footer">BOH STORE</span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <div class="payment-success-body shop-sheet-tokens">
      <div class="payment-success-copy" :class="{ revealed: isComplete }">
        <!-- 文案从「支付成功」改成「订单已提交」（2026-11-03）：
             现金部分是管理员线下确认的，这里说"支付成功"是事实性误导 ——
             用户会以为钱已经收到了，而实际还有一步没走完。
             2026-11-04 再补一层：**含现金的单必须写清"待付多少、谁来收"**，
             否则「已提交」三个字照样让人不知道还欠一笔钱。 -->
        <span class="payment-success-state" :class="{ 'is-due': cashDue > 0 }">
          {{ cashDue > 0 ? '待付款' : '积分已扣除' }}
        </span>
        <h2 id="payment-success-title">
          {{ cashDue > 0 ? '礼物已提交，还差一步' : '礼物已提交' }}
        </h2>
        <p>{{ paymentSummary || '礼物已确认' }}</p>
        <p v-if="cashDue > 0" class="payment-success-due">
          现金 {{ cashDueText }} 由管理员联系收取，收款后寄出
        </p>
      </div>

      <dl class="payment-success-details" :class="{ revealed: isComplete }">
        <!-- 订单号独占一行（grid-column 1/-1）：两列并排时 18 位单号必被截断，
                 而截断的订单号等于没有 —— 用户报单号给管理员时读不全。 -->
        <div>
          <dt>编号</dt>
          <dd class="payment-success-orderno">
            <span>{{ orderNo || '—' }}</span>
            <button type="button" class="payment-success-copy-btn" @click="copyOrderNo">
              {{ copied ? '已复制' : '复制' }}
            </button>
          </dd>
        </div>
        <div>
          <dt>剩余积分</dt>
          <dd>{{ formattedPoints }}</dd>
        </div>
        <div>
          <!-- 运费口径 2026-11-04「大部分地区不收邮费」：结果页也写一句，
                   这样"我到底付了多少钱、还有没有别的费用"在同一个屏里闭环 -->
          <dt>运费</dt>
          <dd>大部分地区包邮</dd>
        </div>
      </dl>

      <div
        v-if="itemSummary || shippingTo"
        class="payment-success-extra"
        :class="{ revealed: isComplete }"
      >
        <p v-if="itemSummary"><span>商品</span>{{ itemSummary }}</p>
        <p v-if="shippingTo"><span>寄往</span>{{ shippingTo }}</p>
      </div>

      <!-- 后续三步：下单之后到底发生什么，是这一屏最该回答的问题 -->
      <ol class="payment-success-steps" :class="{ revealed: isComplete }">
        <li>
          <strong>{{ cashDue > 0 ? '管理员联系收款' : '管理员确认' }}</strong
          ><span>{{
            cashDue > 0
              ? `通过资料电话联系你，收取现金 ${cashDueText}`
              : '通过资料电话联系你，确认寄送细节'
          }}</span>
        </li>
        <li><strong>备货寄出</strong><span>进度可在「礼物」查看</span></li>
        <li><strong>收货确认</strong><span>收到后自动转「完成」，中途可取消</span></li>
      </ol>

      <!-- 邮件通知结果（2026-11-02）：以前失败时弹的是顶部灵动岛，而岛正好压在
               卡片翻转动画上。现在结果就地说清楚，岛只在弹窗关闭后才提醒。 -->
      <p
        v-if="emailState === 'failed'"
        class="payment-success-note"
        :class="{ revealed: isComplete }"
        role="status"
      >
        <AlertTriangle :size="14" aria-hidden="true" />
        <span>进度 Email 发送失败，礼物已记录</span>
      </p>

      <div class="payment-success-actions" :class="{ revealed: isComplete }">
        <button type="button" class="payment-success-confirm" @click="$emit('view-orders')">
          查看礼物
        </button>
        <button type="button" class="payment-success-secondary" @click="$emit('continue')">
          继续逛逛
        </button>
      </div>
    </div>
  </BohModal>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { AlertTriangle, Check, X } from 'lucide-vue-next';
import BohModal from '@/components/ui/BohModal.vue';
import PointsCard from '@/views/user-center/UserSpace/components/PointsCard.vue';

const props = defineProps({
  visible: { type: Boolean, default: false },
  username: { type: String, default: '未命名用户' },
  points: { type: Number, default: 0 },
  skin: { type: String, default: 'blank' },
  imageUrl: { type: String, default: '' },
  orderNo: { type: String, default: '' },
  paymentSummary: { type: String, default: '礼物已确认' },
  /** 商品摘要（「围巾小狗 等 2 件」）：成功页不显示买了什么，用户只能靠记忆核对 */
  itemSummary: { type: String, default: '' },
  /** 寄往哪儿（「张三 · 江苏省苏州市…」） */
  shippingTo: { type: String, default: '' },
  /** 现金待收金额（分）。> 0 表示这单还有一笔线下要收的钱，结果页必须说清 */
  cashDue: { type: Number, default: 0 },
  /** points_only | rmb_only | combined —— 决定"待付款"这个态是否存在 */
  paymentMode: { type: String, default: 'points_only' },
  /** pending | sent | failed —— 结算邮件是异步发的，结果可能晚于弹窗出现 */
  emailState: { type: String, default: 'pending' },
});

const emit = defineEmits(['close', 'view-orders', 'continue']);

/* 外壳走 BohModal（2026-11-23，plans/045 阶段 2 第五家族）：Teleport / 遮罩 /
   滚锁 / Esc / 焦点陷阱 / 窄屏贴底 Sheet 全部由壳承担。
   BohModal 的 v-model 是「关得比开得快」的：Esc / 关闭钮都只发 false，
   真源仍是宿主的 visible —— 所以 setter 只处理关闭。 */
const modalOpen = computed({
  get: () => props.visible,
  set: (next) => {
    if (!next) requestClose();
  },
});

const requestClose = () => emit('close');

const isFlipping = ref(false);
const isComplete = ref(false);
const copied = ref(false);
let copyTimer = null;
let flipStartTimer = null;
let flipCompleteTimer = null;
const formattedPoints = computed(
  () => `${Math.max(0, Number(props.points) || 0).toLocaleString('zh-CN')} 积分`,
);
/* 现金待收：分 → ¥x.xx。0 或负数一律当"没有待付款"，不显示这一态 */
const cashDueText = computed(() => {
  const cents = Math.max(0, Number(props.cashDue) || 0);
  return cents > 0 ? `¥${(cents / 100).toFixed(2)}` : '¥0.00';
});

const copyOrderNo = async () => {
  const text = String(props.orderNo || '').trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied.value = false;
    }, 1800);
  } catch {
    // 剪贴板不可用（非安全上下文 / 未授权）时不弹错：订单号已经在屏幕上，
    // 用户能手动选中 —— 这里只负责别把异常抛到控制台
  }
};

watch(
  () => props.visible,
  async (visible) => {
    if (flipStartTimer) clearTimeout(flipStartTimer);
    if (flipCompleteTimer) clearTimeout(flipCompleteTimer);
    isFlipping.value = false;
    isComplete.value = false;
    if (!visible) return;
    await nextTick();
    flipStartTimer = setTimeout(() => {
      isFlipping.value = true;
    }, 220);
    flipCompleteTimer = setTimeout(() => {
      isComplete.value = true;
    }, 1920);
  },
);

onBeforeUnmount(() => {
  if (flipStartTimer) clearTimeout(flipStartTimer);
  if (flipCompleteTimer) clearTimeout(flipCompleteTimer);
  if (copyTimer) clearTimeout(copyTimer);
});
</script>

<style scoped>
/* 🔴 滚动体顶部的渐隐必须打在**壳的滚动容器**上（.boh-modal__body），
   不是里面那层 .payment-success-body —— 裁切线在外层，内层加 mask 无效（实测）。
   为什么一定要这道渐隐：卡片是钉住的、文字在它下面滚，滚到中段时文字会在
   body 顶边被硬切（"55 积分 + ¥11.90"半边露在卡片下沿，截图可见）。
   为什么不用别的做法（三条都试过，都有明显副作用）：
     ① head 加 ::after 渐变遮罩 —— 弹窗是半透明玻璃，遮罩会在玻璃上糊出可见白带，
        起点写负值还会盖掉卡面下沿的「BOH」；
     ② head 加不透明页面色底 —— 头部变成实心白块、与玻璃形成硬色带，且管不到
        body 内部，文字照样从下面冒出来；
     ③ 只给 body 加 padding-top —— 裁切线仍在 body 顶边，间距只是把内容往下推。
   mask 不依赖任何底色，玻璃质感一点不动。 */
/* ⚠️ 必须用 :global —— 壳的元素带的是壳自己的 data-v，宿主 scoped 的
   `[data-v-xxx] .boh-modal__body` 是**后代**选择器，而壳根不是宿主后代，匹配不到（实测 mask=none）。 */
:global(.boh-modal__body:has(.payment-success-body)) {
  mask-image: linear-gradient(to bottom, transparent 0, #000 22px);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 22px);
}

/* 旧外层（.payment-success-overlay / .payment-success-dialog / 进出场 keyframes）
   已随迁移删除：层级（--boh-z-modal，压过导航 9999 与灵动岛）、遮罩、滚锁、
   窄屏贴底 / 横屏居中的几何全部由 BohModal 承担。

   ⚠️ 两个「不能丢」的东西留在本文件里：
     ① `.shop-sheet-tokens`（挂在下层 body 容器上）—— 本组件挂到 body、不在
        `.store-page` 里，暗色档的 --boh-page-bg / --boh-text-primary 只由
        store-tokens.css 那一份提供（2026-11-02 用户截图报障「暗色下整块发光白卡」）；
     ② 「卡片钉住、只滚文字」的分区 —— 见模板头部注释（2026-11-10 用户报障）。 */

/* #head 槽 = 钉住不动的头部：标语 + 翻转卡片 + 关闭钮。
   关闭钮用绝对定位浮在卡片右上（原实现如此），所以这一层必须是 position: relative
   的定位上下文 —— 交给 #head 槽的 flex 包层会失去基准。
   🔴 底部那道渐变**不是装饰**：滚动发生在壳的 body 上，内容会紧贴卡片下沿"穿出"，
   看起来像卡片被切了一半。原来 dialog 有 overflow: hidden + 内层独立滚动区，天然
   有边界；现在用一条与弹窗底色同色的渐隐把这层边界补回来（滚动时必须看得出来
   "下面还有内容"，而不是"这里被截断了"）。 */
.payment-success-head {
  position: relative;
  width: 100%;
  padding: 31px 31px 0;
  text-align: center;

  /* 同 .payment-success-body：不依赖壳的继承色（见那处注释） */
  color: var(--boh-text-primary, #1d1d1f);
}

.payment-success-close {
  position: absolute;
  top: 14px;
  right: 14px;
  /* 浮在卡片之上，但不参与滚动（它在这一层，而滚动的是壳的 body） */
  z-index: 2;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--liquid-text-secondary);
  background: var(--liquid-bg-nested);
  cursor: pointer;
  transition:
    transform var(--duration-fast) var(--ease-out),
    background-color var(--duration-fast) var(--ease-out);
}
.payment-success-close:hover {
  background: var(--liquid-bg);
}
.payment-success-close:active {
  transform: scale(0.92);
}
.payment-success-kicker {
  flex: none;
  margin: 0 0 22px;
  color: var(--liquid-text-tertiary);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.08em;
}
.payment-card-scene {
  flex: none;
  width: min(344px, 100%);
  margin: 0 auto;
  perspective: 1000px;
}
.payment-card-flip {
  position: relative;
  width: 100%;
  aspect-ratio: 2.08 / 1;
  transform-style: preserve-3d;
  transition: transform 1700ms cubic-bezier(0.22, 0.92, 0.3, 1);
}
.payment-card-scene.is-flipping .payment-card-flip {
  transform: rotateY(360deg);
}
.payment-card-face {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 14px;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}
.payment-card-front {
  pointer-events: none;
}
.payment-card-front :deep(.points-card) {
  max-width: none;
  height: 100%;
}
.payment-card-back {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: 19px 20px;
  color: #fff;
  transform: rotateY(180deg);
  background: linear-gradient(135deg, #1d2735 0%, #344861 58%, #192938 100%);
  box-shadow: 0 14px 24px rgba(24, 40, 57, 0.22);
  text-align: left;
}
.payment-card-back::before {
  position: absolute;
  inset: 18px 0 auto;
  height: 26px;
  content: '';
  background: rgba(255, 255, 255, 0.12);
}
.payment-card-back-mark {
  position: relative;
  z-index: 1;
  width: 33px;
  height: 33px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #18334d;
  background: #fff;
}
.payment-card-back-brand {
  position: relative;
  z-index: 1;
  margin-top: auto;
  color: rgba(255, 255, 255, 0.7);
  font-size: 10px;
  font-weight: 700;
}
.payment-card-back strong {
  position: relative;
  z-index: 1;
  margin-top: 3px;
  font-size: 25px;
  line-height: 1.1;
  letter-spacing: 0;
}
.payment-card-back-order {
  position: absolute;
  right: 19px;
  bottom: 20px;
  color: rgba(255, 255, 255, 0.68);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
}
.payment-card-back-footer {
  position: absolute;
  right: 19px;
  top: 18px;
  color: rgba(255, 255, 255, 0.64);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.07em;
}
/* 文字区：**唯一可滚动的部分**。滚动本身由壳的 body 承担（flush 掉了内衬），
   这里只负责内衬与左右对齐。⚠️ 不要再给它 overflow-y —— 双层滚动容器会让
   「卡片钉住、只滚文字」的分区失效（滚动会落到内层，壳的 max-height 白写）。 */
.payment-success-body {
  padding: 12px 31px 28px;
  /* 🔴 顶部 24px 用 mask 渐隐，解决「文字从卡片下沿穿出被切断」。
     为什么不是别的做法（三条都试过，都有副作用）：
       ① head 加 ::after 渐变遮罩 —— 弹窗是半透明玻璃，遮罩会糊出可见白带，
          起点写成负值还会盖掉卡面下沿的「BOH」（实测）；
       ② head 加不透明页面色底 —— 头部变成一条实心白块，与玻璃弹窗形成硬色带，
          而且它管不到 body **内部**：裁切线在 body 顶边，文字照样从下面冒出来；
       ③ 只在 body 上部加 padding —— 裁切线仍在 body 顶边，间距只是把内容往下推，
          滚起来照样切。
     mask 不依赖任何底色，直接在裁切线附近把内容淡掉，玻璃质感一点不动。
     ⚠️ 用 -webkit-mask 双写（Safari 旧版仍要前缀）。 */

  text-align: center;
  /* 基色必须显式给：旧实现在 .payment-success-overlay 上写了
     `color: var(--boh-text-primary)`，整屏（含 h2）靠它继承。
     壳的 body 自带 --liquid-text-secondary（中灰），不加这条会让标题变灰字
     （实测 rgb(110,110,115)）—— 这是迁移最容易漏的一处。 */
  color: var(--boh-text-primary, #1d1d1f);
}
.payment-success-copy {
  margin-top: 23px;
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 260ms,
    transform 320ms ease 260ms;
}
.payment-success-copy.revealed,
.payment-success-details.revealed {
  opacity: 1;
  transform: none;
}
.payment-success-copy h2 {
  margin: 0;
  font-size: 25px;
  line-height: 1.2;
  letter-spacing: 0;
}
.payment-success-copy p {
  margin: 8px 0 0;
  color: color-mix(in srgb, var(--boh-text-primary, #6d7279) 64%, transparent);
  font-size: 14px;
}
/* 「待付款 / 积分已扣除」：结果页最该被一眼看到的一行状态。
   待付款用琥珀色（要办的事），已扣除用中性色（无需行动）。 */
.payment-success-state {
  display: inline-block;
  margin-bottom: 9px;
  padding: 2px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--boh-text-primary, #1d2735) 8%, transparent);
  color: color-mix(in srgb, var(--boh-text-primary, #1d2735) 72%, transparent);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.2px;
}
.payment-success-state.is-due {
  /* 语义色走全局真源（src/styles/themes/dark-mode.css 的 --boh-warning），
     不在组件里另写一份琥珀值 —— 深色档会自动翻亮，也不需要 data-theme 覆盖 */
  background: color-mix(in srgb, var(--boh-warning, #8a5a00) 14%, transparent);
  color: var(--boh-warning, #8a5a00);
}
/* 待收现金的说明：比正文重一档，因为这是"还要不要掏钱"的答案 */
.payment-success-copy .payment-success-due {
  margin-top: 6px;
  color: var(--boh-warning, #8a5a00);
  font-size: 13px;
  font-weight: 600;
}
.payment-success-details {
  margin: 20px 0 0;
  padding: 13px 15px;
  border: 1px solid color-mix(in srgb, var(--boh-text-primary, #4a5665) 12%, transparent);
  border-radius: 12px;
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  background: color-mix(in srgb, var(--boh-page-bg, #f6f8fa) 80%, transparent);
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 350ms,
    transform 320ms ease 350ms;
}
.payment-success-details div {
  min-width: 0;
  text-align: left;
}
.payment-success-details dt {
  color: color-mix(in srgb, var(--boh-text-primary, #858b92) 58%, transparent);
  font-size: 11px;
}
.payment-success-details dd {
  margin: 5px 0 0;
  overflow: hidden;
  color: var(--boh-text-primary, #333a42);
  font-size: 12px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.payment-success-details div + div {
  padding-top: 10px;
  border-top: 1px solid color-mix(in srgb, var(--boh-text-primary, #4a5665) 12%, transparent);
}

/* 订单号：完整显示 + 就地复制。截断的订单号没法报给管理员。 */
.payment-success-orderno {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  overflow: visible;
  white-space: normal;
}
.payment-success-orderno span {
  min-width: 0;
  overflow-wrap: anywhere;
  word-break: break-all;
  font-size: 12px;
  letter-spacing: 0.01em;
}
.payment-success-copy-btn {
  flex: none;
  padding: 1px 7px;
  border: 1px solid color-mix(in srgb, var(--boh-text-primary, #4a5665) 18%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--boh-text-secondary, #5d6269);
  font-size: 10px;
  font-weight: 400;
  cursor: pointer;
}
.payment-success-copy-btn:hover {
  color: var(--boh-text-primary, #1d2735);
}
/* 商品 / 寄往：成功页要能回答「买的是什么、寄给谁」 */
.payment-success-extra {
  margin: 12px 0 0;
  padding: 0 2px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  text-align: left;
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 380ms,
    transform 320ms ease 380ms;
}
.payment-success-extra p {
  display: flex;
  gap: 10px;
  margin: 0;
  color: var(--boh-text-primary, #333a42);
  font-size: 12px;
  line-height: 1.5;
}
.payment-success-extra span {
  flex: none;
  min-width: 32px;
  color: color-mix(in srgb, var(--boh-text-primary, #6d7279) 62%, transparent);
}
.payment-success-steps {
  margin: 14px 0 0;
  padding: 12px 13px;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  list-style: none;
  background: color-mix(in srgb, var(--boh-text-primary, #1d2735) 5%, transparent);
  text-align: left;
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 410ms,
    transform 320ms ease 410ms;
}
.payment-success-steps li {
  display: flex;
  flex-direction: column;
  gap: 1px;
  position: relative;
  padding-left: 14px;
}
.payment-success-steps li::before {
  content: '';
  position: absolute;
  top: 6px;
  left: 0;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--boh-brand-blue, var(--boh-accent));
}
.payment-success-steps strong {
  color: var(--boh-text-primary, #333a42);
  font-size: 12px;
  font-weight: 500;
}
.payment-success-steps span {
  color: color-mix(in srgb, var(--boh-text-primary, #6d7279) 66%, transparent);
  font-size: 11px;
  line-height: 1.5;
}
.payment-success-extra.revealed,
.payment-success-steps.revealed {
  opacity: 1;
  transform: none;
}
.payment-success-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 430ms,
    transform 320ms ease 430ms;
}
.payment-success-actions.revealed {
  opacity: 1;
  transform: none;
}
/* 邮件通知失败：就地说明，替代原来那条压在动画上的灵动岛。
   --boh-warning 只有暗色档在 themes/dark-mode.css 里定义，浅色走回退 #8a5a00
   （与 tokens.css 的浅色语义色一致）—— 不需要另写暗色规则。 */
.payment-success-note {
  margin: 12px 0 0;
  padding: 9px 11px;
  border-radius: 10px;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--boh-warning, #8a5a00);
  background: color-mix(in srgb, var(--boh-warning, #8a5a00) 10%, transparent);
  font-size: 12px;
  line-height: 1.5;
  text-align: left;
  opacity: 0;
  transform: translateY(7px);
  transition:
    opacity 320ms ease 430ms,
    transform 320ms ease 430ms;
}
.payment-success-note svg {
  flex: 0 0 auto;
  margin-top: 1px;
}
.payment-success-note.revealed {
  opacity: 1;
  transform: none;
}
.payment-success-confirm {
  width: 100%;
  min-height: 44px;
  border: 0;
  border-radius: 12px;
  /* 按钮与卡片互为反色：浅色是深底白字，暗色自动翻成浅底深字 */
  color: var(--boh-page-bg, #ffffff);
  background: var(--boh-text-primary, #1d2735);
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: filter 160ms ease;
}
.payment-success-confirm:hover {
  /* 用 brightness 而不是换一个底色：亮暗两档方向一致，也不必再补一个反色值 */
  filter: brightness(1.15);
}
.payment-success-confirm:active {
  transform: scale(0.985);
}
.payment-success-secondary {
  width: 100%;
  min-height: 42px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: color-mix(in srgb, var(--boh-text-primary, #1d2735) 62%, transparent);
  font-size: 13px;
  cursor: pointer;
}
.payment-success-secondary:hover {
  color: var(--boh-text-primary, #1d2735);
}
/* 进出场（fade + 上浮缩放）已交给壳的 boh-fade / boh-pop 预设；
   这里不再留第二份 —— 旧规则挂在 .payment-success-dialog 上，那个类已不存在。 */
@media (max-width: 440px) {
  /* 贴底 Sheet、圆角、安全区内衬全由壳的窄屏分支负责；
     这里只留本屏自己的两处收档（标语与卡背排版） */
  .payment-success-head {
    padding: 27px 22px 0;
  }
  .payment-success-body {
    /* 上部 12px 与基值一致：窄屏同样不能让滚动内容贴着卡面裁切（见基值那处注释） */
    padding: 12px 22px calc(22px + env(safe-area-inset-bottom));
  }
  .payment-success-kicker {
    margin-bottom: 19px;
  }
  .payment-card-back {
    padding: 16px 17px;
  }
  .payment-card-back strong {
    font-size: 22px;
  }
  .payment-card-back-order,
  .payment-card-back-footer {
    right: 16px;
  }
  .payment-card-back-footer {
    top: 15px;
  }
  .payment-card-back-order {
    bottom: 17px;
  }
}
/* 矮视口（横屏手机 / 小窗）：卡片与留白各收一档。
   390px 高的横屏里，原尺寸下「钉住的头」（留白 + 标语 + 卡片）就吃掉约 250px，
   滚动区只剩几十像素，等于把结果页又挤成"看不见内容"。
   padding 用带 safe-area 的表达式重写，不能直接写死 —— 竖屏手机同样命中这条。 */
@media (max-height: 620px) {
  .payment-success-head {
    padding: 20px 22px 0;
  }
  .payment-success-body {
    padding: 12px 22px calc(18px + env(safe-area-inset-bottom));
  }
  .payment-success-kicker {
    margin-bottom: 13px;
  }
  .payment-card-scene {
    width: min(260px, 100%);
  }
  .payment-success-copy {
    margin-top: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .payment-card-flip {
    transition-duration: 1ms;
  }
  .payment-card-scene.is-flipping .payment-card-flip {
    transform: rotateY(360deg);
  }
  .payment-success-copy,
  .payment-success-details,
  .payment-success-extra,
  .payment-success-steps,
  .payment-success-actions {
    transition-duration: 1ms;
  }
}
</style>
