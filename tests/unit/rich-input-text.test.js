import { describe, expect, it } from 'vitest';
import {
  richInputPointAt,
  richInputSegments,
  serializeRichInput,
  stickerNeighborOfCaret,
} from '../../src/utils/rich-input-text.js';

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

  /* ── 空行（回归：论坛加猫之后详情页换行塌陷）─────────────────────────
     症状：回车两次只留一个换行，段落中间的空白行整段消失。
     根因：旧逻辑「上一个 part 已以 \n 结尾就不再补」，第二个空块因此吞掉自己的换行。 */
  it('回车两次：中间那行空行必须留成一个换行', () => {
    const dom = root([text('第一行'), el('DIV', [el('BR')]), el('DIV', [text('第二行')])]);
    expect(serializeRichInput(dom)).toBe('第一行\n\n第二行');
  });

  it('连续两个空行 = 三个换行（每个块边界各算一次）', () => {
    const dom = root([
      text('A'),
      el('DIV', [el('BR')]),
      el('DIV', [el('BR')]),
      el('DIV', [text('B')]),
    ]);
    expect(serializeRichInput(dom)).toBe('A\n\n\nB');
  });

  it('开头的空行也要留住（首个空块不是第一个节点时补换行）', () => {
    const dom = root([el('DIV', [el('BR')]), el('DIV', [text('第二行')])]);
    expect(serializeRichInput(dom)).toBe('\n第二行');
  });
});

/**
 * pointAt 是 serializeRichInput 的逆运算（序列化下标 → DOM 点），
 * 供 @ 提及「删掉光标前 N 个字符」使用。两者换行口径必须一致，
 * 否则多行正文里提及替换会多删/少删字符。这里用同一套节点桩钉住。
 */
const pointTo = (point) =>
  point ? { tag: point.node.tagName || '#text', offset: point.offset } : null;

describe('richInputPointAt：序列化下标 → DOM 点', () => {
  it('单行文本内取点', () => {
    const dom = root([text('你好世界')]);
    expect(pointTo(richInputPointAt(dom, 2))).toEqual({ tag: '#text', offset: 2 });
  });

  it('跨块边界：下标落在第二行开头', () => {
    const dom = root([text('一'), el('DIV', [text('二')])]);
    // "一\n二"：下标 2 = “二”开头
    expect(pointTo(richInputPointAt(dom, 2))).toEqual({ tag: '#text', offset: 0 });
  });

  it('空块边界也与序列化对齐（含空行时不多算占位 br）', () => {
    const dom = root([text('A'), el('DIV', [el('BR')]), el('DIV', [text('@张')])]);
    // "A\n\n@张"：下标 3 = “@张”开头
    expect(pointTo(richInputPointAt(dom, 3))).toEqual({ tag: '#text', offset: 0 });
  });

  it('表情按 token 长度计（一个表情占 12 个字符）', () => {
    const dom = root([text('看'), stickerImg('07'), text(' ')]);
    // "看[[cat:07]] "：下标 1 = 表情前
    expect(pointTo(richInputPointAt(dom, 1))).toEqual({ tag: '#text', offset: 1 });
  });
});

/**
 * 删除键要一次删掉紧贴光标的表情（回归：点猫之后按删除要按很多次）。
 * 这里只钉「谁是紧邻表情」这步纯判定；真正删 DOM + 落光标由组件与探针负责。
 */
describe('stickerNeighborOfCaret：光标紧邻的表情图', () => {
  const linkPrev = (node, prev) => {
    node.previousSibling = prev;
    return node;
  };

  it('光标在文字开头、前一个兄弟是表情 → 命中（Backspace）', () => {
    const img = stickerImg('05');
    const t = linkPrev(text('后面文字'), img);
    expect(stickerNeighborOfCaret({ startContainer: t, startOffset: 0 }, 'before')).toBe(img);
  });

  it('光标前面还有字 → 不命中', () => {
    const img = stickerImg('05');
    const t = linkPrev(text('ab'), img);
    expect(stickerNeighborOfCaret({ startContainer: t, startOffset: 1 }, 'before')).toBe(null);
  });

  it('元素容器：光标在第 0 位、后一个子节点是表情 → 命中（Delete）', () => {
    const img = stickerImg('06');
    const holder = el('DIV', [img, text('x')]);
    expect(stickerNeighborOfCaret({ startContainer: holder, startOffset: 0 }, 'after')).toBe(img);
  });

  it('元素容器：光标前一个子节点是表情 → 命中（Backspace）', () => {
    const img = stickerImg('07');
    const holder = el('DIV', [text('x'), img]);
    expect(stickerNeighborOfCaret({ startContainer: holder, startOffset: 2 }, 'before')).toBe(img);
  });

  it('光标在文字末尾、后一个兄弟是表情 → 命中（Delete）', () => {
    const img = stickerImg('08');
    const t = text('后面');
    t.nextSibling = img;
    expect(stickerNeighborOfCaret({ startContainer: t, startOffset: 2 }, 'after')).toBe(img);
  });

  it('没有紧邻表情 → null', () => {
    expect(
      stickerNeighborOfCaret({ startContainer: el('DIV', []), startOffset: 0 }, 'before'),
    ).toBe(null);
    expect(stickerNeighborOfCaret(null, 'before')).toBe(null);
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
