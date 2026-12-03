# 047 — 四档重定权益 · 图片配额 · 摄影集退场

> **定稿（2026-12-03 用户逐条确认）**
> 1. 摄影集权益从订阅卡**全部移除**；老链路（新建册 / 六版式编辑器 / 配额 / 导出）下线，
>    历史数据零成本（`photo_albums` 1 行空册、图片/页面/导出各 0、`is_album` 帖子 0）。
> 2. 保留四档，加**生日礼**：Standard 无 / Pro 吉祥物 / Max BOH 礼品券 / Ultra 星巴克咖啡券。
>    全部人工履约，但必须有发放台账。
> 3. 昵称：Pro **淡蓝（静态）** / Max 金 / Ultra 彩虹；银名退场。
> 4. AI 额度 **1× / 3× / 6×**（1M / 3M / 6M）；卡片印倍数，不印百分比、不印 token。
> 5. 发帖图片：单帖 **6 / 8 / 12 / 18**，每日 **6 / 16 / 32 / 64**（普通帖与图文帖共用）。
>    私密 Cloud+ 上传**不计**入；计数点在**发布成功**，删帖不返还。
> 6. 模型准入不做，四档一致。
> 7. 卡位（position）整体删除。

## 0. 判断依据（实测，2026-12-03）

| 结论 | 判据 | 值 |
| --- | --- | --- |
| AI 额度从未被撞到 | `ai_quota_log` 用户日聚合 | P50 1,342 / P90 29,470 / P99 81,214 / 历史最高 125,315 |
| 加额度成本≈0 | 同上（最高一天仅占 Pro 的 12.5%） | 6M = 历史最高日的 48 倍 |
| 图片限额才是真痛点 | `forum_post_images` 分布 | 71 条带图帖，28% ≥4 张、**7% 顶到 6 张**、均值 2.48 |
| 付费基数≈1 | `user_subscriptions` | active 3 条：1 条付费 Max、2 条八周年赠品（其中 1 条已过期未扫） |
| 摄影集从未被使用 | `posts.is_album` | 0 条 |
| Max 的价格凹点 | 2.67× 价格 vs 2.5× 额度 | 62.5k token/积分 < Pro 66.7k |

## 1. 四档最终表

| | Standard | Pro | Max | Ultra |
| --- | --- | --- | --- | --- |
| 月 / 年（积分） | 0 | 15 / 150 | 40 / 400 | 70 / 700 |
| AI 额度 | 每日体验额度 | 1× | 3× | 6× |
| 单帖图 / 日图 | 6 / 6 | 8 / 16 | 12 / 32 | 18 / 64 |
| 联网搜索 | 10/天 | 60 | 120 | 240 |
| Cloud+ | 150 | 450 | 900 | 1200 |
| 昵称 | — | 淡蓝 | 金 | 彩虹 |
| 生日礼 | — | 吉祥物 | BOH 礼品券 | 星巴克券 |
| 抽奖保底 | 不计 | 18 场 | 12 场 | 8 场 |

## 2. 已落地

- **单源**：`src/utils/subscription-benefits.js` 新增 `PLAN_AI_QUOTA_MULTIPLES`、
  `PLAN_IMAGE_POST_LIMITS`、`PLAN_IMAGE_DAILY_LIMITS`、`PLATFORM_IMAGE_CEILING`、
  `PLAN_BIRTHDAY_GIFTS`、`PLAN_WEB_SEARCH_LIMITS`、`imagePostLimitFor()` / `imageDailyLimitFor()`；
  删除 `PLAN_PHOTO_ALBUM_*` 三表；Max/Ultra 额度改 3M/6M；Pro 昵称改 `nickname-blue-soft`。
- **订阅卡**：删卡位、删摄影集行、生日礼置首行、AI 行改倍数、图片/搜索各一行。
- **昵称 CSS**：`.nickname-silver` → `.nickname-blue-soft`（浅 `#3f74b8` / 深 `#9dc4f0`，静态）。
- **AI 页**：`ai-quota-display.js` 的尺子门槛从 `> 0` 提到 `>= 100` ——
  free 满额不再显示「今日剩余 5.0%」，改回自己额度 = 100%。
- **图片配额（前端）**：`forum-config` 两个常量改由单源派生；`forum-album.ALBUM_MAX_ENTRIES`
  改为平台天花板 18；`validateAlbumDraft` 支持 `maxEntries`；
  `post-api.createPost` 接受 `options.maxImages`；ForumMain / PostDetail 按档取上限；
  并发突发上限 18 → 24（Ultra 的 18 张整批没有余量）。
- **图片配额（服务端）**：迁移 `2026120301`
  - `posts_album_entries_shape` 上限 10 → 18；
  - `image_post_limit()` / `image_daily_limit()`；
  - **deferrable 约束触发器** `trg_forum_image_quota`：提交时按最终状态校验单帖与当日张数
    （普通 BEFORE ROW 触发器看不到同语句内先前插入的行，多图一次 INSERT 会漏判）；
  - `ai_quota_config`：max 3M、ultra 6M；
  - `user_birthday_gifts` 台账表（`unique(user_id, gift_year)` 防重复领）；
  - `photo_albums` 空册已删（表保留，待代码清理后另起迁移 drop）。
- **摄影集下线**：`/albums/:id`、`/studio/albums/:id`、`/user-space/albums` 三条路由移除并
  在 `compat.ts` 登记重定向；社区页改「一条图文帖一张卡」、标题兜底「无标题」、
  「发一条图文」跳 `/?compose=album`（ForumMain 消费后清 query）；
  导航与设置标签「摄影集」→「图文」。
- **门禁**：订阅权益单测 20 条、AI 额度单测 21 条、档位序 12 条、昵称持久化 7 条全绿；
  订阅探针 A2 改为新七行文案。

## 3. 未完成 / 后续

1. **生日礼发放**：台账表已建，但还没有「到生日自动生成 pending 记录」的作业，
   目前靠人工插入。规则待定：订阅期内过生日才发、生日一年只能改一次。

## 3.1 2026-12-03 追加落地（第二轮）

### 阻塞级发现：图片行还有一条 6 张的硬约束

第一轮只把 `posts.album_entries` 的上限提到 18，但 **`forum_post_images` 上还有**

```
forum_post_images_order_chk: sort_order >= 0 and sort_order < 6
```

于是**第 7 张图的 INSERT 直接失败**，Pro(8)/Max(12)/Ultra(18) 的单帖上限在任何真实写入里
都不成立。这条约束只在 `2026050701` 迁移里出现过（`< 3`），后来被改成 `< 6` 却没进任何迁移文件，
所以第一轮读代码时看不见 —— **只有真实写入能发现**（见下方触发器实测）。

迁移 `2026120302` 已把它提到 `< 18`（= 平台天花板，按档上限仍由触发器校验）。

### 触发器实跑结果（事务内 `set constraints ... immediate`，结束 rollback）

| 用例 | 期望 | 实测 |
|---|---|---|
| Max 单帖 12 张 | 通过 | ✅ 通过 |
| Max 单帖 13 张 | 拦 | ✅ `FORUM_IMAGE:POST_LIMIT:本帖最多 12 张图片（当前 13 张）` |
| Max 单日 36 张（3×12） | 拦 | ✅ `FORUM_IMAGE:DAILY_LIMIT:今日最多上传 32 张图片（当前 36 张）` |
| 测试数据残留 | 0 | ✅ posts 0 / images 0 |

### 每日配额前端提示

- 新增 RPC `image_quota_status()`（`2026120302`）：返回 `tier / postLimit / dailyLimit /
  usedToday / remainingToday / resetsAt`，与触发器**同口径**（只数已进帖子的图、北京时间日切、
  删帖不返还）；`security definer` 但只返回 `auth.uid()` 自己的数据，`anon` 已 revoke。
- 前端 `utils/api/forum/image-quota-api.js`：查不到（离线/RPC 失败）返回 `null`，
  调用方**必须**退回「只按单帖上限拦」，绝不把「查不到」当无限。
- 发帖器：底部一行「今日还可发 N 张 · 单帖最多 M 张」，用完显示「今日图片额度已用完 ·
  明天 0 点恢复，文字帖不受影响」；发布前若超出剩余额度提前拦（服务端仍是最终守门）。
  首版用 `--muted` 12px，用户反馈「看不清」⇒ 改 `--ink` 12.5px/600 + 浅色胶囊底。

### 老链路文件已删

`views/PhotoAlbums`、`views/PhotoAlbumEditor`、`views/PhotoAlbumReader`、
`components/PhotoAlbums`、`utils/photo-albums` 共 16 个源文件；连带删除 3 个专属单测
（`photo-album-auto-layout` / `photo-album-note-sheet` / `photo-album-upload-pipeline`），
并清掉 `check-theme-coverage`、`dark-token-budget`、`loader-ratchet-baseline` 里的对应条目。

⚠️ **收尾动作（必须与删除同一批提交）**：`check:doc-truth` 的计数取的是 **HEAD 树**，
所以在提交前 AGENTS.md 必须仍是 768/468；**提交后立刻**跑
`npm run check:doc-truth:update`（目标值 `src/` **752**、测试文件 **465**）并提交，否则 pre-push 会红。

## 4. 反证清单

- 把 `PLAN_IMAGE_POST_LIMITS.ultra` 改回 12 ⇒ 单测「6/8/12/18」转红。
- 把 `ai-quota-display` 的门槛改回 `> 0` ⇒ 「free 满额 100%」转红。
- 把 `TIER_NICKNAME_COLORS.pro` 改回 `nickname-silver` ⇒ 昵称单测转红。
- 把 `forum_post_images_order_chk` 改回 `< 6` ⇒ 第 7 张图 INSERT 失败（可用事务内实测复现）。
- 撤销触发器 ⇒ Ultra 发 19 张不再报错（需在事务里手工验，见计划验证方式）。
- 让 `image_quota_status()` 返回全 0 或直接抛错 ⇒ 发帖器必须退回「只按单帖上限拦」，
  不能变成「谁都能发」。

## 3.2 2026-12-03 第三轮：生日礼从「空账本」变成「会自己记账」

上一轮只建了 `user_birthday_gifts`，没有生成者、没有防改生日。这轮补齐两件事。

### A. 生日一年只能改一次（DB 强制）

- `profiles.birthday_updated_at` 新列；**时间戳只由触发器写**（未给 authenticated 的 UPDATE 权限）。
- 触发器 `enforce_birthday_change_limit`（BEFORE UPDATE）：
  - 生日没变 ⇒ 把时间戳**还原成旧值**（否则改个昵称就能重置锁）；
  - 生日变了且「原来已填过」「是本人」「一年内」⇒ `P0001 BIRTHDAY:CHANGE_LIMIT:...下次可改：YYYY-MM-DD`；
  - 首次填写（原来为空）**不算修改**，不锁一年、也不落时间戳（注册留空后补填是正常路径，填错还能改一次）；
  - `auth.uid() <> old.id`（管理员 / service_role）放行 —— 纠错通道。
- 前端：`utils/birthday-lock.js`（+1 年按日历算、2/29 夹回 2/28，与 PG `interval '1 year'` 同口径），
  `EditProfilePanel` 禁用两个下拉并显示「下次可改：YYYY-MM-DD」；
  `auth store` 把 `BIRTHDAY:CHANGE_LIMIT:` 后面的原话透给用户。

### B. 生日当天扫描生成 pending（pg_cron）

- `generate_birthday_gifts(p_day date default null)`：
  - 默认按**北京时间今天**；可用显式日期补跑；
  - 只给 `get_user_subscription_tier()` 返回 `pro/max/ultra` 的人生成（该函数已含
    `status in ('active','trial')` 且 `expires_at > now()`，plus 会折成 pro）；
  - 礼品：Pro 吉祥物 / Max BOH 礼品券 / Ultra 星巴克咖啡券；
  - `on conflict (user_id, gift_year) do nothing` ⇒ **幂等**，一天跑多次也只一行；
  - 2/29 生在平年顺延到 2/28（否则这批人四年才收一次）。
- `pg_cron` 任务 `birthday-gift-daily`：`0 1 * * *`（= 北京时间 09:00）。
  手工补跑：`select public.generate_birthday_gifts('2026-12-03');`

### 实操：查今天该发谁的礼

```sql
select g.gift_year, g.tier, g.gift_name, p.username, g.created_at
  from public.user_birthday_gifts g
  join public.profiles p on p.id = g.user_id
 where g.status = 'pending'
 order by g.created_at;
-- 发完：update public.user_birthday_gifts set status='fulfilled', fulfilled_at=now() where id = ...;
```

### 实跑记录（均已回滚 / 已清理，台账最终 0 行）

| 用例 | 结果 |
|---|---|
| 本人首次填写生日 | ✅ 放行并打时间戳 |
| 本人一年内二次修改 | ✅ `BIRTHDAY:CHANGE_LIMIT:...下次可改：2027-12-03` |
| 另一 uid（管理员口径）改同一行 | ✅ 放行（纠错通道有效） |
| 改昵称等无关字段 | ✅ 不报错、时间戳不被重置 |
| `generate_birthday_gifts('2026-02-19')` | ✅ 生成 1 行 `星巴克咖啡券 / ultra / pending` |
| 同一天再跑一次 | ✅ 生成 0 行（幂等） |

### 踩到的坑（值得记住）

`profiles` 是**列级授权**表（`has_table_privilege('authenticated','profiles','select') = false`，
各列单独 grant）。新增列**不会**继承任何权限 —— 把 `birthday_updated_at` 加进
`PROFILE_SELECT_COLUMNS` 后必须同批 `grant select (birthday_updated_at) on public.profiles
to authenticated;`，否则整个资料查询 403，登录后资料页全空。

### 仍未做

- 礼是**人工履约**：生成 pending 之后就等人去发，没有站内通知、没有发放界面；
- 用户端看不到「你有一份生日礼待领」；
- 生日锁的提示依赖 `userInfo.birthdayUpdatedAt`，若资料缓存（TTL 3 分钟）未刷新，
  锁状态会晚几分钟出现 —— DB 侧始终是准确的。
