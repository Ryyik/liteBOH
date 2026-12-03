-- 生日祝福：作者可删除自己投的祝福（2026-12-03，生日会信箱上线）
-- 背景：祝福从 /birthday 页迁到 /birthday 房间的信箱里投递（birthday_wishes 同一套表），
--       原有 RLS 只有「管理员全权 + 作者可 INSERT + 所有人可读 approved」，作者自己投完
--       想撤回没有任何路径。这里补一条最小 DELETE 授权：只能删 author_id = 自己 的行。
-- 收口说明：featured / 有点赞的行也不允许别人删 —— DELETE 的 USING 只认作者本人，
--          管理员的 ALL 策略不受影响（PG 取 OR）。
create policy "Authors delete own birthday wishes" on public.birthday_wishes for delete to
  authenticated using (author_id = (select auth.uid()));
