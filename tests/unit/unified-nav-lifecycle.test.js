import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptSection, squeezeSource, stripComments } from '../helpers/source.js';

const read = (relPath) => readFileSync(resolve(import.meta.dirname, '../..', relPath), 'utf8');
const scriptOf = (relPath) => squeezeSource(stripComments(scriptSection(read(relPath))));

describe('unified navbar landscape listener lifecycle', () => {
  it('具名监听器在每次组件卸载时成对移除', () => {
    const code = scriptOf('src/components/UnifiedNavbar/index.vue');
    expect(code).toContain('const onLandscapeChange = (e) => {');
    expect(code).toContain("joinLandscapeQuery.addEventListener('change', onLandscapeChange)");
    const unmounted = code.slice(code.indexOf('onUnmounted(() => {'));
    expect(unmounted).toContain(
      "joinLandscapeQuery.removeEventListener('change', onLandscapeChange)",
    );
  });

  it('宠物探针的横屏 context 也先启用宠物偏好', () => {
    const code = read('scripts/probes/probe-boh-pet-portrait.mjs');
    const landscape = code.slice(code.indexOf('const lctx ='));
    expect(landscape).toContain('await lctx.addInitScript(');
    expect(landscape).toContain('v.petEnabled = true');
    expect(landscape).toContain('v.petDefaultOffVersion = 2');
  });

  it('左栏探针按当前主题 token 校验选中文字，不锁死旧色值', () => {
    const code = read('scripts/probes/probe-rail-landing.mjs');
    expect(code).toMatch(/getPropertyValue\(\s*'--appl-text-1'/);
    expect(code).toContain('m.activeColor === m.expectedTextColor');
    expect(code).not.toContain("m.activeColor === 'rgb(245, 245, 247)'");
  });
});
