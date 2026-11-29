import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-overlay-ratchet.mjs', import.meta.url));
const FIXTURE = 'src/views/OverlayRatchetFixture.vue';

const runRatchet = (source) => {
  const root = mkdtempSync(join(tmpdir(), 'boh-overlay-ratchet-'));
  try {
    const script = join(root, 'scripts/check-overlay-ratchet.mjs');
    const fixture = join(root, FIXTURE);
    mkdirSync(dirname(script), { recursive: true });
    mkdirSync(dirname(fixture), { recursive: true });
    symlinkSync(
      fileURLToPath(new URL('../../node_modules', import.meta.url)),
      join(root, 'node_modules'),
      'dir',
    );
    copyFileSync(SCRIPT, script);
    writeFileSync(
      join(root, 'scripts/overlay-ratchet-baseline.json'),
      JSON.stringify({ total: 0, files: {} }),
    );
    writeFileSync(fixture, source);

    const options = { cwd: root, encoding: 'utf8' };
    const report = spawnSync(process.execPath, [script, '--json'], options);
    const check = spawnSync(process.execPath, [script], options);
    expect(report.error).toBeUndefined();
    expect(check.error).toBeUndefined();
    return {
      current: JSON.parse(report.stdout).current,
      status: check.status,
      output: `${report.stdout}${report.stderr}${check.stdout}${check.stderr}`,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('overlay ratchet comments', () => {
  it('does not count Teleport examples inside HTML comments', () => {
    const result = runRatchet(
      [
        '<template>',
        '  <!-- <Teleport to="body"><div>commented example</div></Teleport> -->',
        '  <!--',
        "    <Teleport to='body'>",
        '      <div>multiline example</div>',
        '    </Teleport>',
        '  -->',
        '  <div>live template</div>',
        '</template>',
        '',
      ].join('\n'),
    );

    expect(result.current).toBe(0);
    expect(result.status).toBe(0);
  });

  it('does not let script comment delimiters hide a real template violation', () => {
    const result = runRatchet(
      [
        '<script setup>',
        'const opening = "<!--";',
        '</script>',
        '<template>',
        '  <Teleport to="body"><div>real overlay</div></Teleport>',
        '</template>',
        '<script>',
        'const closing = "-->";',
        '</script>',
        '',
      ].join('\n'),
    );

    expect(result.current).toBe(1);
    expect(result.status).toBe(1);
    expect(result.output).toContain(FIXTURE);
  });

  it('still counts a real Teleport after commented examples and an image MIME attribute', () => {
    const result = runRatchet(
      [
        '<template>',
        '  <!-- <Teleport to="body">commented example</Teleport> -->',
        '  <input type="file" accept="image/*">',
        '  <Teleport to="body"><div>real overlay</div></Teleport>',
        '</template>',
        '',
      ].join('\n'),
    );

    expect(result.current).toBe(1);
    expect(result.status).toBe(1);
    expect(result.output).toContain(FIXTURE);
  });
});
