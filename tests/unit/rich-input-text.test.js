import { describe, expect, it } from 'vitest';
import { richInputSegments, serializeRichInput } from '../../src/utils/rich-input-text.js';

/**
 * 富文本输入框的序列化契约。
 *
 * 这层是「框里放真图」与「库里存纯文本」的唯一接口，错了会同时污染
 * 数据库、字数、以及别人看到的正文。所以用最小的节点桩把它钉住 ——
 * 不依赖 jsdom（仓库测试环境是 node）。
 */

const text = (value) => ({ nodeType: 3, nodeValue: value });
const el = (tagName, childNodes = [], dataset = undefined) => ({
  nodeType: 1,
  tagName,
  dataset,
  childNodes,
});
const root = (childNodes) => ({ childNodes });
const stickerImg = (id) => el('IMG', [], { stickerId: id });

describe('serializeRichInput：DOM → 存库纯文本', () => {
  it('纯文本原样返回', () => {
    expect(serializeRichInput(root([text('你好'), text('世界')]))).toBe('你好世界');
  });

  it('表情图还原成两位 id 的 token', () => {
    expect(serializeRichInput(root([text('看'), stickerImg('07'), text(' ')]))).toBe(
      '看[[cat:07]] ',
    );
  });

  it('缺失 stickerId 的 img 不会被猜成表情（宁可不显示）', () => {
    expect(serializeRichInput(root([text('a'), el('IMG', []), text('b')]))).toBe('ab');
  });

  it('br 变一个换行', () => {
    expect(serializeRichInput(root([text('第一行'), el('BR'), text('第二行')]))).toBe(
      '第一行\n第二行',
    );
  });

  it('块级 div 只在前面补一个换行，不重复', () => {
    const dom = root([text('一'), el('DIV', [text('二')]), el('DIV', [text('三')])]);
    expect(serializeRichInput(dom)).toBe('一\n二\n三');
  });

  it('span / b 这类内联包装是透明的（浏览器会自己塞样式标签）', () => {
    const dom = root([el('B', [text('粗')]), el('SPAN', [stickerImg('12')], {})]);
    // 注意：span 上带空 dataset 也要继续递归，不能被当成表情
    expect(serializeRichInput(dom)).toBe('粗[[cat:12]]');
  });

  it('空块只算一个换行（Chrome 回车给的是 div > br 占位）', () => {
    const dom = root([text('AAA'), el('DIV', [el('BR')])]);
    expect(serializeRichInput(dom)).toBe('AAA\n');
  });

  it('块里真有第二行文字时，换行数与行数一致', () => {
    const dom = root([text('AAA'), el('DIV', [text('BBB')]), el('DIV', [el('BR')])]);
    expect(serializeRichInput(dom)).toBe('AAA\nBBB\n');
  });

  it('空节点返回空串（不会渲染出 undefined）', () => {
    expect(serializeRichInput(null)).toBe('');
    expect(serializeRichInput(root([]))).toBe('');
  });
});

describe('richInputSegments：字符串 → 渲染段', () => {
  it('文本 + 表情切成两段，表情段带动图地址', () => {
    const segments = richInputSegments('嗨[[cat:03]]');
    expect(segments).toHaveLength(2);
    expect(segments[0]).toEqual({ type: 'text', value: '嗨' });
    expect(segments[1].type).toBe('sticker');
    expect(segments[1].id).toBe('03');
    expect(segments[1].src).toContain('/sticker-packs/mianqiu/v1/cat-03.webp');
  });

  it('非法 token 原样留在文本段（不吞字符）', () => {
    const segments = richInputSegments('[[cat:99]]');
    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({ type: 'text', value: '[[cat:99]]' });
  });
});
