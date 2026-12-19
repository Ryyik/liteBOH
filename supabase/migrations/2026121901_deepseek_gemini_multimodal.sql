-- 2026-12-19：把 DeepSeek 与 Gemini 系列模式标为多模态（开放图片附件入口）
--
-- 口径：V2 图片附件入口严格按 `bolek_model_configs.capability === 'multimodal'` 显示。
-- 覆盖：
--   · deepseek     = DeepSeek 4.1 Flash（modelscope / deepseek-ai/DeepSeek-V4.1-Flash-1017）
--   · gemini       = Gemini3.5Flash（gemini-3.5-flash）
--   · 38Flash      = Gemini3.8Flash（gemini-3.8-flash）
--   · intelligence = gemini-3.8-flash（同一 Gemini 3.8 Flash 模型）
-- 只改展示/准入能力，不动模型、厂商、倍率或档位。

begin;

update public.bolek_model_configs
set capability = 'multimodal',
    updated_at = now()
where status = 'active'
  and mode_id in ('deepseek', 'gemini', '38Flash', 'intelligence')
  and capability <> 'multimodal';

commit;
