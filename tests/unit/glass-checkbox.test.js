import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 官方玻璃复选框（controls/Checkbox.tsx）接入守卫（2026-12-10）
 *
 * 这一件与 Switch 共用同一套 `controls/glass/*` 运行时（手写 WebGL2，不引 three），
 * 所以真正容易出错的不是「画得对不对」，而是**点击语义**：
 * 协议文案里有链接、兜底形态是原生 input、玻璃形态是 `<button role="checkbox">`，
 * 三条路径交叠时很容易「点一次、切两次、等于没切」。
 */
const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

describe('玻璃复选框 · vendored 控件', () => {
  it('Controls/Checkbox.tsx 逐字节 = 官方 registry 那份', () => {
    expect(gitBlobSha(read('src/components/liquid-glass/controls/Checkbox.tsx'))).toBe(
      '8ced9631ff329f2556160a60f25608edd67fa144',
    );
  });

  it('复用 Switch 那套 glass 运行时（没有第二份 WebGL 实现）', () => {
    const src = read('src/components/liquid-glass/controls/Checkbox.tsx');
    expect(src).toContain("from './glass/draw'");
    expect(src).toContain("from './glass/useGlassCanvas'");
    expect(src).toContain("from '@ui-sdk/react/checkbox'");
  });

  it('controls/ 整目录仍被 vue-tsc 与 prettier 排除（原版不许手改）', () => {
    expect(read('tsconfig.app.json')).toContain('src/components/liquid-glass/controls/**');
    expect(read('.prettierignore')).toContain('src/components/liquid-glass/controls');
  });
});

describe('玻璃复选框 · 挂载壳', () => {
  const shell = read('src/components/liquid-glass/GlassCheckbox.vue');

  it('可见性按**外层**量（内层 mount 永远 0×0）', () => {
    expect(shell).toContain('(root.value || host).getBoundingClientRect()');
  });

  it('?glass=0 不加载 React；加载失败静默回落原生勾选框', () => {
    expect(shell).toContain("get('glass') === '0'");
    expect(shell).toContain("import('react')");
    expect(shell).toContain("import('@/components/liquid-glass/controls/Checkbox')");
    expect(shell).toMatch(/catch \(error\) \{/);
  });

  it('卸载时 unmount React root', () => {
    expect(shell).toContain('reactRoot?.unmount()');
  });

  /* 兜底容器的标签是 <span> 不是 <label>：宿主（登录/注册）已经把整行写成
     `<label class="agreement-checkbox">`，再嵌一层 <label> 是非法嵌套，
     浏览器会提前闭合外层标签 —— 命中区与「点文字转发给 input」都变得不可预测。 */
  it('兜底容器用 span（防 label 套 label）', () => {
    expect(shell).toMatch(/<span v-if="!ready" class="glass-checkbox__fallback">/);
    expect(shell).not.toMatch(/<label v-if="!ready"/);
  });

  /* 只读屏的 label 隐藏规则必须限定在官方那棵树里：否则兜底自己的容器
     （.glass-checkbox__fallback）会被一起隐藏 ⇒ 根节点量出 0×0 ⇒ 可见性闸门
     判「未布局」⇒ React 永远不加载（实测：整颗勾选框从页面上消失）。 */
  it('aria-only 的隐藏规则限定在 [data-boh-glass-checkbox] 内', () => {
    expect(shell).toContain(':deep([data-boh-glass-checkbox] label)');
    expect(shell).not.toMatch(/:deep\(label\)\s*\{/);
  });

  /* 主题不能「跟随页面」：登录/注册两处宿主都是浅色卡，跟随会得到白底上的
     深色方块；而弹窗在深色主题下是深色卡，需要深色 tokens —— 所以由调用方明说。 */
  it('主题由调用方显式给（默认 light）', () => {
    expect(shell).toMatch(/theme: \{ type: String, default: 'light' \}/);
    expect(shell).not.toContain('useGlassControlTheme');
  });
});

describe('玻璃复选框 · 点击语义', () => {
  const login = read('src/views/Login/index.vue');
  const join = read('src/views/Join/index.vue');

  it('登录/注册都用官方玻璃勾选框（不再是原生 input）', () => {
    expect(login.match(/<GlassCheckbox/g)).toHaveLength(4); // 协议 ×2 布局 + 记住我 ×2 布局
    expect(login).not.toMatch(/<input type="checkbox" v-model="loginForm/);
    expect(join.match(/<GlassCheckbox/g)).toHaveLength(1);
    expect(join).not.toMatch(/type="checkbox" v-model="formData.agreedToTerms"/);
  });

  it('行点击跳过链接/按钮（点《用户协议》只弹窗、不勾选）', () => {
    for (const src of [login, join]) {
      expect(src).toMatch(/closest\?\.\('a, button, input, select, textarea'\)/);
    }
  });

  it('兜底形态下不再二次切换（原生 input 在时交给外层 label 转发）', () => {
    for (const src of [login, join]) {
      expect(src).toMatch(/querySelector\?\.\('input\[type="checkbox"\]'\)\) return;/);
    }
  });

  it('弹窗跟随主题、整页固定 light（登录页本身不跟随暗色）', () => {
    expect(login).toContain(
      "const checkboxTheme = computed(() => (props.isModal ? glassTheme.value : 'light'));",
    );
    expect(join).toContain('theme="light"');
  });
});

describe('玻璃复选框 · 布局归属', () => {
  /* `.boh-login-form label` / `.login-form-section .boh-login-form label` 的优先级
     压得过 `.agreement-checkbox`（0,1,0），会把 display:grid 顶回 block ——
     勾选框与文案上下堆叠（竖屏实测）。两条规则都必须排除勾选行。 */
  it('字段标签规则排除勾选行', () => {
    expect(read('src/styles/common/login-modal.css')).toContain(
      '.boh-login-form label:not(.agreement-checkbox):not(.boh-remember-me)',
    );
    expect(read('src/views/Login/style.scoped.css')).toContain(
      '.login-form-section .boh-login-form label:not(.agreement-checkbox):not(.boh-remember-me)',
    );
  });

  it('满宽输入框规则排除兜底勾选框', () => {
    expect(read('src/styles/common/login-modal.css')).toContain(
      '.boh-login-form input:not(.glass-checkbox__input)',
    );
    expect(read('src/views/Login/style.scoped.css')).toContain(
      '.login-form-section .boh-login-form input:not(.glass-checkbox__input)',
    );
  });

  it('协议行给玻璃盒留了 22px 列宽（原生勾选框原来只有 16px）', () => {
    expect(read('src/views/Login/style.scoped.css')).toContain(
      'grid-template-columns: 22px minmax(0, 1fr)',
    );
  });
});
