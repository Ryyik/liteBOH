import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import sql from 'highlight.js/lib/languages/sql'
import markdown from 'highlight.js/lib/languages/markdown'

/** 常用语言随核心一次性注册；其余语言按纯文本显示 */
const languages = {
  javascript,
  typescript,
  python,
  bash,
  json,
  xml,
  css,
  sql,
  markdown,
}

for (const [name, language] of Object.entries(languages)) {
  hljs.registerLanguage(name, language)
}

/** 代码块语言名 → highlight.js 语言名（其内置别名之外补齐） */
const aliases: Record<string, string> = {
  vue: 'xml',
  shell: 'bash',
  zsh: 'bash',
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 支持高亮时返回 highlight.js 语言名，否则返回 null */
export function getHighlightLang(infostring: string): string | null {
  const key = infostring.trim().toLowerCase()
  if (!key) {
    return null
  }
  const lang = Object.hasOwn(aliases, key) ? aliases[key] : key
  return hljs.getLanguage(lang) ? lang : null
}

export function isHighlightLoaded(lang: string): boolean {
  return hljs.getLanguage(lang) !== undefined
}

/** 语言包全部静态注册，保留异步接口以兼容按需加载的调用形态 */
export function loadHighlight(lang: string): Promise<unknown> {
  return Promise.resolve(hljs.getLanguage(lang))
}

/** 高亮源码；lang 为 null（不支持或尚未就绪）时按纯文本转义输出 */
export function highlightCode(code: string, lang: string | null): string {
  if (lang === null || !hljs.getLanguage(lang)) {
    return escapeHtml(code)
  }
  return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
}
