#!/usr/bin/env node
/**
 * check-db-drift.mjs — 「仓库迁移链最终定义 vs 线上库定义」漂移检测（线上档，只读）
 *
 * ## 为什么需要这道门禁（判据 / 成因）
 *
 * 2026-12 注册链路审计实锤了一类生产漂移：`supabase/migrations/2026112602_email_registered_check.sql`
 * 在 git 里被**原地改写**（`ed599ee6` 建「真查 auth.users」版 → `8e619f8d` 改成「恒 return false」版），
 * 但 `supabase_migrations.schema_migrations` 早已登记 version `2026112602`，
 * `supabase db push` 视其已应用、**永不重放** ⇒ 线上 `is_email_registered` 至今仍是旧版
 * （邮箱枚举 oracle 一直开着）。
 *
 * 既有门禁为什么都看不见它：
 * - 源码层单测（`tests/unit/auth-weekly-regressions.test.js`）测的是**源码契约**，对漂移永远绿；
 * - `check:db-lint` 查函数体**运行期必错**（引用不存在的对象），旧版函数体是自洽的；
 * - `check:db-advisors` 查**提权 / RLS / search_path**，不查函数体内容。
 * 三者共同的盲区：**没人把「仓库以为的定义」和「线上真实的定义」对账**。本脚本补这一条。
 *
 * ## 判据（口径）
 *
 *   匹配键 = `函数名#参数个数`（线上取 pronargs；仓库解析括号感知的顶层逗号数——避开默认值字符串里的逗号）。
 *   对每个「仓库链里有**已登记**定义」的键，比较
 *   normalize(最后一个已登记定义事件的函数体) 与
 *   normalize(pg_get_functiondef(oid) 的函数体)。
 *   normalize = 剥行注释（引号感知）→ 折叠全部空白 → trim。
 *   不一致 → drift（exit 1）。只报告，不修数据库；全链路只有两条 read-only SELECT。
 *
 * 解析口径（**词法分段**，不是裸正则）：
 *   每个迁移文件先切成 code / line-comment / block-comment（可嵌套）/ 单引号串 /
 *   双引号标识符 / dollar-quoted 块（按标签配对，支持 `$$`、`$function$`、`$cron$` 等）六类段；
 *   `create [or replace] function` 只在 **code 段**里匹配 —— 注释里、字符串里、
 *   DO 块 / dynamic `execute $ddl$…$ddl$` 里的出现一律不会被当成定义。
 *   函数体 = 该定义之后、同一个顶层语句（中间无 `;`）内的第一个 dollar 段内容。
 *   同名链按版本号升序重放全部事件：def / drop / **rename**（`alter function … rename to`，
 *   2026112201 的 bohai→bolek 改名若不处理会假报 missing-online）。
 *   drop 额外扫 **DO 块内容**（update_health_updated_at 的 drop 就藏在 DO 块里，
 *   顶层口径扫不到会假报 missing-online）；函数体内部的 drop 不扫（动态语义不可靠）。
 *   「已应用」= 该版本在 `supabase_migrations.schema_migrations` 里登记（登记是唯一的已应用判据，
 *   这也正是本漂移的成因 —— 文件被原地改写但版本登记不变，db push 永不重放）。
 *   比对基准 = **该键事件流里最后一个「已登记」事件**；其后的未登记迁移视为「还没 push」，
 *   不拿它判红；但若线上函数体恰好等于某条未登记迁移的定义，归为 pushedUnregistered
 *   （内容已手动上线、只是没登记版本）警示而不判红。
 *
 * ## 盲区（刻意不覆盖，宁可少报不假红）
 *
 * 1. 只比**函数体（prosrc）**，不比头部属性：SECURITY DEFINER / search_path / volatility /
 *    grant 的漂移归 `check:db-advisors` 与 `security:anon-check` 管。
 * 2. 只覆盖 `public` schema 的 `prokind='f'` 函数；**procedure / trigger / view / 表结构**不在范围。
 * 3. 单引号函数体（`as 'select …'`）记为 unsupported 并跳过（实测本仓迁移里没有真身，
 *    唯一一处出现在 dynamic-SQL 字符串里，已被分段口径排除）。
 * 4. 同名**同参数个数**的不同类型重载（如 f(int) 与 f(text)）在线上会撞键，归 ambiguous 不判；
 *    本仓纪律本就禁止同名异签（42725）。
 * 5. 注释与空白差异被归一化吸收：纯注释漂移**不报**（这是避免假红的代价）。
 * 6. 线上存在但迁移链里没有的函数（手工建的）归 extraOnline，只列不判红。
 * 7. 线上内容 = 某条**未登记**迁移的定义时归 pushedUnregistered（警示不判红）——
 *    「手动 push 了内容但没写 schema_migrations」这条漂移路径因此看不见，是刻意的保守。
 * 8. 比对基准之后的未登记迁移（真正的待 push 内容）不参与判红；纯 pending 函数只列清单。
 * 9. `alter function` 里只处理 rename；owner / security / search_path 类变更不参与。
 * 10. 注释里写的 `drop function`（被注释掉的意图）**不会**压制 missing-online——只有真代码段
 *     （顶层或 DO 块）里的 drop 才算数；函数体字符串里的 drop 也不算（动态执行与否不可静态判定）。
 *
 * ## 用法与退出码
 *
 *   node scripts/check-db-drift.mjs                      # 全量对账
 *   node scripts/check-db-drift.mjs --filter=is_email    # 只查名字含子串的对象
 *   node scripts/check-db-drift.mjs --json               # 机读出口（给 check:ratchets 类汇总器取数）
 *
 *   exit 0 = 已比对项全部一致（且真的拿到了线上数据、真的比了 ≥1 项）
 *   exit 1 = 发现漂移
 *   exit 2 = **跳过 / 不可判**（拿不到 token、project-ref、线上查询失败、schema_migrations 读不到，
 *            或本次比对数为 0）—— 跳过绝不打印「通过」；调用方必须区分 0 与 2。
 *
 * ⚠️ 刻意不接入 `verify` / `build:ci`（与 check-db-lint / check-db-advisors 同底线）：
 *    CI 没有 Management API token，接进去只会永远 exit 2 降级，变成假门禁。它是发布前的本地检查。
 * ⚠️ 不做基线文件：漂移检测的正确形态是「报告差异」，登记基线会把已知漂移洗白成绿。
 *
 * 凭据 / SQL 通道复用 `scripts/lib/supabase-admin-api.mjs`（单一真源，勿再抄第 9 份）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAccessToken, readProjectRef, runQuery } from './lib/supabase-admin-api.mjs';

const TAG = '[check:db-drift]';
const argv = process.argv.slice(2);
const JSON_OUT = argv.includes('--json');
const filterArg = argv.find((a) => a.startsWith('--filter='));
const filterPos = argv.indexOf('--filter');
const FILTER = (
  filterArg ? filterArg.slice('--filter='.length) : filterPos !== -1 ? argv[filterPos + 1] : ''
).trim();

const log = (...a) => !JSON_OUT && console.log(...a);
const err = (...a) => !JSON_OUT && console.error(...a);

/** 分段：code | comment | string(单引号) | ident(双引号) | dollar($tag$…$tag$，空标签 $$ 亦可) */
const tokenizeSql = (text) => {
  const segs = [];
  let i = 0;
  let codeStart = 0;
  const flushCode = (end) => {
    if (end > codeStart) segs.push({ kind: 'code', start: codeStart, end });
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '-' && text[i + 1] === '-') {
      flushCode(i);
      let j = text.indexOf('\n', i);
      if (j === -1) j = text.length;
      segs.push({ kind: 'comment', start: i, end: j });
      i = codeStart = j;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      flushCode(i);
      let depth = 1;
      let j = i + 2;
      while (j < text.length && depth > 0) {
        if (text[j] === '/' && text[j + 1] === '*') {
          depth++;
          j += 2;
        } else if (text[j] === '*' && text[j + 1] === '/') {
          depth--;
          j += 2;
        } else j++;
      }
      segs.push({ kind: 'comment', start: i, end: j });
      i = codeStart = j;
      continue;
    }
    if (c === "'") {
      flushCode(i);
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "'") {
          if (text[j + 1] === "'") j += 2;
          else {
            j++;
            break;
          }
        } else j++;
      }
      segs.push({ kind: 'string', start: i, end: j });
      i = codeStart = j;
      continue;
    }
    if (c === '"') {
      flushCode(i);
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j++;
      j = Math.min(j + 1, text.length);
      segs.push({ kind: 'ident', start: i, end: j });
      i = codeStart = j;
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z0-9_]*)\$/.exec(text.slice(i, i + 64));
      if (m) {
        flushCode(i);
        const tag = m[0];
        const close = text.indexOf(tag, i + tag.length);
        const contentStart = i + tag.length;
        const contentEnd = close === -1 ? text.length : close;
        const end = close === -1 ? text.length : close + tag.length;
        segs.push({
          kind: 'dollar',
          tag,
          start: i,
          end,
          content: text.slice(contentStart, contentEnd),
        });
        i = codeStart = end;
        continue;
      }
    }
    i++;
  }
  flushCode(text.length);
  return segs;
};

/** 剥行注释（引号感知，逐行）——用于归一化函数体 */
const stripLineComments = (src) =>
  src
    .split('\n')
    .map((line) => {
      let inStr = false;
      for (let k = 0; k < line.length; k++) {
        const ch = line[k];
        if (inStr) {
          if (ch === "'") {
            if (line[k + 1] === "'") k++;
            else inStr = false;
          }
          continue;
        }
        if (ch === "'") inStr = true;
        else if (ch === '-' && line[k + 1] === '-') return line.slice(0, k);
      }
      return line;
    })
    .join('\n');

/** 归一化：剥行注释 → 折叠空白 → trim（体是 prosrc 原文，两侧同形态，无需折大小写） */
const normalizeBody = (raw) => stripLineComments(raw).replace(/\s+/g, ' ').trim();

const unquote = (s) =>
  String(s || '')
    .replace(/"/g, '')
    .trim()
    .toLowerCase();

/** 顶层逗号切分（括号感知），拆 `drop function a(text, text), b();` 这种多目标语句 */
const splitTopLevelCommas = (s) => {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
};

/** 从参数列表原文（含外层括号，如 `(uuid, uuid)` / `()`）数「顶层逗号」→ argcount；无括号 → null */
const countArgs = (listText) => {
  if (listText === undefined || listText === null) return null;
  let inner = String(listText).trim();
  if (inner.startsWith('(') && inner.endsWith(')')) inner = inner.slice(1, -1);
  if (!inner.trim()) return 0; // ()
  let depth = 0;
  let commas = 0;
  for (const ch of inner) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) commas++;
  }
  return commas + 1;
};

const DEF_RE =
  /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:if\s+not\s+exists\s+)?("(?:[^"]*)"|[A-Za-z_][\w$]*)(?:\s*\.\s*("(?:[^"]*)"|[A-Za-z_][\w$]*))?\s*\(/gi;
const DROP_RE = /\bdrop\s+function\s+(?:if\s+exists\s+)?([^;]+)/gi;
const RENAME_RE =
  /\balter\s+function\s+(?:if\s+exists\s+)?("(?:[^"]*)"|[A-Za-z_][\w$]*)(?:\s*\.\s*("(?:[^"]*)"|[A-Za-z_][\w$]*))?\s*(\([^;]*?\))?\s*rename\s+to\s*(?:(?:"[^"]*"|[A-Za-z_][\w$]*)\s*\.\s*)?("(?:[^"]*)"|[A-Za-z_][\w$]*)/gi;
const NAME_PART_RE = /^\s*("(?:[^"]*)"|[A-Za-z_][\w$]*)(?:\s*\.\s*("(?:[^"]*)"|[A-Za-z_][\w$]*))?/;

/** 从 code 段匹配点起，跨段数参数列表（string/ident/dollar 段视为不透明，其内逗号不计） */
const countArgsFromSegments = (text, segs, fromSegIdx, openGlobal) => {
  let depth = 1;
  let commas = 0;
  for (let ti = fromSegIdx; ti < segs.length; ti++) {
    const t = segs[ti];
    if (t.kind !== 'code') {
      // 不透明段里不应出现未配平的括号截断；dollar 出现在参数列表里 = 异常写法
      if (t.kind === 'dollar') return null;
      continue;
    }
    const from = Math.max(t.start, openGlobal);
    for (let k = from; k < t.end; k++) {
      const ch = text[k];
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') {
        if (ch === ')' && depth === 1)
          return commas === 0 && text.slice(openGlobal, k).trim() === '' ? 0 : commas + 1;
        depth--;
      } else if (ch === ',' && depth === 1) commas++;
      else if (ch === ';' && depth === 1) return null; // 语句在列表内截断
    }
  }
  return null;
};

const splitName = (first, second) => {
  const a = unquote(first);
  const b = second ? unquote(second) : '';
  return { schema: b ? a : '', name: b || a };
};

/** 解析单个迁移文件，按出现顺序返回事件流 */
const parseMigration = (text) => {
  const segs = tokenizeSql(text);
  const events = [];
  const unsupported = [];
  const codeTail = (si) => {
    for (let k = si - 1; k >= 0; k--) {
      if (segs[k].kind === 'code') return text.slice(segs[k].start, segs[k].end).trimEnd();
    }
    return '';
  };

  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si];

    // DO 块：`do … $$ … $$` 内部的 drop 是真 drop（本仓 update_health_updated_at 即藏于此），
    // 只对 drop 放开一级扫描；def 不放开（动态创建不算仓库链定义）。
    // DO 内容再做一次分段：字符串/注释里的 drop（如 format('drop function …%s…') 动态拼名）不算数。
    if (seg.kind === 'dollar') {
      if (/\bdo(\s+language\s+[A-Za-z_][\w$]*)?$/i.test(codeTail(si))) {
        const innerSegs = tokenizeSql(seg.content);
        for (const iseg of innerSegs) {
          if (iseg.kind !== 'code') continue;
          const innerText = seg.content.slice(iseg.start, iseg.end);
          DROP_RE.lastIndex = 0;
          for (const m of innerText.matchAll(DROP_RE)) {
            for (const part of splitTopLevelCommas(m[1])) {
              const np = NAME_PART_RE.exec(part);
              if (!np) continue;
              const { schema, name } = splitName(np[1], np[2]);
              const argList = /(\([\s\S]*\))/.exec(part.slice(np[0].length));
              events.push({
                kind: 'drop',
                schema,
                name,
                argcount: argList ? countArgs(argList[1]) : null,
                nested: 'do',
                pos: seg.start + iseg.start + m.index,
              });
            }
          }
        }
      }
      continue;
    }
    if (seg.kind !== 'code') continue;
    const segText = text.slice(seg.start, seg.end);

    DEF_RE.lastIndex = 0;
    for (const m of segText.matchAll(DEF_RE)) {
      const globalEnd = seg.start + m.index + m[0].length;
      const { schema, name } = splitName(m[1], m[2]);
      const argcount = countArgsFromSegments(text, segs, si, globalEnd);
      // 同一条顶层语句内的第一个 dollar 段 = 函数体；中途先遇到 `;` ⇒ 不是带 dollar 体的定义
      let body = null;
      for (let tj = si + 1; tj < segs.length; tj++) {
        const t = segs[tj];
        if (t.kind === 'dollar' && t.start >= globalEnd) {
          body = t.content;
          break;
        }
        if (t.kind === 'code') {
          const from = Math.max(t.start, globalEnd);
          if (t.end > from && text.slice(from, t.end).includes(';')) break;
        }
      }
      if (body !== null)
        events.push({
          kind: 'def',
          schema,
          name,
          argcount,
          body: normalizeBody(body),
          pos: seg.start + m.index,
        });
      else unsupported.push({ name, why: 'no-dollar-body-in-statement' });
    }

    DROP_RE.lastIndex = 0;
    for (const m of segText.matchAll(DROP_RE)) {
      for (const part of splitTopLevelCommas(m[1])) {
        const np = NAME_PART_RE.exec(part);
        if (!np) continue;
        const { schema, name } = splitName(np[1], np[2]);
        const argList = /(\([\s\S]*\))/.exec(part.slice(np[0].length));
        events.push({
          kind: 'drop',
          schema,
          name,
          argcount: argList ? countArgs(argList[1]) : null,
          pos: seg.start + m.index,
        });
      }
    }

    RENAME_RE.lastIndex = 0;
    for (const m of segText.matchAll(RENAME_RE)) {
      const { schema, name } = splitName(m[1], m[2]);
      events.push({
        kind: 'rename',
        schema,
        name,
        argcount: countArgs(m[3]),
        newName: unquote(m[4]),
        pos: seg.start + m.index,
      });
    }
  }
  events.sort((a, b) => a.pos - b.pos);
  return { events, unsupported };
};

/** 仓库链重放：version 升序展开成 (name#argcount) 事件流；rename 把流改挂到新名，drop(null) 广播到同名各流 */
const buildRepoStreams = (dir) => {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((x, y) => x.localeCompare(y));
  const byName = new Map(); // name -> [{...event, version, file}]
  let defCount = 0;
  let dropCount = 0;
  const unsupported = [];
  for (const f of files) {
    const version = (/^\d+/.exec(f) || [f.replace(/\.sql$/, '')])[0];
    const { events, unsupported: uns } = parseMigration(readFileSync(join(dir, f), 'utf-8'));
    for (const e of events) {
      if (e.schema && e.schema !== 'public') continue; // 非 public（auth./storage. 等）不在范围
      if (e.kind === 'rename') {
        const src = byName.get(e.name);
        const carried = src ? src.filter((x) => x.argcount === e.argcount) : [];
        if (!byName.has(e.newName)) byName.set(e.newName, []);
        for (const x of carried) byName.get(e.newName).push({ ...x, name: e.newName });
        if (src) for (const x of carried) src.splice(src.indexOf(x), 1);
        continue;
      }
      if (!byName.has(e.name)) byName.set(e.name, []);
      byName.get(e.name).push({ ...e, version, file: f });
      if (e.kind === 'def') defCount++;
      else dropCount++;
    }
    for (const u of uns) unsupported.push({ ...u, file: f, version });
  }
  // 展开为 name#argcount 流；drop(argcount=null) 复制进该名的每个流（无签名 drop 作用于全部重载）
  const streams = new Map(); // key `${name}#${n}` -> { name, argcount, events }
  for (const [name, evs] of byName) {
    const argcounts = [...new Set(evs.filter((e) => e.argcount !== null).map((e) => e.argcount))];
    for (const n of argcounts) {
      const ev = evs
        .filter((e) => e.argcount === n || (e.kind === 'drop' && e.argcount === null))
        .sort(
          (a, b) =>
            a.version.localeCompare(b.version) || a.file.localeCompare(b.file) || a.pos - b.pos,
        );
      streams.set(`${name}#${n}`, { name, argcount: n, events: ev });
    }
    if (!argcounts.length && evs.length) {
      streams.set(`${name}#*`, { name, argcount: null, events: evs });
    }
  }
  return { streams, files, defCount, dropCount, unsupported };
};

const extractOnlineBody = (def) => {
  const m = /\$([A-Za-z0-9_]*)\$/.exec(def);
  if (!m) return null;
  const open = m.index + m[0].length;
  const close = def.indexOf(m[0], open);
  if (close === -1) return null;
  return def.slice(open, close);
};

/** 首个差异位置 + 两侧上下文预览（帮人眼定位，不做逐行 diff） */
const firstDiff = (a, b) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const cut = (s) => s.slice(Math.max(0, i - 20), i + 60).trim();
  return { at: i, repo: cut(a), online: cut(b) };
};

const emitJson = (obj) => {
  if (JSON_OUT) console.log(JSON.stringify(obj, null, 2));
};

const main = async () => {
  const ROOT = process.cwd();
  const MIG_DIR = join(ROOT, 'supabase', 'migrations');
  const repo = buildRepoStreams(MIG_DIR);

  const token = readAccessToken();
  const ref = readProjectRef(ROOT);
  if (!token || !ref) {
    const reason = `缺少 Management API 凭据（token ${token ? '有' : '无'} / project-ref ${ref || '无'}）`;
    err(`${TAG} Skipped — ${reason}。跳过不代表通过。`);
    err('   设 SUPABASE_ACCESS_TOKEN（或本机 Supabase CLI 登录后走钥匙串）后重试。');
    emitJson({ tool: 'check-db-drift', status: 'skipped', reason, filter: FILTER || null });
    process.exit(2);
  }

  let onlineRows;
  let appliedVersions;
  try {
    onlineRows = await runQuery({
      ref,
      token,
      query: `select p.proname as name, p.pronargs as argcount, pg_get_functiondef(p.oid) as def
                from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.prokind = 'f'
               order by 1`,
    });
    const rows = await runQuery({
      ref,
      token,
      query: 'select version from supabase_migrations.schema_migrations',
    });
    appliedVersions = new Set(rows.map((r) => String(r.version).trim()));
  } catch (e) {
    const reason = `线上查询失败：${String(e.message).slice(0, 200)}`;
    err(`${TAG} Skipped — ${reason}。跳过不代表通过（拿不到线上真值就无法判漂移）。`);
    emitJson({ tool: 'check-db-drift', status: 'skipped', reason, filter: FILTER || null });
    process.exit(2);
  }

  const online = new Map(); // `${name}#${n}` -> [{body, def}]
  const onlineByName = new Map(); // name -> [{n}]
  for (const r of onlineRows) {
    const name = unquote(r.name);
    const n = Number(r.argcount);
    const key = `${name}#${n}`;
    if (!online.has(key)) online.set(key, []);
    online
      .get(key)
      .push({ body: extractOnlineBody(String(r.def || '')), def: String(r.def || '') });
    if (!onlineByName.has(name)) onlineByName.set(name, []);
    onlineByName.get(name).push(n);
  }

  const drift = [];
  const pending = [];
  const ambiguous = [];
  const pushedUnregistered = [];
  let compared = 0;
  let match = 0;

  for (const [key, stream] of [...repo.streams.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    if (FILTER && !stream.name.includes(FILTER)) continue;
    const appliedEvents = stream.events.filter((e) => appliedVersions.has(e.version));
    const finalApplied = appliedEvents.length ? appliedEvents[appliedEvents.length - 1] : null;
    const finalEvent = stream.events[stream.events.length - 1];
    // 基准之后（未登记）的链尾事件 = 还没 push 的内容，不参与判红
    const laterPending = finalApplied
      ? stream.events.filter((e) => !appliedVersions.has(e.version))
      : stream.events;

    if (stream.argcount === null) {
      ambiguous.push({ key, note: '仓库链解析不出参数个数（无签名 drop 等），不判定' });
      continue;
    }
    const onlineList = online.get(key) || [];
    if (onlineList.length > 1) {
      ambiguous.push({ key, count: onlineList.length, note: '同名同参数个数的重载撞键，不判定' });
      continue;
    }
    if (!finalApplied) {
      pending.push({
        key,
        version: finalEvent.version,
        file: finalEvent.file,
        note: onlineList.length
          ? '仓库链无已应用定义（线上版本另有来历）'
          : '仅存在于未 push 的迁移中',
      });
      continue;
    }

    if (finalApplied.kind === 'drop') {
      const recreatePending = laterPending.some((e) => e.kind === 'def');
      if (onlineList.length && !recreatePending) {
        drift.push({
          key,
          name: stream.name,
          kind: 'not-dropped',
          detail: `仓库最后一个已应用动作是 drop（${finalApplied.file}，${key}），线上仍存在同名同参函数`,
        });
      }
      continue;
    }
    if (finalApplied.kind === 'rename') {
      continue; // 改名本身不改体
    }

    // 最后一个已应用事件是 def：与线上同键函数体对账
    if (!onlineList.length) {
      drift.push({
        key,
        name: stream.name,
        kind: 'missing-online',
        detail: `仓库已应用定义（${finalApplied.file}，version ${finalApplied.version}，${key}）在线上不存在${
          onlineByName.has(stream.name)
            ? `；线上同名函数参数个数：${onlineByName.get(stream.name).join('/')}`
            : ''
        }`,
      });
      continue;
    }
    const rawOnlineBody = onlineList[0].body;
    if (rawOnlineBody === null) {
      ambiguous.push({ key, note: '线上定义取不出 dollar 体，不判定' });
      continue;
    }
    const onlineBody = normalizeBody(rawOnlineBody);
    compared++;
    if (onlineBody === finalApplied.body) {
      match++;
      continue;
    }
    const matchesPending = laterPending.find((e) => e.kind === 'def' && e.body === onlineBody);
    if (matchesPending) {
      pushedUnregistered.push({
        key,
        appliedVersion: finalApplied.version,
        matchesPendingVersion: matchesPending.version,
        matchesPendingFile: matchesPending.file,
        note: '线上内容 = 某条未登记迁移的定义（疑似已手动 push 未登记版本）',
      });
      continue;
    }
    drift.push({
      key,
      name: stream.name,
      kind: 'body-mismatch',
      repoFile: finalApplied.file,
      repoVersion: finalApplied.version,
      laterPendingVersion: laterPending.find((e) => e.kind === 'def')?.version || null,
      ...firstDiff(finalApplied.body, onlineBody),
    });
  }

  const repoNames = new Set([...repo.streams.values()].map((s) => s.name));
  const extraOnline = [...onlineByName.keys()].filter((n) =>
    FILTER ? n.includes(FILTER) && !repoNames.has(n) : !repoNames.has(n),
  );

  const summary = {
    tool: 'check-db-drift',
    status: drift.length ? 'drift' : compared === 0 ? 'no-comparisons' : 'ok',
    filter: FILTER || null,
    repo: {
      migrations: repo.files.length,
      defStatements: repo.defCount,
      dropStatements: repo.dropCount,
      keys: repo.streams.size,
      unsupported: repo.unsupported.length,
    },
    online: { functions: onlineRows.length, appliedVersions: appliedVersions.size },
    counts: {
      compared,
      match,
      drift: drift.length,
      pending: pending.length,
      ambiguous: ambiguous.length,
      pushedUnregistered: pushedUnregistered.length,
      extraOnline: extraOnline.length,
    },
    drift,
    pending: pending.slice(0, 50),
    ambiguous,
    pushedUnregistered,
  };

  log(
    `${TAG} 仓库链 ${repo.files.length} 个迁移 / ${repo.streams.size} 个 name#args 键（含 ${repo.defCount} 次定义、${repo.dropCount} 次 drop；unsupported 体 ${repo.unsupported.length}）；线上 public 函数 ${onlineRows.length} 个；已登记版本 ${appliedVersions.size} 个。`,
  );
  log(
    `${TAG} 比对 ${compared} 个（基准 = 最后一个已登记定义）：${match} 一致 / ${drift.length} 漂移；pending ${pending.length}；不判定 ${ambiguous.length}；pushed-未登记 ${pushedUnregistered.length}；线上多出 ${extraOnline.length}。`,
  );

  if (drift.length) {
    err('');
    for (const d of drift) {
      if (d.kind === 'body-mismatch') {
        err(
          `  ❌ ${d.key}  [body-mismatch]  仓库 ${d.repoFile}（已登记 ${d.repoVersion}）与线上函数体不一致 @${d.at}`,
        );
        if (d.laterPendingVersion)
          err(`      （链尾还有一条未登记重定义 ${d.laterPendingVersion}，与线上也不一致）`);
        err(`      repo  : ${JSON.stringify(d.repo)}`);
        err(`      online: ${JSON.stringify(d.online)}`);
      } else {
        err(`  ❌ ${d.key}  [${d.kind}]  ${d.detail}`);
      }
    }
    err('');
    err(`${TAG} ❌ 发现 ${drift.length} 处漂移：仓库迁移链的已应用定义 ≠ 线上定义。`);
    err('   成因通常是「已登记版本的文件被原地改写，db push 永不重放」或「线上被手动改动」——');
    err(
      '   修法是补一个新版本迁移重放目标定义，而不是改旧文件（改旧文件正是本仓 2026112602 事故的根源）。',
    );
    emitJson(summary);
    process.exit(1);
  }

  if (compared === 0) {
    err(
      `${TAG} Skipped — 无可比对项（filter 太窄，或仓库链定义全部未登记应用）。这不构成「通过」证据。`,
    );
    emitJson({ ...summary, reason: 'no comparable functions' });
    process.exit(2);
  }

  if (pushedUnregistered.length) {
    log('  ⚠️ 线上内容 = 未登记迁移的定义（建议补登记或补重放迁移）：');
    for (const p of pushedUnregistered)
      log(
        `      ${p.key}  ← ${p.matchesPendingFile}（线上 = ${p.matchesPendingVersion}，最后已登记 = ${p.appliedVersion}）`,
      );
  }
  log(`${TAG} ✅ 通过：${compared} 个已应用函数与线上定义逐一对账一致。`);
  emitJson(summary);
  process.exit(0);
};

main().catch((e) => {
  err(
    `${TAG} Skipped — 脚本内部异常：${String(e && e.message ? e.message : e).slice(0, 300)}。跳过不代表通过。`,
  );
  emitJson({
    tool: 'check-db-drift',
    status: 'skipped',
    reason: String(e?.message || e).slice(0, 300),
  });
  process.exit(2);
});
