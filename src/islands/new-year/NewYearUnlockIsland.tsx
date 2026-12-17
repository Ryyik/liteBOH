import { useLayoutEffect, useRef } from 'react';
import GlassSlideToConfirm from '@/components/liquid-glass/glass-slide-to-confirm';
import { pullPage } from '@/components/liquid-glass/glass-sweep';
import './new-year-unlock.css';

/**
 * 新年页开屏「解锁」· React 玻璃岛（2026-12-17）
 *
 * 用官方 `GlassSlideToConfirm`（glass-slide-to-confirm.tsx，逐字节 vendor）：
 * 毛玻璃拇指滑到尽头 → onConfirm → Vue 壳用官方 `glass-sweep` 的波从拇指起波，
 * 把 2026 锁屏页「扫」成 2027 封面（见 views/NewYear/index.vue 的 unlockNow）。
 *
 * 三条与其它 React 岛一致的规矩：
 * 1. 受控视图：解锁后的业务状态（锁定标记 / 页面切换）全在 Vue 壳，本组件只画滑块并回调；
 * 2. 拖动时整页倾身：`pullPage(slider, 'center')` 与 `sweepFrom(control, 'center')`
 *    同一方向 —— 否则拖到位松手那一下页面会先弹回去再起波；
 * 3. 失败安静回落：无 WebGL2 / `?glass=0` / 模块加载失败时 Vue 壳显示纯文字按钮，
 *    不在这里兜底；
 * 4. `data-sweep-keep=""` 标出倾身绕开的盒子（外圈留白给拇指投影，见 CSS padding），
 *    否则 `sweepFrom` 只量轨道、投影会被倾身快照切边。
 */

export type NewYearUnlockIslandProps = {
  /** 轨道里的指令文案（也是 slider 的 aria-label） */
  label: string;
  pendingLabel: string;
  successLabel: string;
  /** 滑到尽头时调用；返回 Promise 则保持 pending 直到落定（Vue 壳的 sweepTurn） */
  onUnlock: () => unknown;
};

export default function NewYearUnlockIsland({
  label,
  pendingLabel,
  successLabel,
  onUnlock,
}: NewYearUnlockIslandProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const slider = hostRef.current?.querySelector('[role="slider"]');
    if (!slider) return undefined;
    // 拖动期整页向拇指倾身（与 sweepFrom(control, 'center') 同向）；卸载即撤
    return pullPage(slider, 'center');
  }, []);

  return (
    <div ref={hostRef} className="boh-island ny-unlock" data-ny-unlock-island data-sweep-keep="">
      <GlassSlideToConfirm
        size="xl"
        fill
        mirror
        fillClassName="bg-[#0d0d0d] text-white"
        pendingLabel={pendingLabel}
        successLabel={successLabel}
        resetAfter={0}
        onConfirm={onUnlock}
      >
        {label}
      </GlassSlideToConfirm>
    </div>
  );
}
