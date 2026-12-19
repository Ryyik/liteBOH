import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectList,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';

import {
  GlassPopupAnchor,
  GlassPopupSurface,
  useGlassPopup,
} from '@/components/liquid-glass/glass-popup.tsx';
import { getChatModel, setChatModel } from '../../services/chat/store.js';
import { useModelCapability } from '../../services/model-capability.js';
import { loadRuntimeModels } from '../../services/api/boh-transport.js';

/**
 * 输入区的模型选择器 —— **官方液态玻璃 Select**（2026-12-18 用户口径：
 * 「使用官方的 select 组件，确保动画也一样，直接用组件」）。
 *
 * 和 `src/components/liquid-glass/glass-select.tsx` 是同一套积木，只换了触发器尺寸：
 *   官方 `GlassSelect` 的触发器写死 `h-12` + 上方 `SelectLabel`，塞进输入区底行
 *   （行高 32px）会把整行撑高；所以这里直接用它的三个官方件
 *   `@ui-sdk/react/select` + `GlassPopupAnchor` + `GlassPopupSurface`，
 *   动效（涌出 / 颈部拉伸断开 / 选项依次进场）与官方完全一致，不再有自建 portal 版本。
 *
 * 颜色不写 Tailwind 的 `dark:`（本页暗色走 demo 的 `body.dark` / `data-ds-dark-theme`，
 * 与主站 `[data-theme='dark']` 不是一套），统一收在 `ai-chat-page.css` 的
 * `.boh-ai-model-select__*` 里，用 demo 自己的设计 token。
 */

type Option = {
  value: string;
  label: string;
  /** 模型能力（chat | multimodal …）：非 multimodal 不渲染图片附件入口 */
  capability: string;
  /** 额度倍率（1.05 = 1.05 倍扣额度）；null 表示配置里没给 */
  multiplier: number | null;
  /** 一句话简介 */
  tagline: string;
  /** 最低可用档位 */
  minTier: string;
};

const STORAGE_KEY = 'boh-ai-chat:model';

export const ModelSelect = () => {
  /* ⚠️ 不能 `matchWidth`：官方 GlassSelect 的触发器固定 w-64(256px)，等宽没问题；
     我们的触发器是按内容宽（「Balance」约 110px），等宽会让长模型名折行、行高撞在一起
     （2026-12-18 实测：列表只剩 110px 宽，文字两行叠在一起）。 */
  const popup = useGlassPopup();
  const [options, setOptions] = useState<Option[]>([]);
  const storeModel = useModelCapability((state) => state.model);
  const model = storeModel || getChatModel() || '';

  /* 模型清单：运行时真源（`list_public_bolek_modes`），失败就保持空，不伪造选项。 */
  useEffect(() => {
    let cancelled = false;
    void loadRuntimeModels().then((models) => {
      if (cancelled) return;
      const next = models.map((item) => {
        // DeepSeek 只显示「DeepSeek」：不暴露渠道/档位备注（原配置名「DeepSeek 4.1 Flash」与
        // tagline「魔搭免费额度 · …」属于运营备注，不进模型选择器）。
        const isDeepSeek = /deepseek/i.test(`${item.id} ${item.name || ''}`);
        return {
          value: item.id,
          label: isDeepSeek ? 'DeepSeek' : item.name || item.id,
          capability: item.capability || 'chat',
          multiplier: item.quotaMultiplier,
          tagline: isDeepSeek ? '' : item.tagline,
          minTier: item.minTier,
        };
      });
      setOptions(next);
      if (!next.length) return;
      const stored = localStorage.getItem(STORAGE_KEY) || getChatModel();
      const hit = next.find((option) => option.value === stored) || next[0];
      setChatModel(hit.value, hit.capability);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const choose = (value: string | null) => {
    const next = value || '';
    const hit = options.find((option) => option.value === next);
    if (!hit) {
      setChatModel('', 'chat');
      return;
    }
    setChatModel(hit.value, hit.capability);
  };

  return (
    <Select value={model || null} onValueChange={(next: unknown) => choose(next as string | null)}>
      {/* 触发器宽度随模型名自适应，上限写在 ai-chat-page.css（`max-width`）：
          文案超长时 SelectValue 的 truncate 出省略号；玻璃画布由 ResizeObserver 跟着宿主矩形重画。 */}
      <SelectTrigger
        data-glass-host=""
        aria-label="选择模型"
        className="boh-ai-model-select__trigger relative flex h-8 cursor-pointer items-center rounded-full border text-[13px] font-medium outline-none select-none"
      >
        <GlassPopupAnchor popup={popup} />
        <SelectValue className="boh-ai-model-select__value min-w-0 flex-1 truncate text-center" />
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-3 shrink-0 opacity-50"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </SelectTrigger>

      <SelectContent
        data-glass-popup=""
        data-glass-skip=""
        sideOffset={10}
        className="boh-ai-model-select__list max-w-[320px] min-w-[264px] rounded-3xl p-1.5 text-[14px] outline-none"
      >
        <GlassPopupSurface popup={popup} />
        <SelectList className="boh-ai-model-select__scroll max-h-[336px] overflow-y-auto overscroll-contain rounded-[18px] outline-none">
          {options.length ? (
            options.map((option, index) => (
              <SelectItem
                key={option.value}
                value={option.value}
                /* 触发器只显示模式名：不给 label 时 SelectValue 会把整段 children
                   （模式名 + 简介）一起塞进胶囊，实测溢出成「Balance日常推荐…」。 */
                label={option.label}
                style={{ '--glass-i': index } as CSSProperties}
                className="boh-ai-model-select__item relative flex cursor-pointer items-center rounded-2xl px-3.5 font-medium outline-none select-none data-[selected]:font-semibold"
              >
                {/* 倍率是「同一句话按几倍扣额度」，属于选择模型的必要信息，摊在选项右侧；
                    档位要求（minTier）只放到 title 里，避免行内信息过密。 */}
                <span
                  className="flex w-full min-w-0 items-center justify-between gap-3"
                  title={option.minTier ? `最低档位：${option.minTier}` : undefined}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{option.label}</span>
                    {option.tagline ? (
                      <span className="boh-ai-model-select__tagline truncate">
                        {option.tagline}
                      </span>
                    ) : null}
                  </span>
                  {option.multiplier !== null ? (
                    <span className="boh-ai-model-select__badge shrink-0">
                      ×{option.multiplier}
                    </span>
                  ) : null}
                </span>
              </SelectItem>
            ))
          ) : (
            <div className="boh-ai-model-select__empty px-3.5 py-2 text-[12px]">
              正在读取可用模型…
            </div>
          )}
        </SelectList>
      </SelectContent>
    </Select>
  );
};
