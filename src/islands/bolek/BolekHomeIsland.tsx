import { useEffect, useRef, useState } from 'react';

import { createAvatarEngine } from '@/views/Bolek/Bolek/components/activity-avatar-engine.js';
import { resolveAutoGrowHeight } from '@/composables/useAutoGrowTextarea.js';
/* 竖屏底栏同款材质：原版 WebGL2 液态玻璃（`UserSpaceBottomNav` 用的也是它）。
   宿主加 `data-glass-host`，玻璃自己插 canvas 垫在最底层，首帧后给宿主
   `data-glass-ready`，宿主原背景/边框/投影由原版 CSS 让位。 */
import GlassLayer from '@/components/liquid-glass/glass-layer.tsx';

import './bolek-home.css';

/**
 * BolekHomeIsland.tsx — 博莱克 AI 页**空态**的 React 岛（2026-12-13）
 *
 * 用户口径：空态 = 博莱克的形象（方块头像）+ 一个液态玻璃输入框，其余元素一律不要。
 *
 * 边界（与 AiQuotaConfigConsole / SubscriptionFanIsland 同一套规矩）：
 * · **纯受控视图**：文字只在本组件内（输入框是草稿，不属于会话状态）；点发送后把整段
 *   交给 Vue 侧 `onSend(text)`，由壳的唯一发送闸门（`handleSend`）解析斜杠命令并发消息。
 * · **不发请求、不读 store、不碰 supabase** —— 会话/模式/工具全在 Vue 引擎里。
 * · 头像复用 `activity-avatar-engine.js`（框架无关的 canvas 状态机），这里只负责挂载与
 *   `pause/resume/destroy`；颜色由引擎常量决定（黑身白五官，不随主题反转）。
 * · 高度增长的**口径仍在 `useAutoGrowTextarea.js`**：这里只调它的纯函数
 *   `resolveAutoGrowHeight`，不另立一套像素阈值（AGENTS「不加第 5 份自研增高」）。
 */

export type BolekHomeIslandProps = {
  /** 输入框占位文案（Vue 的 composerPlaceholder，按形态/压缩态切换） */
  placeholder: string;
  /** 生成中 / 压缩上下文时禁止再发 */
  disabled?: boolean;
  /** 系统或站点关掉动效：头像停在静帧 */
  reduced?: boolean;
  /** 不可见（空态已结束 / 路由失活）时停 rAF，避免后台空转 */
  paused?: boolean;
  /** 全局 AI 偏好 enterToSend：false 时改为 Cmd/Ctrl+Enter 发送（与壳 handleEnter 同口径） */
  enterToSend?: boolean;
  /** 触屏/粗指针：Enter 固定换行，只能点发送按钮 */
  coarsePointer?: boolean;
  onSend: (text: string) => void;
};

/** canvas 边长（不是「头看起来多大」：引擎里头约占画布 65%，150 ⇒ 头约 98px）。 */
const AVATAR_SIZE = 150;

const SendIcon = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 19V5" />
    <path d="m5 12 7-7 7 7" />
  </svg>
);

export default function BolekHomeIsland({
  placeholder,
  disabled = false,
  reduced = false,
  paused = false,
  enterToSend = true,
  coarsePointer = false,
  onSend,
}: BolekHomeIslandProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const engineRef = useRef<ReturnType<typeof createAvatarEngine> | null>(null);
  const [value, setValue] = useState('');
  const canSend = !disabled && value.trim().length > 0;

  /* 头像：只在 reduced 变化时重建（canvas 的 width/height 是引擎构造时写死的）。 */
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return undefined;
    const engine = createAvatarEngine({ canvas: el, size: AVATAR_SIZE });
    engine.setState('idle');
    engineRef.current = engine;
    if (reduced) {
      engine.pause();
      engine.renderStatic();
    }
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [reduced]);

  /* 可见性 / 动效开关 → 暂停或续跑（KeepAlive 失活、空态结束后都不该继续画）。 */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (paused || reduced) {
      engine.pause();
      engine.renderStatic();
    } else {
      engine.resume();
    }
  }, [paused, reduced]);

  /* 多字扩展：height 归 auto 再读 scrollHeight，上限取 CSS 的 max-height
     （口径见 useAutoGrowTextarea.js，这里不写第二份像素值）。 */
  const fitHeight = () => {
    const el = inputRef.current;
    if (!el) return;
    const style = window.getComputedStyle(el);
    const maxHeight = Number.parseFloat(style.maxHeight);
    const savedPlaceholder = el.value ? null : el.placeholder;
    if (savedPlaceholder) el.placeholder = '';
    el.style.height = 'auto';
    const next = resolveAutoGrowHeight({
      scrollHeight: el.scrollHeight,
      paddingTop: Number.parseFloat(style.paddingTop) || 0,
      paddingBottom: Number.parseFloat(style.paddingBottom) || 0,
      borderTop: Number.parseFloat(style.borderTopWidth) || 0,
      borderBottom: Number.parseFloat(style.borderBottomWidth) || 0,
      boxSizing: style.boxSizing,
      maxHeight,
    });
    el.style.height = `${next}px`;
    if (savedPlaceholder) el.placeholder = savedPlaceholder;
  };

  useEffect(() => {
    fitHeight();
  }, [value]);

  const submit = () => {
    if (!canSend) return;
    const text = value.trim();
    setValue('');
    onSend(text);
  };

  return (
    <div className="bohx-home" data-boh-home="empty">
      <div className="bohx-avatar">
        <canvas ref={canvasRef} className="bohx-avatar-canvas" aria-hidden="true" />
      </div>

      <form
        className="bohx-composer"
        data-glass-host=""
        data-glass-engine="1"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <GlassLayer material="clear" tint={0.5} swell={false} />
        <textarea
          ref={inputRef}
          className="bohx-input"
          rows={1}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          aria-label="给博莱克发消息"
          onChange={(event) => {
            setValue(event.target.value);
            fitHeight();
          }}
          onKeyDown={(event) => {
            // 与壳 handleEnter 同口径：输入法组字不拦；触屏固定 Enter 换行（发送只能点按钮）；
            // enterToSend=true 时 Enter 发送 / Shift+Enter 换行，false 时 Cmd/Ctrl+Enter 发送。
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) {
              return;
            }
            if (coarsePointer) return;
            if (enterToSend ? event.shiftKey : !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            submit();
          }}
        />
        <button type="submit" className="bohx-send" disabled={!canSend} aria-label="发送">
          <SendIcon />
        </button>
      </form>
    </div>
  );
}
