import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STICKER_IDS, STICKER_PACK } from '../../src/config/sticker-pack.js';

/**
 * 表情包清单与配置的**双向**一致性。
 *
 * 这套断言存在的理由：素材是二进制文件，改了文件却忘了改常量（或反过来）时，
 * 下载器会拿错误的字节数做校验 ⇒ 全量下载失败，而且失败信息只有「校验失败」。
 * 所以两边必须逐项相等，且磁盘上真的存在这些文件。
 *
 * 重新生成清单：node 脚本从目录实测字节写 manifest.json（见 config/sticker-pack.js 头注）。
 */
const PACK_DIR = join(process.cwd(), 'public', STICKER_PACK.basePath);
const manifest = JSON.parse(readFileSync(join(PACK_DIR, 'manifest.json'), 'utf8'));

describe('表情包清单：与配置一致', () => {
  it('id / 版本 / 张数一致', () => {
    expect(manifest.id).toBe(STICKER_PACK.id);
    expect(manifest.version).toBe(STICKER_PACK.version);
    expect(manifest.count).toBe(STICKER_PACK.count);
    expect(manifest.items).toHaveLength(STICKER_PACK.count);
  });

  it('动图与静帧总体积一致（面板文案就靠它）', () => {
    const animated = manifest.items.reduce((sum, item) => sum + item.bytes, 0);
    const still = manifest.items.reduce((sum, item) => sum + item.stillBytes, 0);
    expect(animated).toBe(manifest.totalBytes);
    expect(still).toBe(manifest.stillTotalBytes);
    expect(animated).toBe(STICKER_PACK.animatedBytes);
    expect(still).toBe(STICKER_PACK.stillBytes);
  });

  it('id 序列与 STICKER_IDS 完全一致', () => {
    expect(manifest.items.map((item) => item.id)).toEqual([...STICKER_IDS]);
  });
});

describe('表情包清单：文件真实存在且字节对得上', () => {
  it.each(manifest.items.map((item) => [item.id, item]))('表情 %s 的两个文件都在', (id, item) => {
    expect(item.animated).toBe(`cat-${id}.webp`);
    expect(item.still).toBe(`cat-${id}.s.webp`);
    expect(statSync(join(PACK_DIR, item.animated)).size).toBe(item.bytes);
    expect(statSync(join(PACK_DIR, item.still)).size).toBe(item.stillBytes);
  });

  it('单张动图不超过 160KB（正文按需加载，最大的那张 04 是 137KB）', () => {
    const oversized = manifest.items.filter((item) => item.bytes > 160 * 1024);
    expect(oversized.map((item) => item.id)).toEqual([]);
  });
});
