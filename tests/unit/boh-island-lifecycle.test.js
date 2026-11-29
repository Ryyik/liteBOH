import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ route: { value: { name: 'About', meta: {} } } }));
vi.mock('@/router', () => ({ default: { currentRoute: state.route } }));
import { useBohIsland } from '../../src/composables/useBohIsland.js';

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/components/BohIsland.vue'),
  'utf8',
);

afterEach(() => {
  useBohIsland().close();
  state.route.value = { name: 'About', meta: {} };
});

describe('BohIsland lifecycle', () => {
  it('blocks singleton open state on hideAmbient routes', () => {
    state.route.value = { name: 'Xmas', meta: { hideAmbient: true } };
    expect(useBohIsland().open()).toBe(false);
    expect(useBohIsland().isOpen.value).toBe(false);
  });

  it('handles an already-open singleton in the initial watcher pass', () => {
    // This is the node-environment wiring guard for the mount path: an initially true
    // singleton must reach rendered=true without a later isOpen transition.
    expect(source).toMatch(/watch\(\s*isOpen,[\s\S]*?immediate:\s*true/);
    expect(source).toMatch(/if\s*\(val\)\s*\{[\s\S]*?rendered\.value\s*=\s*true/);
  });
});
