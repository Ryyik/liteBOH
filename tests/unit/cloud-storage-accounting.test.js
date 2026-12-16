import { describe, expect, it } from 'vitest';
import {
  CLOUD_LEGACY_IMAGE_BYTES_FALLBACK,
  computeCloudStorageAccounting,
  countCloudEntryBytes,
  countCloudEntryImages,
  formatCloudStorageSize,
  isPublicCloudEntry,
  normalizeCloudVisibility,
  resolveCloudImageBytes,
} from '../../src/utils/cloud-storage-accounting.js';

const KB = 1024;
const MB = 1024 * 1024;
const GB = 1024 ** 3;

describe('normalizeCloudVisibility', () => {
  it('接受合法值并归一大小写', () => {
    expect(normalizeCloudVisibility('public')).toBe('public');
    expect(normalizeCloudVisibility('PUBLIC')).toBe('public');
    expect(normalizeCloudVisibility(' private ')).toBe('private');
  });

  it('非法/缺失值回落 private（默认私密是安全方向）', () => {
    expect(normalizeCloudVisibility('')).toBe('private');
    expect(normalizeCloudVisibility(undefined)).toBe('private');
    expect(normalizeCloudVisibility('shared')).toBe('private');
    expect(normalizeCloudVisibility(null)).toBe('private');
  });
});

describe('isPublicCloudEntry / countCloudEntryImages', () => {
  it('只有显式 public 才算公开', () => {
    expect(isPublicCloudEntry({ visibility: 'public' })).toBe(true);
    expect(isPublicCloudEntry({ visibility: 'private' })).toBe(false);
    expect(isPublicCloudEntry({})).toBe(false);
    expect(isPublicCloudEntry(null)).toBe(false);
  });

  it('只数 image 块，异常输入按 0 处理', () => {
    const entry = {
      contentBlocks: [
        { type: 'image', url: 'a' },
        { type: 'text', text: 'x' },
        { type: 'image', url: 'b' },
      ],
    };
    expect(countCloudEntryImages(entry)).toBe(2);
    expect(countCloudEntryImages({})).toBe(0);
    expect(countCloudEntryImages({ contentBlocks: null })).toBe(0);
  });
});

describe('resolveCloudImageBytes', () => {
  it('block 对象与裸数值都能解析为正整数字节', () => {
    expect(resolveCloudImageBytes({ type: 'image', bytes: 123456 })).toBe(123456);
    expect(resolveCloudImageBytes({ bytes: '2048' })).toBe(2048);
    expect(resolveCloudImageBytes(3 * MB)).toBe(3 * MB);
  });

  it('小数向下取整', () => {
    expect(resolveCloudImageBytes({ bytes: 100.9 })).toBe(100);
    expect(resolveCloudImageBytes(12.34)).toBe(12);
  });

  it('缺失 / 0 / 负数 / 非法值走旧数据兜底（2MB）', () => {
    expect(CLOUD_LEGACY_IMAGE_BYTES_FALLBACK).toBe(2 * MB);
    for (const bad of [
      undefined,
      null,
      {},
      { bytes: 0 },
      { bytes: -1 },
      { bytes: 'abc' },
      { bytes: NaN },
      { bytes: Infinity },
      0,
      -100,
      NaN,
      'oops',
    ]) {
      expect(resolveCloudImageBytes(bad)).toBe(CLOUD_LEGACY_IMAGE_BYTES_FALLBACK);
    }
  });
});

describe('countCloudEntryBytes', () => {
  it('累加 image 块字节，跳过 text 块', () => {
    const entry = {
      contentBlocks: [
        { type: 'image', url: 'a', bytes: 1 * MB },
        { type: 'text', text: 'x' },
        { type: 'image', url: 'b', bytes: 2 * MB },
      ],
    };
    expect(countCloudEntryBytes(entry)).toBe(3 * MB);
  });

  it('缺 bytes 的旧 image 块逐张走兜底值', () => {
    const entry = {
      contentBlocks: [
        { type: 'image', url: 'a' },
        { type: 'image', url: 'b' },
      ],
    };
    expect(countCloudEntryBytes(entry)).toBe(2 * CLOUD_LEGACY_IMAGE_BYTES_FALLBACK);
  });

  it('异常输入按 0 处理', () => {
    expect(countCloudEntryBytes({})).toBe(0);
    expect(countCloudEntryBytes({ contentBlocks: null })).toBe(0);
    expect(countCloudEntryBytes(null)).toBe(0);
  });
});

describe('formatCloudStorageSize', () => {
  it('0 / 非法 => 0 MB', () => {
    for (const bad of [0, -1, NaN, undefined, null, 'x', Infinity]) {
      expect(formatCloudStorageSize(bad)).toBe('0 MB');
    }
  });

  it('GB 档：整数不带小数，非整数最多两位小数去尾零', () => {
    expect(formatCloudStorageSize(1.5 * GB)).toBe('1.5 GB');
    expect(formatCloudStorageSize(3 * GB)).toBe('3 GB');
    expect(formatCloudStorageSize(6 * GB)).toBe('6 GB');
    expect(formatCloudStorageSize(2.25 * GB)).toBe('2.25 GB');
  });

  it('MB 档：500 MB 等档位文案精确', () => {
    expect(formatCloudStorageSize(500 * MB)).toBe('500 MB');
    expect(formatCloudStorageSize(1 * MB)).toBe('1 MB');
    expect(formatCloudStorageSize(12.34 * MB)).toBe('12.34 MB');
  });

  it('KB / B 档', () => {
    expect(formatCloudStorageSize(2 * KB)).toBe('2 KB');
    expect(formatCloudStorageSize(1536)).toBe('2 KB');
    expect(formatCloudStorageSize(500)).toBe('500 B');
    expect(formatCloudStorageSize(1023)).toBe('1023 B');
  });
});

describe('computeCloudStorageAccounting', () => {
  const imageBlock = (bytes) => ({ type: 'image', url: 'x', bytes });
  const privateEntry = (sizes) => ({
    source: 'manual',
    visibility: 'private',
    contentBlocks: sizes.map((size) => imageBlock(size)),
  });
  const publicEntry = (sizes) => ({
    source: 'forum',
    visibility: 'private',
    contentBlocks: sizes.map((size) => imageBlock(size)),
  });

  it('空列表：用量 0，剩余 = 上限（500MB 档）', () => {
    const a = computeCloudStorageAccounting({ entries: [], limit: 500 * MB });
    expect(a).toMatchObject({
      limit: 500 * MB,
      usedBytes: 0,
      privateBytes: 0,
      publicBytes: 0,
      usedImages: 0,
      privateImages: 0,
      publicImages: 0,
      privateEntries: 0,
      publicEntries: 0,
      remainingBytes: 500 * MB,
      overflow: false,
    });
    expect(a.privatePercent + a.publicPercent + a.remainingPercent).toBe(100);
  });

  it('私密/公开分段记账（字节 + 条数 + 张数），公开条目计入条数与图片', () => {
    const a = computeCloudStorageAccounting({
      entries: [
        privateEntry([100 * MB, 200 * MB]),
        publicEntry([100 * MB]),
        { source: 'forum', visibility: 'private', contentBlocks: [] },
      ],
      limit: 500 * MB,
    });
    expect(a.privateEntries).toBe(1);
    expect(a.publicEntries).toBe(2);
    expect(a.privateImages).toBe(2);
    expect(a.publicImages).toBe(1);
    expect(a.usedImages).toBe(3);
    expect(a.privateBytes).toBe(300 * MB);
    expect(a.publicBytes).toBe(100 * MB);
    expect(a.usedBytes).toBe(400 * MB);
    expect(a.remainingBytes).toBe(100 * MB);
    expect(a.privatePercent).toBe(60);
    expect(a.publicPercent).toBe(20);
    expect(a.remainingPercent).toBe(20);
  });

  it('真实字节样本：Pro 1.5GB 档', () => {
    const a = computeCloudStorageAccounting({
      entries: [privateEntry([1 * GB]), publicEntry([256 * MB])],
      limit: 1.5 * GB,
    });
    expect(a.limit).toBe(1610612736);
    expect(a.usedBytes).toBe(GB + 256 * MB);
    expect(a.remainingBytes).toBe(1.5 * GB - (GB + 256 * MB));
    expect(a.privatePercent + a.publicPercent + a.remainingPercent).toBe(100);
  });

  it('旧数据缺 bytes：按每张 2MB 兜底计入字节', () => {
    const legacy = (visibility, count, source = 'manual') => ({
      visibility,
      source,
      contentBlocks: Array.from({ length: count }, (_, i) => ({ type: 'image', url: `l${i}` })),
    });
    const a = computeCloudStorageAccounting({
      entries: [legacy('private', 10), legacy('private', 5, 'forum')],
      limit: 500 * MB,
    });
    expect(a.usedImages).toBe(15);
    expect(a.privateBytes).toBe(10 * CLOUD_LEGACY_IMAGE_BYTES_FALLBACK);
    expect(a.publicBytes).toBe(5 * CLOUD_LEGACY_IMAGE_BYTES_FALLBACK);
    expect(a.usedBytes).toBe(15 * CLOUD_LEGACY_IMAGE_BYTES_FALLBACK);
  });

  it('百分比三段加总恒为 100（余量吃掉取整误差）', () => {
    const a = computeCloudStorageAccounting({
      entries: [privateEntry([33 * MB]), publicEntry([1 * MB])],
      limit: 100 * MB,
    });
    expect(a.privatePercent + a.publicPercent + a.remainingPercent).toBe(100);
    expect(a.privatePercent).toBe(33);
    expect(a.publicPercent).toBe(1);
  });

  it('超限时：剩余 0、overflow 标记、条形不超过 100', () => {
    const a = computeCloudStorageAccounting({
      entries: [privateEntry([90 * MB]), publicEntry([30 * MB])],
      limit: 100 * MB,
    });
    expect(a.overflow).toBe(true);
    expect(a.remainingBytes).toBe(0);
    expect(a.privatePercent + a.publicPercent + a.remainingPercent).toBe(100);
    expect(a.privatePercent + a.publicPercent).toBeLessThanOrEqual(100);
  });

  it('limit 非法（0/负数/NaN/undefined）：百分比全 0，remainingBytes 0，不崩', () => {
    for (const limit of [0, -5, NaN, undefined]) {
      const a = computeCloudStorageAccounting({
        entries: [privateEntry([3 * MB])],
        limit,
      });
      expect(a.limit).toBe(0);
      expect(a.privatePercent).toBe(0);
      expect(a.publicPercent).toBe(0);
      expect(a.remainingPercent).toBe(0);
      expect(a.remainingBytes).toBe(0);
      expect(a.overflow).toBe(false);
      // 已用量仍按实际记账（只是没有上限可算百分比）
      expect(a.usedBytes).toBe(3 * MB);
    }
  });
});
