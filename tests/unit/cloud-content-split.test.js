import { describe, expect, it } from 'vitest';
import {
  isForumPostImageEntry,
  isJournalEntry,
  splitCloudEntries,
} from '../../src/utils/cloud-content-split.js';

describe('cloud-content-split 内容分区（帖子图片 vs 手记）', () => {
  it('source 为 forum（含首尾空格）归为帖子图片', () => {
    expect(isForumPostImageEntry({ source: 'forum' })).toBe(true);
    expect(isForumPostImageEntry({ source: '  forum  ' })).toBe(true);
    expect(isForumPostImageEntry({ source: '\tforum\n' })).toBe(true);
    expect(isJournalEntry({ source: 'forum' })).toBe(false);
  });

  it('source undefined / null / 空串 / manual / ai / migrated 一律归为手记', () => {
    const journals = [
      { id: 'u' },
      { id: 'n', source: null },
      { id: 'e', source: '' },
      { id: 'w', source: '   ' },
      { id: 'm', source: 'manual' },
      { id: 'a', source: 'ai' },
      { id: 'g', source: 'migrated' },
    ];

    for (const entry of journals) {
      expect(isForumPostImageEntry(entry), `${entry.id} 不应算帖子图片`).toBe(false);
      expect(isJournalEntry(entry), `${entry.id} 应归手记`).toBe(true);
    }
  });

  it('大小写或近似写法不等于 forum（判据只看严格 trim 后的 forum）', () => {
    expect(isForumPostImageEntry({ source: 'Forum' })).toBe(false);
    expect(isForumPostImageEntry({ source: 'forums' })).toBe(false);
    expect(isForumPostImageEntry({ source: 'forum-backup' })).toBe(false);
    expect(isJournalEntry({ source: 'Forum' })).toBe(true);
  });

  it('空对象条目安全不抛错', () => {
    expect(() => isForumPostImageEntry({})).not.toThrow();
    expect(() => isJournalEntry({})).not.toThrow();
    expect(() => splitCloudEntries([{}, { source: 'forum' }])).not.toThrow();
    expect(isForumPostImageEntry({})).toBe(false);
    expect(isJournalEntry({})).toBe(true);
  });

  it('splitCloudEntries 按来源分组且保持各自原顺序', () => {
    const a = { id: 'a', source: 'manual' };
    const b = { id: 'b', source: 'forum' };
    const c = { id: 'c', source: 'ai' };
    const d = { id: 'd', source: '  forum ' };
    const e = { id: 'e' };
    const f = { id: 'f', source: 'migrated' };

    const { postImageEntries, journalEntries } = splitCloudEntries([a, b, c, d, e, f]);

    expect(postImageEntries).toEqual([b, d]);
    expect(journalEntries).toEqual([a, c, e, f]);
  });

  it('splitCloudEntries 不修改入参（数组与条目对象都不变）', () => {
    const list = [{ id: 'a', source: 'forum' }, { id: 'b', source: 'manual' }, { id: 'c' }];
    const snapshot = JSON.parse(JSON.stringify(list));
    const arrayRef = list;

    const result = splitCloudEntries(list);

    expect(list).toEqual(snapshot);
    expect(list).toBe(arrayRef);
    expect(list).toHaveLength(3);
    expect(result.postImageEntries).not.toBe(list);
    expect(result.journalEntries).not.toBe(list);
  });

  it('splitCloudEntries 对非数组输入返回两个空数组', () => {
    for (const bad of [null, undefined, 0, '', 'forum', {}, { length: 1 }]) {
      const { postImageEntries, journalEntries } = splitCloudEntries(bad);
      expect(postImageEntries).toEqual([]);
      expect(journalEntries).toEqual([]);
      expect(Array.isArray(postImageEntries)).toBe(true);
      expect(Array.isArray(journalEntries)).toBe(true);
    }
  });

  it('splitCloudEntries 对空数组返回两个空数组', () => {
    expect(splitCloudEntries([])).toEqual({ postImageEntries: [], journalEntries: [] });
  });

  it('两组结果合并后条目总数与入参一致（不丢不重）', () => {
    const list = [
      { id: 'a', source: 'forum' },
      { id: 'b', source: 'manual' },
      { id: 'c', source: 'ai' },
      { id: 'd', source: 'forum' },
      {},
    ];

    const { postImageEntries, journalEntries } = splitCloudEntries(list);

    expect(postImageEntries.length + journalEntries.length).toBe(list.length);
    expect(new Set([...postImageEntries, ...journalEntries]).size).toBe(list.length);
  });
});
