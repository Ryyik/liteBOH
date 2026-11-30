import { describe, expect, it } from 'vitest';
import {
  countStickerTokens,
  hasStickerToken,
  parseStickerText,
  removeStickerAt,
  stickerToken,
  stripStickerTokens,
} from '../../src/utils/sticker-token.js';

/**
 * 表情 token 解析的单测。
 *
 * 锁的是**安全与容错**，不是实现细节：
 *   ① 非法 token 一律回落成普通文字（宁可见原码，也不猜一张用户没选的图）；
 *   ② 文本段必须原样保留，<script> 之类不能被当成 HTML 执行（渲染端只做插值）；
 *   ③ 摘要降级成单个字形，长度可控。
 */

describe('sticker-token: 生成与基础判断', () => {
  it('token 形状恒为两位数字', () => {
    expect(stickerToken('07')).toBe('[[cat:07]]');
  });

  it('有 `[[cat:` 才算候选（便宜的预判）', () => {
    expect(hasStickerToken('你好 [[cat:03]]')).toBe(true);
    expect(hasStickerToken('你好')).toBe(false);
    expect(hasStickerToken(null)).toBe(false);
  });
});

describe('sticker-token: 解析', () => {
  it('无 token 时原样返回单个文本段', () => {
    expect(parseStickerText('普通文本')).toEqual([{ type: 'text', value: '普通文本' }]);
  });

  it('空值返回空数组（调用方不必判空）', () => {
    expect(parseStickerText('')).toEqual([]);
    expect(parseStickerText(null)).toEqual([]);
  });

  it('合法 token 切出表情段，并带上可用的图片 URL', () => {
    const segments = parseStickerText('前面[[cat:07]]后面');
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ type: 'text', value: '前面' });
    expect(segments[1]).toMatchObject({ type: 'sticker', id: '07' });
    expect(segments[1].src).toBe('/sticker-packs/mianqiu/v1/cat-07.webp');
    expect(segments[2]).toEqual({ type: 'text', value: '后面' });
  });

  it('连续两个表情之间不产生空文本段', () => {
    const segments = parseStickerText('[[cat:01]][[cat:02]]');
    expect(segments.map((s) => s.type)).toEqual(['sticker', 'sticker']);
  });

  it('首位与末位是表情时不产生空段', () => {
    expect(parseStickerText('[[cat:01]]中[[cat:02]]').map((s) => s.type)).toEqual([
      'sticker',
      'text',
      'sticker',
    ]);
  });

  it.each([
    ['[[cat:99]]', '超出包内 id'],
    ['[[cat:00]]', '没有 00 号'],
    ['[[cat:7]]', '一位数字'],
    ['[[cat:007]]', '三位数字'],
    ['[[cat:07', '没有收尾'],
    ['[[CAT:07]]', '大小写不符'],
    ['[cat:07]', '括号数量不对'],
  ])('非法写法 %s（%s）原样留在文本里', (input) => {
    const segments = parseStickerText(input);
    expect(segments).toEqual([{ type: 'text', value: input }]);
  });

  it('文本不转义也不丢字符：尖括号原样返回，交给插值而不是 v-html', () => {
    const input = '<script>alert(1)</script>[[cat:05]]<img onerror=x>';
    const segments = parseStickerText(input);
    expect(segments[0]).toEqual({ type: 'text', value: '<script>alert(1)</script>' });
    expect(segments[1].type).toBe('sticker');
    expect(segments[2]).toEqual({ type: 'text', value: '<img onerror=x>' });
  });

  it('嵌套/半个 token 不会把后面的合法 token 吃掉', () => {
    const segments = parseStickerText('[[cat:0[[cat:12]]');
    expect(segments.some((s) => s.type === 'sticker' && s.id === '12')).toBe(true);
    expect(segments[0]).toEqual({ type: 'text', value: '[[cat:0' });
  });
});

describe('sticker-token: 摘要降级与计数', () => {
  it('合法 token 降级成一个字形', () => {
    expect(stripStickerTokens('好耶[[cat:01]]')).toBe('好耶🐱');
  });

  it('非法 token 在摘要里也原样保留（不假装它是表情）', () => {
    expect(stripStickerTokens('[[cat:99]]')).toBe('[[cat:99]]');
  });

  it('自定义降级字符', () => {
    expect(stripStickerTokens('[[cat:01]]', '[表情]')).toBe('[表情]');
  });

  it('计数只算合法 token', () => {
    expect(countStickerTokens('[[cat:01]][[cat:02]][[cat:99]]')).toBe(2);
    expect(countStickerTokens('')).toBe(0);
    expect(countStickerTokens(null)).toBe(0);
  });

  it('10 个表情的正文，降级后长度可预测（摘要不会被撑爆）', () => {
    const text = Array.from({ length: 10 }, () => '[[cat:01]]').join('');
    expect(countStickerTokens(text)).toBe(10);
    // 🐱 是代理对，length 为 2 —— 按码点算才是 10 个字
    expect(Array.from(stripStickerTokens(text))).toHaveLength(10);
  });
});

describe('sticker-token: 按序号删除（预览条 × 用的就是这个）', () => {
  it('删第 1 个，连带吞掉插入时的那个空格', () => {
    expect(removeStickerAt('你好 [[cat:01]] [[cat:02]] ', 0)).toBe('你好 [[cat:02]] ');
  });

  it('删中间那个，前后文本都不动', () => {
    expect(removeStickerAt('a[[cat:01]]b[[cat:02]]c', 1)).toBe('a[[cat:01]]bc');
  });

  it('同号表情按出现顺序删：只删第 2 个 07', () => {
    expect(removeStickerAt('[[cat:07]] [[cat:07]] [[cat:07]]', 1)).toBe('[[cat:07]] [[cat:07]]');
  });

  it('序号越界原样返回（不会误删）', () => {
    expect(removeStickerAt('[[cat:01]]', 3)).toBe('[[cat:01]]');
    expect(removeStickerAt('[[cat:01]]', -1)).toBe('[[cat:01]]');
  });

  it('非法 token 不被当成第几个，也不会被删掉', () => {
    expect(removeStickerAt('[[cat:99]] [[cat:02]]', 0)).toBe('[[cat:99]] ');
  });

  it('空文本安全返回', () => {
    expect(removeStickerAt('', 0)).toBe('');
    expect(removeStickerAt(null, 0)).toBe('');
  });
});
