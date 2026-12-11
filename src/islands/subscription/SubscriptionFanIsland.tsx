import GlassActionButton from '@/components/liquid-glass/glass-action-button';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';

import './subscription-fan.css';

/**
 * 订阅页扇形卡组 · React 玻璃岛（2026-12-11，用户侧第一个整页局部岛）
 *
 * 挂载方是 `src/components/SubscriptionPlans.vue` 的薄壳（仅路由宿主
 * `src/views/user-center/Subscription/index.vue` 传 `:react-stage="true"`；内嵌宿主
 * `AssetsHubPanel.vue` 保持 100% Vue）。Vue 仍持有全部业务状态与交互逻辑：
 * 钉住滚动 / 翻页指数平滑 / active-index / 静态降级 / 计费周期 / 价格 tween /
 * 下单与试用 / 问答 / 弹层 —— 本组件只是**受控视图**。
 *
 * 四条刻意取舍（与 AiQuotaConfigConsole / GlassSurface 同一套规矩）：
 * 1. 不新增任何滚动监听：钉住与翻页是 Vue 每帧写 `.fan-pin / .fan-sticky` 的内联
 *    高度与 `.fan-card` 的内联 transform；本岛不碰这两个节点，只按 props 画内容。
 * 2. 不新增 `supabase.from/rpc`：订阅 / 试用全部经 Vue 侧 `utils/api/subscription-api`。
 * 3. 玻璃只在**按钮**：扇形里只有**主位卡**用官方 `GlassActionButton`（tinted 蓝色胶囊 +
 *    独立水滴，按下融化、成功打勾）；后排卡用同色平面胶囊 —— 玻璃水滴会画到宿主外，
 *    被前一张卡裁出缺口。点后排平面按钮先把卡翻到主位。静态单列（无叠压）时四张都用玻璃。
 *    卡片本身保持实色。
 * 4. 类名双写：`fan-pin` / `plan-card` 等原始类名保留（Vue 的 paintFan 与 27 条
 *    订阅探针按它们取节点），样式全部只由 `sub-*` 前缀选择器承担 —— Vue 的
 *    scoped 规则带 `[data-v]`，对 React DOM 本来就不生效。
 */

export type FanPlanView = {
  code: string;
  name: string;
  featured: boolean;
  /** 已格式化的价格串（tween 中的当前值，Vue 每帧写回） */
  priceText: string;
  /** 年付时的「相当于 N 积分 / 月 · 」；空串 = 不显示 */
  monthlyNote: string;
  /** 年付时的「省 N 积分」；空串 = 不显示 */
  saveText: string;
  features: string[];
  buttonText: string;
  /** CTA 视觉态（Vue 的 plan.status） */
  isActiveStatus: boolean;
  isBlocked: boolean;
  disabled: boolean;
  /** 档位圆点色（Vue 的 TIER_DOT_COLORS） */
  tierColor: string;
  /** 是否当前主卡（Vue 每帧按指数平滑后的 f 取整） */
  active: boolean;
};

export type SubscriptionFanIslandProps = {
  plans: FanPlanView[];
  activeIndex: number;
  activeName: string;
  counter: string;
  billingToggleLabel: string;
  perText: string;
  /** >0 = 价格数字向上滑入，<0 = 向下滑入（与 Vue 的 priceDir 同号） */
  priceDir: number;
  /** 计费周期切换次数；0 = 初次渲染不做价格入场动画 */
  priceTick: number;
  billingCycle: string;
  /** reduced-motion / 过矮视口 → Vue 同步的静态单列 */
  fanStatic: boolean;
  hintShow: boolean;
  onJump: (index: number) => void;
  onCardClick: (index: number) => void;
  onToggleBilling: () => void;
  /** 返回 false / reject = 未完成（取消、积分不足、未登录），按钮回落「重试」。 */
  onSubscribe: (code: string) => unknown;
};

/* 开通成功的官方扫波：从按钮中心起，页面先倾身再扫过（与 Action Button 的 sweep 同一套
   glass-sweep）。付款已完成才调用，避免确认弹窗期间整页一直倾着。 */
const SUBSCRIBE_SWEEP_COLORS = ['#0b3fb8', '#0a6cff', '#5aa9ff', '#d6e9ff'];
function whenSubscribeModalGone() {
  return new Promise<void>((resolve) => {
    const tick = () => {
      if (!document.querySelector('.modal-overlay')) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  });
}
function playSubscribeSweep(host: Element) {
  // 等确认弹窗退场，再让成功态落一帧；倾身与扫波都作用在已经更新的页面上
  void whenSubscribeModalGone().then(() => {
    if (!host.isConnected) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        sweepPage({
          ...sweepFrom(host, 'center'),
          work: Promise.resolve(true),
          colors: SUBSCRIBE_SWEEP_COLORS,
        });
      });
    });
  });
}

const ICON_PROPS = {
  width: 13,
  height: 13,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const ChevronDown = ({ size = 13 }: { size?: number }) => (
  <svg {...ICON_PROPS} width={size} height={size} aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const CheckMark = () => (
  <svg {...ICON_PROPS} aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export default function SubscriptionFanIsland({
  plans,
  activeIndex,
  activeName,
  counter,
  billingToggleLabel,
  perText,
  priceDir,
  priceTick,
  billingCycle,
  fanStatic,
  hintShow,
  onJump,
  onCardClick,
  onToggleBilling,
  onSubscribe,
}: SubscriptionFanIslandProps) {
  const priceAnimClass =
    priceTick > 0 ? (priceDir >= 0 ? ' sub-price-in-next' : ' sub-price-in-prev') : '';

  return (
    <div
      className={`sub-fan-pin fan-pin${fanStatic ? ' is-static' : ''}`}
      aria-label="会员套餐"
    >
      <div className="sub-fan-sticky fan-sticky">
        <div className="sub-fan-head fan-head">
          <p className="sub-fan-name fan-name">
            <span>{activeName}</span>
          </p>
          <div className="sub-fan-head-right fan-head-right">
            <span className="sub-fan-counter fan-counter">{counter}</span>
            <span className="sub-fan-dots fan-dots" role="tablist" aria-label="计划切换">
              {plans.map((plan, index) => (
                <button
                  key={plan.code}
                  type="button"
                  role="tab"
                  aria-selected={activeIndex === index}
                  aria-label={plan.name}
                  className={`no-press${activeIndex === index ? ' on' : ''}`}
                  onClick={() => onJump(index)}
                />
              ))}
            </span>
            {/* 年付切换并进卡区头部（与 Vue 模板同位置、同文案） */}
            <button
              type="button"
              className="sub-billing-toggle billing-toggle no-press"
              onClick={onToggleBilling}
            >
              <span>{billingToggleLabel}</span>
              <ChevronDown />
            </button>
          </div>
        </div>
        <div className="sub-fan-stage fan-stage">
          {plans.map((plan, index) => {
            return (
              <article
                key={plan.code}
                className={`sub-plan-card plan-card sub-fan-card fan-card${plan.featured ? ' is-featured featured' : ''}${plan.active ? ' is-active' : ''}`}
                data-fan-i={index}
                onClick={(event) => {
                  // 官方 Action Button 内部自己吃掉点击（onClickCapture 会连它自己的
                  // onClick 一起掐断），所以在卡片层按来源放行。
                  if ((event.target as Element).closest('.sub-pay-glass')) return;
                  onCardClick(index);
                }}
              >
                <div className="sub-plan-head plan-head">
                  <h2>
                    <span
                      className="sub-tier-dot tier-dot"
                      style={{ '--tier-hue': plan.tierColor } as React.CSSProperties}
                      aria-hidden="true"
                    />
                    {plan.name}
                  </h2>
                  {plan.featured ? (
                    <p>
                      <span className="sub-rec-inline rec-inline">最受欢迎</span>
                    </p>
                  ) : null}
                </div>
                <div className="sub-price price" aria-live="polite">
                  <strong
                    key={`${billingCycle}-${plan.code}`}
                    className={`sub-price-num price-num${priceAnimClass}`}
                  >
                    {plan.priceText}
                  </strong>
                  <span className="sub-price-per price-per">{perText}</span>
                </div>
                <p className="sub-price-note price-note">
                  {plan.monthlyNote ? (
                    <>
                      <span>{plan.monthlyNote}</span>
                      <span key={billingCycle} className="sub-save-badge save-badge sub-pop">
                        {plan.saveText}
                      </span>
                    </>
                  ) : (
                    <span>&nbsp;</span>
                  )}
                </p>
                {/* 权益在上、订阅按钮在最下方 */}
                <ul className="sub-benefits benefits">
                  {plan.features.map((item) => (
                    <li key={item}>
                      <span className="sub-tick tick" aria-hidden="true">
                        <CheckMark />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
                {plan.active || fanStatic ? (
                  <GlassActionButton
                    material="tinted"
                    size="lg"
                    type="button"
                    disabled={plan.disabled}
                    data-plan={plan.code}
                    pendingLabel="处理中"
                    successLabel="已开通"
                    errorLabel="重试"
                    className={`sub-pay-glass subscribe bg-[#0071e3] text-white${plan.isActiveStatus ? ' is-active active' : ''}${plan.isBlocked ? ' is-ghost ghost' : ''}`}
                    onAction={() =>
                      Promise.resolve(onSubscribe(plan.code)).then((done) => {
                        if (done !== true) throw new Error('subscription-not-completed');
                        const host = document.querySelector(
                          `.sub-pay-glass[data-plan="${CSS.escape(plan.code)}"]`,
                        );
                        if (host) playSubscribeSweep(host);
                      })
                    }
                  >
                    {plan.buttonText}
                  </GlassActionButton>
                ) : (
                  /* 扇形后排卡只用平面胶囊：玻璃的水滴会画到宿主外，被前一张卡裁出缺口。
                     点它先把卡翻到主位，玻璃支付按钮在翻到位后再出现。 */
                  <button
                    type="button"
                    className={`sub-pay-flat subscribe${plan.isActiveStatus ? ' is-active active' : ''}${plan.isBlocked ? ' is-ghost ghost' : ''}`}
                    disabled={plan.disabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      onCardClick(index);
                    }}
                  >
                    {plan.buttonText}
                  </button>
                )}
              </article>
            );
          })}
        </div>
        {fanStatic ? null : (
          <button
            type="button"
            className={`sub-fan-hint fan-hint no-press${hintShow ? ' show' : ''}`}
            aria-label="向下滚动翻页，查看下一个档位"
            onClick={() => onJump(1)}
          >
            <span>向下滚动 · 翻一页</span>
            <ChevronDown size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
