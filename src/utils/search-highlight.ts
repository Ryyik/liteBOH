/**
 * 搜索高亮的唯一实现（`[[…]]` 标记 → 文本节点渲染，无 v-html）
 *
 * 为什么单独一个模块（不是放在 config/site-search-sources.ts 里）：
 * 那个 config 会连带 __import__ 一堆本地索引（教程 / 下载 / 角色书 / MBTI / 主题…），
 * 被懒加载的 `/search` 页引用会把它们整体拽进该页 chunk。这里只留纯字符串逻辑，
 * 全局搜索面板（config）与搜索页（views/Search）共用同一份，改标记口径只改一处。
 *
 * 契约：
 *   · `markMatches` 只**添加**标记，不转义、不拼 HTML —— 渲染端负责把标记拆成
 *     普通文本节点 + `<mark>`，因此正文里的 HTML 标签只会作为文字出现。
 *   · `buildLocalExcerpt` 输出「关键词周边窗口」并打标；窗口口径 +16/−44 与
 *     后端 `forum_search_excerpt` 对齐（超窗口时两端补 `…`）。
 *   · `splitMarks` 只认完整的 `[[…]]`（非贪婪）；落单的半截标记按普通文本交付。
 */

/** 大小写不敏感地把 query 的每次出现包上 `[[..]]` 高亮标记 */
export const markMatches = (text: string, query: string): string => {
  if (!text || !query) return text;
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let out = '';
  let i = 0;
  for (;;) {
    const idx = lower.indexOf(q, i);
    if (idx < 0) {
      out += text.slice(i);
      break;
    }
    out += `${text.slice(i, idx)}[[${text.slice(idx, idx + q.length)}]]`;
    i = idx + q.length;
  }
  return out;
};

/** 截取关键词周边窗口（对齐后端 forum_search_excerpt 的口径），并给命中打标 */
export const buildLocalExcerpt = (text: string, query: string, before = 16, after = 44): string => {
  const src = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  const q = String(query || '').trim();
  if (!src) return '';
  let windowText: string;
  if (!q) {
    windowText = src.slice(0, before + after);
  } else {
    const idx = src.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) {
      windowText = src.slice(0, before + after);
    } else {
      const start = Math.max(0, idx - before);
      const end = Math.min(src.length, idx + q.length + after);
      windowText = `${start > 0 ? '…' : ''}${src.slice(start, end)}${end < src.length ? '…' : ''}`;
    }
  }
  return markMatches(windowText, q);
};

/** 搜索页结果卡片正文片段结构（渲染端只按 `marked` 切 `<mark>` / 文本节点） */
export interface SnippetPart {
  key: number;
  text: string;
  marked: boolean;
}

/** 把 `[[..]]` 标记拆成文本节点描述；未闭合的半截标记按普通文本交付 */
export const splitMarks = (text: string | null | undefined): SnippetPart[] =>
  String(text || '')
    .split(/(\[\[[\s\S]*?\]\])/g)
    .filter(Boolean)
    .map((part, index) => ({
      text: part.startsWith('[[') && part.endsWith(']]') ? part.slice(2, -2) : part,
      marked: part.startsWith('[[') && part.endsWith(']]'),
      key: index,
    }));

/**
 * 搜索结果卡片正文：服务端 `search_excerpt` 优先（自带标记），
 * 缺省时回退正文并走同一套本地打标 —— 回退分支不能再变成「纯正文不高亮」。
 */
export const buildResultSnippet = (
  post: { search_excerpt?: string | null; body?: string | null; content?: string | null } | null,
  query: string,
): string => post?.search_excerpt || buildLocalExcerpt(post?.body || post?.content || '', query);
