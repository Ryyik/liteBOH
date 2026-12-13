/**
 * postdetail-landscape-modal.test.js —— 横屏详情一律弹窗（源码守卫）
 *
 * 2026-12-13 用户口径：「不再做横屏的整页；图文帖弹窗左右分栏，纯文字帖不分栏」。
 * 行为由 probe-post-detail-landscape-modal.mjs 在浏览器里证明；这里锁接线，
 * 防止以后把直链/旋转接管删掉或绕过（探针不进 CI）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const modal = readFileSync(resolve(root, 'src/composables/usePostDetailModal.js'), 'utf8');
const app = readFileSync(resolve(root, 'src/App.vue'), 'utf8');

describe('横屏详情接管为弹窗', () => {
  it('composable 提供 adoptDetailRoute，并在直链条目写 bohPdDirect 标记', () => {
    expect(modal).toContain('export function adoptDetailRoute');
    expect(modal).toMatch(/bohPdDirect\s*:\s*true/);
    expect(modal).toMatch(/route\.name\s*!==\s*'PostDetail'/);
    expect(modal).toContain('isForumLandscape()');
  });

  it('直链接管关闭回内容首页（不用 history.back 把用户带出站点）', () => {
    expect(modal).toMatch(/appRouter\.replace\('\/'\)/);
    expect(modal).toContain('isDirectRouteEntry');
  });

  it('App 在挂载、路由变化与旋转进横屏时都调用接管', () => {
    expect(app).toContain('bindPostDetailModalRouter(router)');
    expect(app).toContain('adoptDetailRoute(router, route)');
    expect(app).toContain('onForumLandscapeChange');
    expect(app).toMatch(/route\.name,\s*route\.params\?\.id/);
  });

  it('刷新还原仍跳过整页详情（避免弹窗 + 整页两棵树）', () => {
    expect(modal).toContain('restorePostDetailModalFromHistory');
    expect(app).toMatch(/isModalOwningDetail\s*&&\s*activeRoute\.name\s*===\s*'PostDetail'/);
  });
});
