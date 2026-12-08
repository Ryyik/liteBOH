# UserSpace 逐 tab 屎山扫描（汇总）

> 审计日期：2026-12-08　方法：5 个只读子代理并行审计（社群 / 空间 / 资产 / 消息 / 设置），逐文件 `Read`+`grep` 取行号，**未改任何代码**。
> 判据：每条均带 `file:line`，可复跑（`grep`/`Read` 对应文件）。含「约/≈」的是**估算**，其余为读数实测。
> 明细（含每 tab 45~72 条完整问题表）：`docs/reports/2026-12/userspace-scan/scan-*.md`。

## 0. 总览

| 子 tab | 重灾区文件（行数） | 问题数 | 明细 |
| --- | --- | --- | --- |
| 社群/内容 | ForumMain.vue（4476）、CommunityTab、ForumSectionShell | 45 | [scan-community.md](userspace-scan/scan-community.md) |
| 空间（个人主页） | ProfileHomePanel.vue（1610）、profile-base.css、UserSpaceMain posts 段 | 72 | [scan-posts.md](userspace-scan/scan-posts.md) |
| 资产 | AssetsHubPanel.vue（1046）+ AssetsHubPanel.css（2307） | 见明细 | [scan-assets.md](userspace-scan/scan-assets.md) |
| 消息 | Messages/index.vue（3569）+ style.scoped.css（3336） | 见明细 | [scan-messages.md](userspace-scan/scan-messages.md) |
| 设置 | ProfileSettingsPanel.vue（2169）、AccountSecurityPanel.vue（1393） | 49（高6/中19/低24） | [scan-settings.md](userspace-scan/scan-settings.md) |
| **宿主编排** | UserSpaceMain.vue（4316，上帝组件） | 见各 tab「宿主段」 | — |

## 1. 跨 tab 共性病灶（比单点更值得先治）

1. **超大 God 文件是普遍形态**：UserSpaceMain 4316、ForumMain 4476、Messages/index 3569、ProfileSettingsPanel 2169、AccountSecurityPanel 1393、AssetsHubPanel.css 2307。单文件职责远超「一个组件」。
2. **CSS 多层重复 / 错挂**（最隐蔽、最伤「统一感」）：
   - `settings-glass.css` 被 **14 个 SFC 各自 scoped `@import`**（≈24KB×14≈**340KB 估算重复**，settings）。
   - `shell-community.css`（2907 行）挂在 UserSpaceMain/Profile 上，而 `CommunityTab` 也经首页 `ForumSectionShell` 渲染 → **首页「成员」席零样式**（社群，真 bug）。
   - `profile-base.css` 与 ProfileHomePanel 的 scoped 类名 **28/34 双写**、keyframes 全局与组件各一份（空间）。
   - `AssetsHubPanel.css` 约 **490 行无引用**、`.ah-ledger` 两套定义互相覆盖（资产）。
3. **取数「四件套」到处复制**：UserSpaceMain 的 posts 段 **5 条并行通道各自复制「5s 节流 + TTL 缓存 + token」**（同段代码 4 次）；Messages 4 个同构 loader + 7 份 allSettled/toast 骨架（≈450 行）。
4. **双真源 / 静默吞错**（数据可能悄悄错）：
   - 积分明细前端自行重算，`reason` 白名单仅 3 项、其余流水**静默丢弃**，`ledgerLoaded` 永不失效（资产）。
   - 消息：详情面板自写滚锁绕过 `useBodyScrollLock`；「标记已读」经 `triggerUnreadRefresh` 触发 **≥2 次未读 RPC + 1 次重拉**。
   - `dataState.*.error` **8 写 0 读**（空间）；邮件偏好 1 处静默 catch（设置）。
5. **层级状态多名并存**：设置层 `section/group/panel/inlinePanel` 四名并存，子页 id 集合在 **4 处平行维护**且已漏 `cloud-plus`；`--userspace-nav-h` 有 3 个写者、默认值 60/74/78/84 混用。
6. **整链死代码**：成员「关注/粉丝」弹窗（CommunityTab 无 emits → ForumSectionShell 转发的两条事件永不触发 → UserSpaceMain 的 `openUserFollowModal`+`FollowListModal` 全死）；AccountSecurityPanel 约 1/3 非 inline 死分支；Messages 非 minimal 页头不可达。

## 2. 实测级「真 bug」（建议先修）

- **首页「成员」席零样式**（`CommunityTab` 样式挂在 UserSpaceMain/Profile 才引入的 `shell-community.css`）。
- **「发帖」统计按钮是死按钮**（空间）。
- **深链 `?view=impressions` 冷启动落空**（watch 缺 `immediate`，空间）。
- **`?view=album` 静默失效**（`FORUM_SECTION_IDS` 缺 `album`，社群）。
- **`data-boh-nav-returning` 只设不摘**（会话级泄漏，社群）。
- **通知未读**：单次「标记已读」触发多次 RPC + 重拉（消息）。

## 3. 建议处置顺序

1. **P0 真 bug**（上 §2）：改动小、收益直接，先修。
2. **P1 死代码清扫**：成员关注/粉丝死链、AccountSecurity 死分支、Messages 非 minimal 头、`AssetsHubPanel.css` ~490 行无引用、失效探针 `probe-assets-glass`。
3. **P2 单源化**（治「改一处动四处」）：`settings-glass.css` 收成 1 份、设置层级四名合一 + 子页 id 单源、取数四件套抽 `useTtlFetch`、`--userspace-nav-h` 单写者。
4. **P3 God 组件拆分**：即壳抽离 S2–S6 的正题（见 `docs/superpowers/specs/2026-12-08-userspace-shell-extraction-design.md`）。

## 4. 与壳抽离的关系

本扫描是「内容治理」清单；壳抽离（S0a/S1a 已落地）是「结构/流畅」主线。二者并行不冲突：P0/P1 可立即做（小、稳、可提交），P2/P3 与 S2–S6 合并推进。