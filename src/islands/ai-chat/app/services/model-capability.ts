import { create } from 'zustand'

/**
 * 当前选中模型的能力（`bolek_model_configs.capability`）。
 * 输入区据此决定是否渲染图片附件入口：只有 `multimodal` 才开放上传 / 拖拽 / 粘贴图片。
 * 默认 `chat`（保守值）：模型清单还没加载完时不允许附件。
 */
export const useModelCapability = create<{ capability: string }>(() => ({ capability: 'chat' }))

export const setModelCapability = (capability: string) =>
  useModelCapability.setState({ capability: capability || 'chat' })
