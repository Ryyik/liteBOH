import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassLayer } from '@boh/glass-layer';
import { setChatModel } from '../../services/chat/store.js';

/**
 * 输入区的模型选择器（替代原来的「深度思考」按钮）。
 *
 * ⚠️ 为什么不是直接 `import GlassSelect from glass-select.tsx`：
 *    组件的 select 依赖 `@ui-sdk/react`（peer 要求 React ≥ 19）与 Tailwind 工具类，
 *    而 chat-demo 跑在 React 18.3.1、且没有 Tailwind 管线。
 *
 * 浮层用 **portal + fixed 定位**：composer 的 `.wrapper` 是 `overflow: hidden`，
 * 浮层留在原地会在竖屏被裁掉（实测 390×844 下 listbox 上沿 687 落在卡片外）。
 * portal 到 body 后不再受任何祖先裁剪，位置按触发器实时计算，并在滚动/缩放时更新。
 */

type ModelId = 'deepseek-flash' | 'deepseek-v4-pro';

const STORAGE_KEY = 'chat-demo:model';
const POPUP_MIN_WIDTH = 208;
const VIEWPORT_MARGIN = 8;

const OPTIONS: { value: ModelId; label: string; hint: string }[] = [
  { value: 'deepseek-flash', label: 'DeepSeek Flash', hint: '快速' },
  { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', hint: '增强' },
];

type Anchor = { left: number; top: number; bottom: number; width: number; place: 'up' | 'down' };

export const ModelSelect = () => {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [model, setModel] = useState<ModelId>(() =>
    localStorage.getItem(STORAGE_KEY) === 'deepseek-v4-pro' ? 'deepseek-v4-pro' : 'deepseek-flash',
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  // 打开期间跟随触发器重算位置（滚动、旋转、软键盘顶起都会变）
  useEffect(() => {
    if (!open) return;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(
        Math.max(rect.width, POPUP_MIN_WIDTH),
        window.innerWidth - VIEWPORT_MARGIN * 2,
      );
      const left = Math.min(
        Math.max(VIEWPORT_MARGIN, rect.left),
        window.innerWidth - width - VIEWPORT_MARGIN,
      );
      // 上方放不下就翻到下方，避免在视口顶部被推出屏幕
      const estimatedHeight = 12 + OPTIONS.length * 36 + 8;
      const place = rect.top - VIEWPORT_MARGIN >= estimatedHeight ? 'up' : 'down';
      setAnchor({ left, top: rect.top, bottom: rect.bottom, width, place });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popupRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const choose = (value: ModelId) => {
    setModel(value);
    setChatModel(value);
    setOpen(false);
  };

  const current = OPTIONS.find((option) => option.value === model) || OPTIONS[0];

  return (
    <div style={{ position: 'relative' }}>
      <button
        ref={triggerRef}
        type="button"
        data-glass-host
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="选择模型"
        onClick={() => setOpen((value) => !value)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          height: 32,
          padding: '0 12px',
          borderRadius: 999,
          border: '1px solid rgba(0,0,0,.08)',
          background: '#fff',
          color: '#1d1d1f',
          fontSize: 13,
          fontWeight: 500,
          cursor: 'pointer',
          maxWidth: '100%',
        }}
      >
        <GlassLayer material="tinted" refraction={0} />
        <span
          style={{
            position: 'relative',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {current.label}
        </span>
        <svg
          aria-hidden
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          style={{ opacity: 0.5, position: 'relative', flexShrink: 0 }}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && anchor
        ? createPortal(
            <div
              ref={popupRef}
              data-glass-host
              role="listbox"
              style={{
                position: 'fixed',
                left: anchor.left,
                top: anchor.place === 'up' ? anchor.top - 6 : anchor.bottom + 6,
                transform: anchor.place === 'up' ? 'translateY(-100%)' : undefined,
                width: anchor.width,
                zIndex: 60,
                borderRadius: 16,
                padding: 6,
                border: '1px solid rgba(0,0,0,.08)',
                background: '#fff',
              }}
            >
              <GlassLayer material="clear" refraction={0} />
              {OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === model}
                  onClick={() => choose(option.value)}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    width: '100%',
                    padding: '8px 10px',
                    border: 0,
                    borderRadius: 10,
                    background: option.value === model ? 'rgba(0,0,0,.06)' : 'transparent',
                    color: '#1d1d1f',
                    fontSize: 13,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>{option.label}</span>
                  <span style={{ opacity: 0.45, fontSize: 11 }}>{option.hint}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
};
