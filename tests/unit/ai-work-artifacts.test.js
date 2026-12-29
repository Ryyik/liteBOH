// tests/unit/ai-work-artifacts.test.js
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  artifactFileName,
  artifactToCsv,
  artifactToHtmlDocument,
  artifactToMarkdown,
  downloadArtifact,
} from '../../src/utils/ai/artifacts.ts';
import {
  isSurface,
  readSurfaceFromHash,
  syncSurfaceHash,
  writeSurfaceToHash,
} from '../../src/islands/ai-chat/boh/work/surface.ts';
import { collectArtifacts } from '../../src/islands/ai-chat/boh/work/Workbench.tsx';

const md = {
  id: 'a1',
  kind: 'markdown',
  title: '对比',
  content: '| 模型 | 价格 |\n|---|---|\n| A | 10 |\n| B | 20 |',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Bolek Work 产物导出', () => {
  it('markdown 表格 → CSV', () => {
    const csv = artifactToCsv(md);
    expect(csv).toBe('模型,价格\nA,10\nB,20');
  });
  it('无表格返回空串', () => {
    expect(artifactToCsv({ ...md, content: '纯文字' })).toBe('');
  });
  it('CSV 转义与分隔行/对齐冒号/无外框表格', () => {
    const tricky = {
      ...md,
      content:
        '前文\n\n| 名称 | 备注 |\n| :--- | ---: |\n| A, B | 说 "好" |\n| C | 多行<br> |\n\n后文 | 不是表格',
    };
    expect(artifactToCsv(tricky)).toBe('名称,备注\n"A, B","说 ""好"""\nC,多行<br>');
    const noOuterPipes = { ...md, content: '模型 | 价格\n--- | ---\nA | 10' };
    expect(artifactToCsv(noOuterPipes)).toBe('模型,价格\nA,10');
  });
  it('csv 产物原样返回（去首尾空白）；非表格 markdown 返回空串', () => {
    expect(artifactToCsv({ id: 'c', kind: 'csv', title: '表', content: 'a,b\n1,2\n' })).toBe(
      'a,b\n1,2',
    );
    expect(artifactToCsv({ ...md, content: '| 只有一行 |' })).toBe('');
  });
  it('artifactToHtmlDocument：html 原样返回；markdown 等包成转义后的 <pre> 文档', () => {
    const html = { id: 'h', kind: 'html', title: '页', content: '<!doctype html><h1>Hi</h1>' };
    expect(artifactToHtmlDocument(html)).toBe(html.content);
    const doc = artifactToHtmlDocument({
      id: 'm',
      kind: 'markdown',
      title: '说明 <1>',
      content: '# 标题\n<script>alert(1)</script>',
    });
    expect(doc).toContain('<pre>');
    expect(doc).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(doc).not.toContain('<script>alert(1)</script>');
    expect(doc).toContain('说明 &lt;1&gt;');
  });
  it('artifactToMarkdown：markdown 原样；html/csv 放代码栅栏', () => {
    expect(artifactToMarkdown(md)).toBe(md.content);
    expect(artifactToMarkdown({ ...md, kind: 'html', content: '<p>x</p>' })).toBe(
      '```html\n<p>x</p>\n```',
    );
    expect(artifactToMarkdown({ ...md, kind: 'docx', content: '# 文档' })).toBe('# 文档');
  });
  it('下载文件名：非法字符替换、空白收敛、空标题回退', () => {
    expect(artifactFileName({ kind: 'markdown', title: '竞品/对比: A?' })).toBe('竞品_对比_ A_.md');
    expect(artifactFileName({ kind: 'html', title: '   ' })).toBe('artifact.html');
    expect(artifactFileName({ kind: 'csv', title: '表格' })).toBe('表格.csv');
  });
});

const stubDownload = () => {
  const anchors = [];
  const blobs = [];
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    blobs.push(blob);
    return `blob:mock-${blobs.length}`;
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const body = { appendChild: vi.fn() };
  vi.stubGlobal('document', {
    body,
    documentElement: body,
    createElement: vi.fn((tag) => {
      const anchor = {
        tag,
        href: '',
        download: '',
        rel: '',
        style: {},
        click: vi.fn(),
        remove: vi.fn(),
      };
      anchors.push(anchor);
      return anchor;
    }),
  });
  return { anchors, blobs, body, createObjectURL, revokeObjectURL };
};

describe('Bolek Work 产物下载（Blob + a[download]）', () => {
  it('html / markdown / csv 走对应 Blob 与扩展名', async () => {
    const stub = stubDownload();
    await downloadArtifact({ id: 'h', kind: 'html', title: '页面', content: '<h1>Hi</h1>' });
    expect(stub.anchors[0].download).toBe('页面.html');
    expect(stub.anchors[0].href).toBe('blob:mock-1');
    expect(stub.anchors[0].click).toHaveBeenCalledTimes(1);
    expect(stub.anchors[0].remove).toHaveBeenCalledTimes(1);
    expect(stub.blobs[0].type).toContain('text/html');

    await downloadArtifact({ id: 'm', kind: 'markdown', title: '说明', content: '# 标题' });
    expect(stub.anchors[1].download).toBe('说明.md');
    expect(stub.blobs[1].type).toContain('text/markdown');

    await downloadArtifact({ id: 'c', kind: 'csv', title: '表', content: 'a,b\n1,2' });
    expect(stub.anchors[2].download).toBe('表.csv');
    expect(stub.blobs[2].type).toContain('text/csv');
  });
  it('docx / pptx 在下载时动态生成并产出非空二进制', async () => {
    const stub = stubDownload();
    await downloadArtifact({
      id: 'd',
      kind: 'docx',
      title: '周报',
      content: '# 本周\n- 完成导出\n普通段落',
    });
    expect(stub.anchors[0].download).toBe('周报.docx');
    expect(stub.blobs[0].size).toBeGreaterThan(1000);
    expect(stub.blobs[0].type).toContain('wordprocessingml');

    await downloadArtifact({
      id: 'p',
      kind: 'pptx',
      title: '汇报',
      content: '# 封面\n第一页要点\n## 第二页\n- 要点一\n- 要点二',
    });
    expect(stub.anchors[1].download).toBe('汇报.pptx');
    expect(stub.blobs[1].size).toBeGreaterThan(1000);
    expect(stub.blobs[1].type).toContain('presentationml');
  });
});

describe('Bolek Work 形态 hash query 同步', () => {
  it('读写 ?surface=work，并保留其它 query', () => {
    expect(isSurface('work')).toBe(true);
    expect(isSurface('chat')).toBe(true);
    expect(isSurface('other')).toBe(false);
    expect(readSurfaceFromHash('#/ai-chat?surface=work')).toBe('work');
    expect(readSurfaceFromHash('#/ai-chat?surface=chat')).toBeNull();
    expect(readSurfaceFromHash('#/ai-chat')).toBeNull();
    expect(writeSurfaceToHash('#/ai-chat?foo=1', 'work')).toBe('#/ai-chat?foo=1&surface=work');
    expect(writeSurfaceToHash('#/ai-chat?surface=work&foo=1', 'chat')).toBe('#/ai-chat?foo=1');
    expect(writeSurfaceToHash('#/ai-chat', 'chat')).toBe('#/ai-chat');
    // 没有 hash 路由时不在 location.search 里伪造 ?surface=work
    expect(writeSurfaceToHash('', 'work')).toBe('');
    expect(writeSurfaceToHash('', 'chat')).toBe('');
  });

  it('syncSurfaceHash 保留 history.state（Vue Router），空 hash 时不写地址栏', () => {
    const state = { back: '/ai-chat', current: '/ai-chat', forward: null, position: 2 };
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { hash: '#/ai-chat?foo=1' },
      history: { state, replaceState },
    });
    syncSurfaceHash('work');
    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(state, '', '#/ai-chat?foo=1&surface=work');

    replaceState.mockClear();
    window.location.hash = '';
    syncSurfaceHash('work');
    expect(replaceState).not.toHaveBeenCalled();
    syncSurfaceHash('chat');
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('Bolek Work 工作台产物汇总', () => {
  const assistant = (id, blocks) => ({
    id,
    role: 'assistant',
    createdAt: 1,
    model: null,
    prefix: false,
    status: 'done',
    blocks,
  });
  const session = (messages) => ({
    id: 's1',
    title: 't',
    createdAt: 1,
    updatedAt: 1,
    messages,
  });

  it('同 id 同内容去重；历史撞号（同 id 不同内容）全部保留且新产物追加在末尾', () => {
    const a = { id: 'art_x_0', kind: 'markdown', title: 'A', content: 'a' };
    const b = { id: 'art_x_0', kind: 'markdown', title: 'B', content: 'b' };
    const c = { id: 'art_y_0', kind: 'html', title: 'C', content: '<p>c</p>' };
    const entries = collectArtifacts(
      session([
        assistant('m1', [
          { type: 'artifact', artifact: a },
          { type: 'artifact', artifact: b },
        ]),
        assistant('m2', [
          { type: 'artifact', artifact: c },
          { type: 'artifact', artifact: a },
        ]),
      ]),
    );
    expect(entries.map((entry) => entry.artifact.title)).toEqual(['A', 'B', 'C']);
    expect(new Set(entries.map((entry) => entry.key)).size).toBe(3);
    expect(entries[1].key).toBe('art_x_0#2');
  });
});

describe('Bolek Work 接线守卫', () => {
  const read = (p) => readFileSync(p, 'utf8');

  it('settings.surface 写 boh-ai:surface 真源；store 用当前 surface 而不是写死 chat', async () => {
    localStorage.clear();
    const settings = await import('../../src/islands/ai-chat/app/services/settings.ts');
    settings.setSurface('work');
    expect(localStorage.getItem('boh-ai:surface')).toBe('work');
    expect(settings.useSettings.getState().surface).toBe('work');
    settings.setSurface('chat');
    expect(localStorage.getItem('boh-ai:surface')).toBe('chat');
    localStorage.clear();

    const store = read('src/islands/ai-chat/app/services/chat/store.ts');
    expect(store).toMatch(/useSettings\.getState\(\)\.surface/);
    expect(store).toMatch(/buildSystemPrompt\(\{\s*surface,\s*tools:/);
    const call = store.slice(store.indexOf('runAgentTurn('));
    expect(call.slice(0, 600)).toMatch(/surface,\s*\n\s*signal:/);
    expect(call.slice(0, 600)).not.toMatch(/surface:\s*'chat'/);
  });

  it('App 直接调 applySurface（不再监听 window 事件）、挂 data-surface 与 Workbench', () => {
    const app = read('src/islands/ai-chat/app/app/App.tsx');
    expect(app).toContain("from '../../boh/work/Workbench.js'");
    // plans/054 · Lane B：surface 切换不再经 window 事件，App 直接 import applySurface 并调用
    expect(app).toMatch(
      /import \{[^}]*applySurface[^}]*\} from '\.\.\/\.\.\/boh\/work\/surface\.js'/,
    );
    expect(app).not.toContain('SURFACE_EVENT');
    expect(app).not.toContain("addEventListener('boh-ai:set-surface'");
    expect(app).toMatch(/readSurfaceFromHash\(window\.location\.hash\)/);
    expect(app).toMatch(/data-surface=\{surface\}/);
    expect(app).toMatch(/surface === 'work' \? \(/);
  });

  it('Workbench：iframe 仅 allow-scripts（不授予同源）、下载走 downloadArtifact、含工作台无障碍名称', () => {
    const wb = read('src/islands/ai-chat/boh/work/Workbench.tsx');
    expect(wb).toMatch(/sandbox="allow-scripts"/);
    expect(wb).not.toContain('allow-same-origin');
    expect(wb).toContain('artifactToHtmlDocument(active)');
    expect(wb).toContain('downloadArtifact(artifact)');
    expect(wb).toContain('aria-label="Bolek Work 工作台"');
    expect(wb).toContain('aria-label="收起工作台"');
    expect(wb).toContain('工作台');
    expect(wb).toMatch(/data-boh-workbench/);
  });

  it('双栏布局只在 surface=work 的宽屏下用 grid minmax(0,1fr) 380px', () => {
    const css = read('src/islands/ai-chat/boh/work/work.css');
    expect(css).toMatch(/@media \(min-width: 1024px\)/);
    expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+380px/);
    expect(css).toMatch(/\[data-surface='work'\]/);
  });
});
