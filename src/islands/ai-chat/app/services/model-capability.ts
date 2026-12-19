import { create } from 'zustand'

/**
 * 当前选中模型（`model`）与能力（`capability`，来自 `bolek_model_configs.capability`）。
 * 输入区据此决定是否渲染图片附件入口：只有 `multimodal` 才开放上传 / 拖拽 / 粘贴图片。
 * 默认 `chat`（保守值）：模型清单还没加载完时不允许附件。
 * `model` 改为响应式：`/model` 斜杠命令切换后选择器标签能立即刷新（不再靠重挂载）。
 */
export const useModelCapability = create<{ model: string; capability: string }>(() => ({
  model: '',
  capability: 'chat',
}))

export const setModelCapability = (capability: string) =>
  useModelCapability.setState({ capability: capability || 'chat' })

export const setModelState = (model: string, capability = 'chat') =>
  useModelCapability.setState({ model: model || '', capability: capability || 'chat' })
