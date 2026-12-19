/**
 * Bolek Work 产物导出：纯函数（html / markdown / csv）+ 按需加载的 docx / pptx 生成。
 *
 * 约定：
 *   · 这里不读写 UI / 状态，也不修改入参 artifact；
 *   · docx / pptxgenjs 只在真正下载时才动态 import，避免把两套重量级库拉进首屏闭包；
 *   · html 产物在 iframe 中预览（sandbox 只给 allow-scripts，不授予同源），
 *     markdown 等文本产物用转义后的 <pre> 文档。
 */
import type { WorkArtifact } from './types.js';

const KIND_EXT: Record<WorkArtifact['kind'], string> = {
  html: 'html',
  markdown: 'md',
  docx: 'docx',
  pptx: 'pptx',
  csv: 'csv',
};

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);

const markdownLines = (content: string): string[] => content.replace(/\r\n?/g, '\n').split('\n');

/** 轻量剥离行内 markdown 记号（标题前缀 / 列表符号 / 粗斜体 / 行内代码 / 链接） */
const stripInlineMarkdown = (text: string): string =>
  text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim();

/** 用于 iframe srcDoc：html 产物原样返回；其余类型包成转义后的 <pre> 文档。 */
export const artifactToHtmlDocument = (artifact: WorkArtifact): string => {
  if (artifact.kind === 'html') {
    return artifact.content;
  }
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(artifact.title)}</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 16px; font: 14px/1.7 system-ui, -apple-system, sans-serif; }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; }
</style>
</head>
<body><pre>${escapeHtml(artifact.content)}</pre></body>
</html>`;
};

/** 产物的 markdown 文本形态：markdown 原样返回，html / csv 放进代码栅栏，docx / pptx 返回源文本。 */
export const artifactToMarkdown = (artifact: WorkArtifact): string => {
  switch (artifact.kind) {
    case 'markdown':
      return artifact.content;
    case 'html':
      return ['```html', artifact.content, '```'].join('\n');
    case 'csv':
      return ['```csv', artifact.content, '```'].join('\n');
    default:
      return artifact.content;
  }
};

const splitTableRow = (line: string): string[] => {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      cell += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(cell.trim());
      cell = '';
      continue;
    }
    cell += ch;
  }
  cells.push(cell.trim());
  return cells;
};

const isSeparatorRow = (cells: string[]): boolean =>
  cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell.replace(/\s+/g, '')));

const csvEscape = (value: string): string =>
  /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/**
 * 把产物转成 CSV：csv 产物原样（去首尾空白）；markdown 取第一张表格；
 * 没有表格返回 ''。单元格含逗号 / 双引号 / 换行时按 RFC 4180 加引号并翻倍双引号。
 */
export const artifactToCsv = (artifact: WorkArtifact): string => {
  if (artifact.kind === 'csv') {
    return artifact.content.trim();
  }
  const lines = markdownLines(artifact.content);
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (!lines[i].includes('|')) continue;
    const header = splitTableRow(lines[i]);
    const separator = splitTableRow(lines[i + 1]);
    if (header.length === 0 || separator.length !== header.length || !isSeparatorRow(separator)) {
      continue;
    }
    const rows: string[][] = [header];
    for (let j = i + 2; j < lines.length; j += 1) {
      const line = lines[j];
      if (!line.trim() || !line.includes('|')) break;
      rows.push(splitTableRow(line));
    }
    return rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  }
  return '';
};

/** 下载文件名：`${safeTitle(title)}.${ext}`（非法路径字符替换为下划线，空标题回退 artifact）。 */
export const artifactFileName = (artifact: Pick<WorkArtifact, 'kind' | 'title'>): string => {
  const safeTitle =
    artifact.title
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '')
      .slice(0, 80) || 'artifact';
  return `${safeTitle}.${KIND_EXT[artifact.kind]}`;
};

const buildDocxBlob = async (artifact: WorkArtifact): Promise<Blob> => {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');
  const children = markdownLines(artifact.content).map((line) => {
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level =
        heading[1].length === 1
          ? HeadingLevel.HEADING_1
          : heading[1].length === 2
            ? HeadingLevel.HEADING_2
            : HeadingLevel.HEADING_3;
      return new Paragraph({ text: stripInlineMarkdown(heading[2]) || ' ', heading: level });
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      return new Paragraph({ text: stripInlineMarkdown(bullet[1]), bullet: { level: 0 } });
    }
    if (!line.trim()) {
      return new Paragraph({ text: '' });
    }
    return new Paragraph({ children: [new TextRun(stripInlineMarkdown(line))] });
  });
  if (children.length === 0) {
    children.push(new Paragraph({ text: '' }));
  }
  const doc = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  return blob.type ? blob : new Blob([blob], { type: DOCX_MIME });
};

type SlideSpec = { title: string; lines: string[] };

/** 按 `#` / `##` 标题分页：标题即幻灯片标题，其后的非空行作为要点。 */
const buildPptxSlides = (content: string, fallbackTitle: string): SlideSpec[] => {
  const slides: SlideSpec[] = [];
  let current: SlideSpec | null = null;
  for (const raw of markdownLines(content)) {
    const line = raw.trim();
    const heading = line.match(/^#{1,2}\s+(.+)$/);
    if (heading) {
      current = { title: stripInlineMarkdown(heading[1]) || fallbackTitle, lines: [] };
      slides.push(current);
      continue;
    }
    if (!current) {
      if (!line) continue;
      current = { title: fallbackTitle, lines: [] };
      slides.push(current);
    }
    if (!line) continue;
    current.lines.push(stripInlineMarkdown(line));
  }
  if (slides.length === 0) {
    slides.push({ title: fallbackTitle, lines: [] });
  }
  return slides;
};

const buildPptxBlob = async (artifact: WorkArtifact): Promise<Blob> => {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  for (const spec of buildPptxSlides(artifact.content, artifact.title)) {
    const slide = pptx.addSlide();
    slide.addText(spec.title, {
      x: 0.6,
      y: 0.4,
      w: 12,
      h: 0.9,
      fontSize: 28,
      bold: true,
    });
    if (spec.lines.length > 0) {
      slide.addText(spec.lines.map((line) => `• ${line}`).join('\n'), {
        x: 0.6,
        y: 1.4,
        w: 12,
        h: 4.8,
        fontSize: 16,
        valign: 'top',
      });
    }
  }
  const output = await pptx.write({ outputType: 'blob' });
  if (output instanceof Blob) {
    // pptxgenjs 写出的 Blob 类型是 application/zip；下载文件名已带 .pptx，这里归一成规范 MIME
    return output.type === PPTX_MIME ? output : new Blob([output], { type: PPTX_MIME });
  }
  return new Blob([output as BlobPart], { type: PPTX_MIME });
};

const triggerDownload = (blob: Blob, filename: string): void => {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    throw new Error('当前环境不支持文件下载');
  }
  const createObjectURL = URL.createObjectURL?.bind(URL);
  const revokeObjectURL = URL.revokeObjectURL?.bind(URL);
  if (!createObjectURL) {
    throw new Error('当前环境不支持文件下载');
  }
  const url = createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  (document.body ?? document.documentElement).appendChild(anchor);
  anchor.click();
  anchor.remove();
  if (revokeObjectURL) {
    setTimeout(() => revokeObjectURL(url), 1000);
  }
};

/** 按产物类型生成 Blob 并触发浏览器下载；docx / pptx 在下载时才加载对应依赖。 */
export const downloadArtifact = async (artifact: WorkArtifact): Promise<void> => {
  let blob: Blob;
  switch (artifact.kind) {
    case 'html':
      blob = new Blob([artifact.content], { type: 'text/html;charset=utf-8' });
      break;
    case 'markdown':
      blob = new Blob([artifactToMarkdown(artifact)], { type: 'text/markdown;charset=utf-8' });
      break;
    case 'csv':
      blob = new Blob([artifactToCsv(artifact)], { type: 'text/csv;charset=utf-8' });
      break;
    case 'docx':
      blob = await buildDocxBlob(artifact);
      break;
    case 'pptx':
      blob = await buildPptxBlob(artifact);
      break;
    default:
      throw new Error(`不支持的产物类型：${String((artifact as WorkArtifact).kind)}`);
  }
  triggerDownload(blob, artifactFileName(artifact));
};
