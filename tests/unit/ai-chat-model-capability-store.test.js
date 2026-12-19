import { describe, it, expect } from 'vitest';
import {
  useModelCapability,
  setModelCapability,
  setModelState,
} from '../../src/islands/ai-chat/app/services/model-capability.ts';

describe('模型选择响应式 store（/model 与 ModelSelect 共享）', () => {
  it('setModelState 同时写 model 与 capability；setModelCapability 只改能力', () => {
    setModelState('boh:deepseek', 'chat');
    expect(useModelCapability.getState()).toEqual({ model: 'boh:deepseek', capability: 'chat' });
    setModelState('boh:gemini', 'multimodal');
    expect(useModelCapability.getState()).toEqual({
      model: 'boh:gemini',
      capability: 'multimodal',
    });
    setModelCapability('');
    expect(useModelCapability.getState()).toEqual({ model: 'boh:gemini', capability: 'chat' });
  });
});
