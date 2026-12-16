import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 弹层家族（glass-popup / glass-dropdown-menu / glass-button-group）守卫（2026-12-10）
 *
 * 这三件是「弹出玻璃」的地基：popup 被下拉菜单 / 分段（GlassSegmented）共用，
 * 选 Select / Menu / Popover 时也是它。锁三件事：
 *   1. vendored 原版逐字节没被改（SHA 与 vendor 时一致）；
 *   2. 两个挂载壳的关键约束（?glass=0、可见性闸门、契约不变）还在；
 *   3. Tailwind @source 必须点名这三个文件 —— 不扫它们，弹层就没有圆角/内距/
 *      绝对定位，实测现象是「菜单只剩一行裸文字浮在卡片上」。
 */
const root = resolve(import.meta.dirname, '../..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

/** git hash-object 同款：sha1("blob <len>\0" + content) */
const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

const VENDORED = {
  'src/components/liquid-glass/glass-popup.tsx': '488dabdf5bb33149e1e3562b7c7e618e9086d7c4',
  'src/components/liquid-glass/glass-dropdown-menu.tsx': 'c95ede492c60b24ecafc9c387c3129c1c0a31d6b',
  'src/components/liquid-glass/glass-button-group.tsx': '30de0e1799c832fcda630e1c70fee263412b2f54',
};

describe('弹层家族 · vendored 原版', () => {
  it('三件逐字节 = vendor 时的那份（与既有 engine/layer 同代）', () => {
    for (const [file, sha] of Object.entries(VENDORED)) {
      if (!sha) continue;
      expect(gitBlobSha(read(file))).toBe(sha);
    }
  });

  it('三件都被 vue-tsc 与 prettier 排除（原版不许手改）', () => {
    const ts = read('tsconfig.app.json');
    const ignore = read('.prettierignore');
    for (const name of ['glass-popup.tsx', 'glass-dropdown-menu.tsx', 'glass-button-group.tsx']) {
      expect(ts).toContain(`liquid-glass/${name}`);
      expect(ignore).toContain(`liquid-glass/${name}`);
    }
  });
});

describe('弹层家族 · Tailwind 扫描范围', () => {
  it('island-glass.css 的 @source 点名弹层三件', () => {
    const css = read('src/styles/common/island-glass.css');
    for (const name of ['glass-popup.tsx', 'glass-dropdown-menu.tsx', 'glass-button-group.tsx']) {
      expect(css).toContain(`@source '../../components/liquid-glass/${name}'`);
    }
  });
});

describe('GlassActionsMenu · 挂载壳', () => {
  const shell = () => read('src/components/liquid-glass/GlassActionsMenu.vue');

  it('?glass=0 与未布局不加载 React；卸载时 unmount', () => {
    const s = shell();
    expect(s).toContain("get('glass') === '0'");
    expect(s).toContain('!rect.width && !rect.height');
    expect(s).toContain('reactRoot?.unmount()');
  });

  it('契约保持：items + emit(select)，触发钮可访问名来自宿主', () => {
    const s = shell();
    expect(s).toContain('triggerLabel');
    expect(s).toMatch(/onSelect: \(\) => emit\('select', item\.key\)/);
    expect(s).toMatch(/destructive: !!item\.danger/);
  });

  it('兜底插槽仍在（玻璃不可用时宿主的原实现出场）', () => {
    expect(shell()).toContain('<slot v-if="!ready" />');
  });
});

describe('GlassSegmented · 挂载壳', () => {
  const shell = () => read('src/components/liquid-glass/GlassSegmented.vue');

  it('用 clear 材质（白底上 tinted 白玻璃会隐形）', () => {
    expect(shell()).toMatch(/material: 'clear'/);
  });

  it('键名兼容 { id, label }（本仓选项数组惯例）与 { key, label }', () => {
    expect(shell()).toContain('const keyOf = (option) => option.key ?? option.id;');
  });

  it('显式还原 items 内距（全局 button 复位是未分层，压掉 utilities 的 px-3.5）', () => {
    expect(shell()).toMatch(/\.glass-segmented :deep\(button\) \{[\s\S]*?padding: 0 14px;/);
  });

  it('选中态由本壳给出（aria-pressed + .boh-seg-active）', () => {
    const s = shell();
    expect(s).toContain("'aria-pressed'");
    expect(s).toContain("'boh-seg-active'");
  });
});

describe('弹层家族 · 宿主契约', () => {
  it('CardActionsMenu 的契约不变（items / select），玻璃壳接管弹层', () => {
    const src = read('src/components/forum/CardActionsMenu.vue');
    expect(src).toContain(
      '<GlassActionsMenu :items="items" :trigger-label="ariaLabel" @select="onSelect">',
    );
    expect(src).toContain("emit('select', item.key)");
    // 原手写定位/关闭只作为兜底保留
    expect(src).toContain('card-actions-menu-panel');
  });

  it('Download 的自绘分段降级为兜底（玻璃形态走 GlassTabs）', () => {
    const src = read('src/views/Download/index.vue');
    expect(src).toContain('<GlassTabs');
    expect(src).toContain(':model-value="activeSegment"');
    expect(src).toContain('segment-thumb');
    expect(src).not.toContain('<GlassSegmented');
    expect(src).not.toContain('GlassSegmented.vue');
  });
});
