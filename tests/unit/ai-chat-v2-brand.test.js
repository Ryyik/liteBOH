// tests/unit/ai-chat-v2-brand.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk('src/islands/ai-chat').filter((f) => /\.(ts|tsx)$/.test(f));
const read = (p) => readFileSync(p, 'utf8');
describe('V2 品牌与登录引导', () => {
  it('无 DeepSeek 外链', () => {
    expect(files.filter((f) => /deepseek\.com/i.test(read(f)))).toEqual([]);
  });
  it('用量卡使用新文案并带登录引导', () => {
    const s = read('src/islands/ai-chat/app/components/settings/UsageSetting.tsx');
    expect(s).toContain('登录后使用更强的 Bolek');
    expect(s).toMatch(/openSiteLogin/);
    expect(s).not.toContain('更强大的 Bolek');
  });
  it('AssistantMessage 不再有 TOP_UP_URL', () => {
    expect(read('src/islands/ai-chat/app/components/messages/AssistantMessage.tsx')).not.toMatch(
      /TOP_UP_URL|platform\.deepseek/,
    );
  });
});
