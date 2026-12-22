import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const util = read('src/utils/route-view-transition.ts');
const router = read('src/router/index.ts');
const css = read('src/styles/common/route-view-transition.css');
const main = read('src/main.js');

describe('路由级 View Transition（2026-12-22，桌面切页丝滑化）', () => {
  it('router.push / replace 都被包装，且走同一包装函数', () => {
    expect(router).toContain('const withRouteViewTransition =');
    expect(router).toContain('router.push = withRouteViewTransition(rawPush)');
    expect(router).toContain('router.replace = withRouteViewTransition(rawReplace)');
    expect(router).toContain('startRouteViewTransition');
  });

  it('目标 chunk 未就绪的导航不包过渡（避免过渡期渲染冻结等待网络）', () => {
    expect(router).toContain("import { isRoutePrefetched } from '../utils/route-prefetch.js'");
    expect(router).toMatch(/!isRoutePrefetched\(router, to\)\)\s*\{\s*\n\s*return raw\(to\);/);
    const prefetch = read('src/utils/route-prefetch.js');
    expect(prefetch).toContain('export const isRoutePrefetched');
    expect(prefetch).toContain('const inFlight = new Set()');
  });

  it('同路径仅 query 变化不包过渡（页内 tab/筛选保持瞬切）', () => {
    expect(router).toMatch(
      /targetPath === router\.currentRoute\.value\.path\)\s*\{\s*\n\s*return raw\(to\);/,
    );
  });

  it('守卫齐备：减少动效 / 后台页 / ?novt=1 / API 缺失都退回瞬切', () => {
    expect(util).toContain("matchMedia('(prefers-reduced-motion: reduce)')");
    expect(util).toContain("visibilityState !== 'visible'");
    expect(util).toContain("get('novt') === '1'");
    expect(util).toContain('typeof (document as DocumentWithVT).startViewTransition ===');
  });

  it('慢网兜底：导航超 500ms skipTransition 退回瞬切', () => {
    expect(util).toMatch(/window\.setTimeout\(\s*\(\)\s*=>\s*\{[\s\S]{0,120}skipTransition\(\)/);
    expect(util).toMatch(/,\s*500\)/);
  });

  it('过渡曲线写在不分层的全局 CSS，且减少动效下关闭', () => {
    expect(css).toContain('::view-transition-old(root)');
    expect(css).toContain('::view-transition-new(root)');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*::view-transition-old\(root\)[\s\S]*animation:\s*none/,
    );
    expect(main).toContain("import './styles/common/route-view-transition.css';");
  });
});
