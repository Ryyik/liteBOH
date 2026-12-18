// tests/unit/ai-chat-v2-no-voice.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const ROOT = process.cwd();
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(join(ROOT, 'src/islands/ai-chat')).filter((f) => /\.(ts|tsx)$/.test(f));
const forbidden = [
  'VoiceButton',
  'ReadAloudButton',
  'useVoiceInput',
  'services/speech',
  'transcribe(',
  'synthesize(',
  '/v1/tools',
];

describe('V2 语音/朗读已全部移除', () => {
  it('源码零引用', () => {
    const hits = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const word of forbidden) if (src.includes(word)) hits.push(`${f}: ${word}`);
    }
    expect(hits).toEqual([]);
  });
});
