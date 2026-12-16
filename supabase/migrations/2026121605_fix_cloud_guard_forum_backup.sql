-- ============================================================================
-- 2026121605_fix_cloud_guard_forum_backup.sql
--
-- 修复 guard_boh_cloud_entry_upload 对 source='forum' 备份条目的重复计费。
--
-- 事故/成因：2026121602 的额度基线 = 非 forum 条目 image_bytes +
--   boh_cloud_count_forum_image_bytes(user)（forum_post_images 全部非 rejected 图片），
--   然后再加上新行的 v_image_bytes。前台备份路径
--   src/views/Forum/composables/useForumPublishQueue.js#backupPostImagesToCloud
--   在发帖成功（论坛图片已写入 forum_post_images）之后才插入 source='forum' 的
--   Cloud+ 备份条目 ⇒ 同一批论坛图片先被 forum 口径算一次、又被新行 v_image_bytes
--   算一次。接近额度的用户在「发帖 → 自动备份」时收到 CLOUD_IMAGE_LIMIT_EXCEEDED，
--   备份静默失败（best-effort 只记日志）。
--   同一形态的重复计数也存在于 INSERT 的「每小时图片数」频率限制里，一并修复。
--
-- 修复（仅完整替换 guard_boh_cloud_entry_upload，来源基线 2026121602）：
--   · new.source='forum' 时，existing bytes 只取非 forum 条目（不含
--     boh_cloud_count_forum_image_bytes），再与本条备份的 v_image_bytes 比较；
--     小时图片数频率同理。
--   · 其它来源（private / manual / ai / migrated 等）语义完全不变。
--   · 其余校验（块结构 / URL / public_id / 尺寸 / bytes 范围 / 单条 9 图 / 文本 10 块 /
--     块数 30 / 封面 URL / entry_type / 10 分钟 30 条）逐项保留。
--
-- 备注：2026121602 已于远端应用，故追加本迁移而不是原地改写它。
-- ============================================================================

begin;

create or replace function public.guard_boh_cloud_entry_upload()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_block jsonb;
  v_block_type text;
  v_url text;
  v_public_id text;
  v_width_text text;
  v_height_text text;
  v_width integer;
  v_height integer;
  v_block_count integer := 0;
  v_image_count integer := 0;
  v_text_count integer := 0;
  v_image_bytes bigint := 0;
  v_bytes_text text;
  v_existing_image_bytes bigint := 0;
  v_new_is_forum boolean := false;
  v_storage_limit bigint := 0;
  v_recent_entry_count integer := 0;
  v_recent_image_count integer := 0;
begin
  new.content_blocks := coalesce(new.content_blocks, '[]'::jsonb);
  new.title := left(coalesce(new.title, ''), 120);
  new.content_text := left(coalesce(new.content_text, ''), 40000);
  new.cover_image_url := left(coalesce(new.cover_image_url, ''), 2048);
  new.mood := left(coalesce(new.mood, ''), 24);

  if jsonb_typeof(new.content_blocks) <> 'array' then
    raise exception 'INVALID_CLOUD_BLOCKS';
  end if;

  v_block_count := jsonb_array_length(new.content_blocks);
  if v_block_count <= 0 then
    raise exception 'EMPTY_CLOUD_ENTRY';
  end if;
  if v_block_count > 30 then
    raise exception 'CLOUD_BLOCKS_TOO_MANY';
  end if;

  for v_block in
    select value from jsonb_array_elements(new.content_blocks)
  loop
    if jsonb_typeof(v_block) <> 'object' then
      raise exception 'INVALID_CLOUD_BLOCK';
    end if;

    v_block_type := lower(trim(coalesce(v_block ->> 'type', '')));
    if v_block_type = 'text' then
      v_text_count := v_text_count + 1;
      if char_length(coalesce(v_block ->> 'text', '')) > 12000 then
        raise exception 'CLOUD_TEXT_BLOCK_TOO_LONG';
      end if;
    elsif v_block_type = 'image' then
      v_image_count := v_image_count + 1;
      v_url := trim(coalesce(v_block ->> 'url', ''));
      v_public_id := trim(coalesce(v_block ->> 'publicId', v_block ->> 'public_id', ''));
      v_width_text := trim(coalesce(v_block ->> 'width', ''));
      v_height_text := trim(coalesce(v_block ->> 'height', ''));

      if char_length(v_url) > 2048
         or v_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
         or v_url !~* '[.](png|jpe?g|webp|gif)([?#].*)?$' then
        raise exception 'INVALID_CLOUD_IMAGE_URL';
      end if;

      if v_public_id = ''
         or char_length(v_public_id) > 255
         or v_public_id like '/%'
         or v_public_id like '%..%'
         or position(chr(92) in v_public_id) > 0 then
        raise exception 'INVALID_CLOUD_IMAGE_PUBLIC_ID';
      end if;

      if char_length(coalesce(v_block ->> 'alt', '')) > 120 then
        raise exception 'CLOUD_IMAGE_ALT_TOO_LONG';
      end if;

      if v_width_text !~ '^[0-9]+$' or v_height_text !~ '^[0-9]+$' then
        raise exception 'INVALID_CLOUD_IMAGE_DIMENSIONS';
      end if;

      v_width := v_width_text::integer;
      v_height := v_height_text::integer;

      if v_width <= 0
         or v_height <= 0
         or v_width > 8192
         or v_height > 8192
         or (v_width::bigint * v_height::bigint) > 25000000 then
        raise exception 'INVALID_CLOUD_IMAGE_DIMENSIONS';
      end if;

      v_bytes_text := trim(coalesce(v_block ->> 'bytes', ''));
      if v_bytes_text <> '' then
        if v_bytes_text !~ '^[0-9]+$' then
          raise exception 'INVALID_CLOUD_IMAGE_BYTES';
        end if;
        if length(ltrim(v_bytes_text, '0')) > 8 then
          raise exception 'INVALID_CLOUD_IMAGE_BYTES';
        end if;
        if coalesce(nullif(ltrim(v_bytes_text, '0'), '')::bigint, 0) > 10485760 then
          raise exception 'INVALID_CLOUD_IMAGE_BYTES';
        end if;
      end if;
      v_image_bytes := v_image_bytes + public.boh_cloud_image_block_bytes(v_block);
    else
      raise exception 'INVALID_CLOUD_BLOCK_TYPE';
    end if;
  end loop;

  if v_image_count > 9 then
    raise exception 'CLOUD_ENTRY_IMAGE_LIMIT_EXCEEDED';
  end if;
  if v_text_count > 10 then
    raise exception 'CLOUD_TEXT_BLOCKS_TOO_MANY';
  end if;
  if trim(new.content_text) = '' and v_image_count = 0 then
    raise exception 'EMPTY_CLOUD_ENTRY';
  end if;

  if trim(new.cover_image_url) <> ''
     and (
       new.cover_image_url !~ '^https://res[.]cloudinary[.]com/[A-Za-z0-9_-]+/image/upload/'
       or new.cover_image_url !~* '[.](png|jpe?g|webp|gif)([?#].*)?$'
     ) then
    raise exception 'INVALID_CLOUD_COVER_IMAGE_URL';
  end if;

  if v_image_count > 0 and v_text_count > 0 then
    new.entry_type := 'mixed';
  elsif v_image_count > 0 then
    new.entry_type := 'image';
  else
    new.entry_type := 'text';
  end if;

  v_new_is_forum := coalesce(new.source, 'manual') = 'forum';
  v_storage_limit := public.boh_cloud_storage_limit_for_user(new.user_id);
  if v_new_is_forum then
    -- source='forum' 备份条目只是论坛图片的展示/恢复底账：论坛图片字节
    -- 已由 forum_post_images 口径计入（发帖时即入库），这里只取非 forum 条目，
    -- 再把本条备份的字节加进来比对，避免同一批论坛图片被算两次。
    select coalesce(sum(coalesce(image_bytes, 0)), 0)
      into v_existing_image_bytes
      from public.boh_cloud_entries
     where user_id = new.user_id
       and coalesce(source, 'manual') <> 'forum'
       and (tg_op = 'INSERT' or id <> new.id);
  else
    select coalesce(sum(coalesce(image_bytes, 0)), 0)
         + coalesce(public.boh_cloud_count_forum_image_bytes(new.user_id), 0)
      into v_existing_image_bytes
      from public.boh_cloud_entries
     where user_id = new.user_id
       and coalesce(source, 'manual') <> 'forum'
       and (tg_op = 'INSERT' or id <> new.id);
  end if;

  if v_existing_image_bytes + v_image_bytes > v_storage_limit then
    raise exception 'CLOUD_IMAGE_LIMIT_EXCEEDED';
  end if;

  if tg_op = 'INSERT' then
    select count(*)
      into v_recent_entry_count
      from public.boh_cloud_entries
     where user_id = new.user_id
       and coalesce(source, 'manual') <> 'forum'
       and created_at > now() - interval '10 minutes';

    if v_recent_entry_count >= 30 then
      raise exception 'CLOUD_ENTRY_RATE_LIMITED';
    end if;

    if v_new_is_forum then
      -- 同理：论坛图片已在 forum_post_images 的小时频率口径里，备份条目不再重复加总
      select coalesce(sum(public.boh_cloud_count_entry_images(content_blocks)), 0)
        into v_recent_image_count
        from public.boh_cloud_entries
       where user_id = new.user_id
         and coalesce(source, 'manual') <> 'forum'
         and created_at > now() - interval '1 hour';
    else
      select coalesce(sum(public.boh_cloud_count_entry_images(content_blocks)), 0)
           + coalesce(public.boh_cloud_count_forum_images(new.user_id, now() - interval '1 hour'), 0)
        into v_recent_image_count
        from public.boh_cloud_entries
       where user_id = new.user_id
         and coalesce(source, 'manual') <> 'forum'
         and created_at > now() - interval '1 hour';
    end if;

    if v_recent_image_count + v_image_count > 60 then
      raise exception 'CLOUD_IMAGE_RATE_LIMITED';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_boh_cloud_entry_upload() from public, anon, authenticated;
grant execute on function public.guard_boh_cloud_entry_upload() to service_role;

comment on function public.guard_boh_cloud_entry_upload() is
  'BOH Cloud+ 上传兜底防护：校验结构化块、Cloudinary 图片来源、单条/总字节额度（论坛+私密共享池，2026-12-16 切换；论坛备份条目不重复计论坛图片字节）与短周期频率。';

notify pgrst, 'reload schema';

commit;
