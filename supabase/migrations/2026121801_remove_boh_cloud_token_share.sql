-- 2026-12-18 · 下线 Cloud+ 令牌分享（彻底删除，不再允许通过访问令牌查看他人 Cloud+）
--
-- 背景：Cloud+ 分享页（生成/复制/撤销访问令牌 + 访问他人令牌频道）已从前端与 API 层移除。
-- 服务端必须同步收口，否则旧令牌仍能通过 RPC 读到他人私密内容：
--   · 删除全部 share_* RPC / 辅助函数（含历史重载签名）
--   · 删除 boh_cloud_share_viewers / boh_cloud_share_channels 两张表（含历史令牌与访客记录）
--
-- 应用顺序：先发布移除分享入口的前端，再应用本迁移；否则旧前端打开分享页会报错。
-- 数据影响：两张表的历史分享令牌与访客记录会一并删除（功能下线，不可恢复）。
-- 保留项：boh_cloud_entries（用户自己的 Cloud+ 内容）不受影响；账号注销/清理函数里对
-- 这两张表的引用有 to_regclass 存在性判断，表删除后自动跳过。
--
-- 应用前只读核查可用：
--   select count(*) from public.boh_cloud_share_channels;
--   select count(*) from public.boh_cloud_share_viewers;

begin;

drop function if exists public.get_shared_boh_cloud_channel_by_token(text, integer);
drop function if exists public.get_my_boh_cloud_share_viewers(integer);
drop function if exists public.get_my_boh_cloud_share_viewers(integer, text);
drop function if exists public.upsert_my_boh_cloud_share_channel(boolean, text);
drop function if exists public.upsert_my_boh_cloud_share_channel(boolean, text, text);
drop function if exists public.disable_my_boh_cloud_share_channel();
drop function if exists public.disable_my_boh_cloud_share_channel(text);
drop function if exists public.set_my_boh_cloud_share_description(text);
drop function if exists public.set_my_boh_cloud_share_description(text, text);
drop function if exists public.set_my_boh_cloud_share_visibility(text);
drop function if exists public.get_my_boh_cloud_share_channel();
drop function if exists public.get_my_boh_cloud_share_channels();
drop function if exists public.build_boh_cloud_share_channel_payload(public.boh_cloud_share_channels);
drop function if exists public.generate_boh_cloud_share_token(integer);
drop function if exists public.normalize_boh_cloud_share_token(text);

drop table if exists public.boh_cloud_share_viewers;
drop table if exists public.boh_cloud_share_channels;

notify pgrst, 'reload schema';

commit;
