// tests/unit/ai-chat-v2-theme.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/* plans/054 · Lane A 守卫：V2 的主题唯一真源是主站 theme-manager。
 *
 * 反证（改回旧行为任一必红）：
 *   · 把 `theme.ts` 改回写 `body.classList.toggle('dark')` / 读 `chat-demo:theme-preference` → 1/2 红；
 *   · 在 `index.tsx` 恢复 `classList.remove(..., 'dark', 'light', 'change-theme')` → 3 红；
 *   · 在 `settings.ts` 恢复 `themePreference` / `setThemePreference` → 4 红；
 *   · 在 SettingsDialog 恢复 ThemeSetting 渲染 → 5 红。
 */

const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const themeTs = read('src/islands/ai-chat/app/app/theme.ts');
const islandEntry = read('src/islands/ai-chat/index.tsx');
const settingsTs = read('src/islands/ai-chat/app/services/settings.ts');
const settingsDialog = read('src/islands/ai-chat/app/components/settings/SettingsDialog.tsx');

const stripLineComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const themeCode = stripLineComments(themeTs);

describe('plans/054 · Lane A：主题接主站', () => {
  it('theme.ts 只读主站主题（html[data-theme] / html.dark），不保存自己的主题偏好', () => {
    expect(themeCode).toContain("classList.contains('dark')");
    expect(themeCode).toContain("getAttribute('data-theme')");
    expect(themeCode).toContain("addEventListener('theme-changed'");
    expect(themeCode).toContain('MutationObserver');
    // 不再有 demo 自己的偏好键 / body dark-light 类写入
    expect(themeCode).not.toContain('chat-demo:theme-preference');
    expect(themeCode).not.toContain('themePreference');
    expect(themeCode).not.toMatch(/classList\.toggle\(\s*['"]dark['"]/);
    expect(themeCode).not.toMatch(/classList\.(add|remove)\([^)]*['"]dark['"]/);
    // 属性名只经 DARK_ATTR 常量（不散写字面量）
    expect(themeCode).toContain("DARK_ATTR = 'data-ds-dark-theme'");
    expect(themeCode.split("DARK_ATTR = 'data-ds-dark-theme'").length - 1).toBe(1);
    expect(themeCode).not.toContain('documentElement.style.colorScheme');
    expect(themeCode).not.toContain('documentElement.style.backgroundColor');
  });

  it('theme.ts 把暗色标记写为 body[data-ds-dark-theme]，清理时摘掉', () => {
    expect(themeCode).toContain("body.setAttribute(DARK_ATTR, 'dark')");
    expect(themeCode).toContain('body.removeAttribute(DARK_ATTR)');
    expect(themeCode).toContain('export const setupTheme');
    expect(themeCode).toContain('export const applySiteTheme');
  });

  it('岛入口不再写 body.dark/light/change-theme 与 html 样式（只保留 boh-ai-active 作用域类）', () => {
    const code = stripLineComments(islandEntry);
    expect(code).not.toContain("'change-theme'");
    expect(code).not.toMatch(/classList\.remove\(\s*'boh-ai-active',\s*'dark'/);
    expect(code).not.toContain('documentElement.style.backgroundColor');
    expect(code).not.toContain('documentElement.style.colorScheme');
    expect(code).toContain("document.body.classList.add('boh-ai-active')");
    expect(code).toContain('teardownTheme = setupTheme()');
    expect(code).toContain('teardownTheme?.()');
  });

  it('settings.ts 不再有 themePreference / setThemePreference', () => {
    expect(settingsTs).not.toContain('themePreference');
    expect(settingsTs).not.toContain('ThemePreference');
    expect(settingsTs).not.toContain('setThemePreference');
    // 旧键只作为迁移来源出现，不再作为读写键
    expect(settingsTs).toMatch(/themePreference:\s*'chat-demo:theme-preference'|legacy:/);
  });

  it('设置弹窗不再渲染主题选择（ThemeSetting / themeOptions 已移除）', () => {
    expect(settingsDialog).not.toContain('ThemeSetting');
    expect(settingsDialog).not.toContain('themeOptions');
    expect(settingsDialog).not.toContain('setThemePreference');
    expect(settingsDialog).not.toContain('avatarMenuSettingsDialogThemeSelect');
  });

  it('岛内 CSS 暗色选择器统一挂 body.boh-ai-active[data-ds-dark-theme]（不再有 body.dark / body.light）', () => {
    const cssFiles = walk(resolve(root, 'src/islands/ai-chat')).filter((f) => f.endsWith('.css'));
    for (const f of cssFiles) {
      const css = stripLineComments(readFileSync(f, 'utf8'));
      expect(css, `${f} 不应再写 body.dark`).not.toMatch(/body\.dark\b/);
      expect(css, `${f} 不应再写 body.light`).not.toMatch(/body\.light\b/);
    }
  });

  it('暗色 token 块仍挂在 body.boh-ai-active[data-ds-dark-theme]（岛根属性方案会让 portal 浮层丢变量）', () => {
    const themeCss = read('src/islands/ai-chat/app/app/theme.css');
    const n = (themeCss.match(/^body\.boh-ai-active\[data-ds-dark-theme\]\s*\{/gm) || []).length;
    expect(n).toBeGreaterThanOrEqual(2);
    // 不允许出现「dark token 挂 .boh-ai-root」的写法（portal 浮层继承不到）
    expect(themeCss).not.toContain('.boh-ai-root[data-ds-dark-theme] {');
  });
});
