import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(import.meta.dirname, '../../src/components/NotificationSettings/index.vue'),
  'utf8',
);

describe('notification settings unknown state', () => {
  it('push read failure is visible and retryable, not a disabled false state', () => {
    expect(source).toContain('const pushLoadFailed = ref(false)');
    expect(source).toMatch(/v-if="pushLoadFailed"[\s\S]*?@click="loadPushStatus"/);
    expect(source).toMatch(/catch[\s\S]*?pushLoadFailed\.value = true/);
  });

  it.each([
    ['mail', 'loadMailSetting'],
    ['moderationMail', 'loadModerationMailSetting'],
    ['birthdayMail', 'loadBirthdayMailSetting'],
  ])('%s read failure leaves the switch unknown and disabled', (prefix, loader) => {
    expect(source).toContain(`const ${prefix}LoadFailed = ref(false)`);
    expect(source).toContain(`${prefix}Loaded.value = false`);
    expect(source).toMatch(new RegExp(`:disabled="[^"]*${prefix}LoadFailed`));
    expect(source).toContain(`${loader}()`);
  });

  it('does not invent an enabled birthday default after a failed read', () => {
    expect(source).not.toContain(
      'birthdayMailEnabled.value = true;\n    birthdayMailLoaded.value = true;',
    );
    expect(source).toContain('当前设置读取失败，请重试');
  });
});
