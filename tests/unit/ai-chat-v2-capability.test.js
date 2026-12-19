// tests/unit/ai-chat-v2-capability.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(`src/islands/ai-chat/app/${p}`, 'utf8');
describe('能力门控与假开关清理', () => {
  it('RuntimeModel 透传 capability 且按 multimodal 判定', () => {
    const t = readFileSync('src/utils/ai/transport.ts', 'utf8');
    expect(t).toMatch(/capability:\s*string/);
    expect(t).toMatch(/MULTIMODAL_MODE_FALLBACK/);
    expect(t).toMatch(/\?\s*'multimodal'\s*:/);
  });
  it('输入区不再渲染智能搜索开关', () => {
    const c = read('components/chatInput/ChatInput.tsx');
    expect(c).not.toMatch(/aria-label=\{t\('search'\)\}/);
    expect(c).not.toMatch(/setSearch\(/);
  });
  it('上传按钮只在 multimodal 时渲染', () => {
    const c = read('components/chatInput/ChatInput.tsx');
    expect(c).toMatch(/useModelCapability/);
    expect(c).toMatch(/canAttachImages\s*&&/);
    expect(c).not.toMatch(/const thinking = useSettings/);
  });
});
