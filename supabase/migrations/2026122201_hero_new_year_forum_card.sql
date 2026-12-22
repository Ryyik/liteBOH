-- 2026122201_hero_new_year_forum_card.sql
--
-- 2026 年度特刊英雄区与论坛顶部宣传卡（对应前端 HOME_HERO_BASELINE 与
-- src/views/Home/components/NewYearHero.vue）。线上已通过 Management API 切过，
-- 这里补齐迁移真源，让全新环境按顺序重放后得到同一状态：
--   · new-year-2026 hero → sort_order -30（最新上线排最前）
--   · CELLINIA 生日会 -20 / 圣诞交换礼物 -15（与 HOME_HERO_BASELINE 一致）
--   · 论坛 forum_card_items 的 hero 位从圣诞切到年度特刊（version 2 重新露出）

begin;

insert into public.home_heroes (
  builtin_key,
  sort_order,
  is_archived,
  template,
  variant,
  eyebrow,
  title,
  subtitle,
  label,
  aria_label,
  status,
  published_at,
  image_config,
  links
)
values
  (
    'new-year-2026',
    -30,
    false,
    'builtin',
    'light',
    '年度特刊',
    '2026 年度特刊',
    '把方块之家的这一年，装订成一册。',
    null,
    '方块之家 2026 年度特刊',
    'published',
    now(),
    '{}'::jsonb,
    '[{"to":"/new-year","text":"翻开年度特刊","type":"primary"}]'::jsonb
  )
on conflict (builtin_key) do update set
  sort_order  = excluded.sort_order,
  is_archived = excluded.is_archived,
  template    = excluded.template,
  variant     = excluded.variant,
  eyebrow     = excluded.eyebrow,
  title       = excluded.title,
  subtitle    = excluded.subtitle,
  label       = excluded.label,
  aria_label  = excluded.aria_label,
  status      = excluded.status,
  links       = excluded.links,
  updated_at  = now();

update public.home_heroes
set sort_order = -20, updated_at = now()
where builtin_key = 'birthday-cellinia'
  and sort_order is distinct from -20;

update public.home_heroes
set sort_order = -15, updated_at = now()
where builtin_key = 'christmas-xmas'
  and sort_order is distinct from -15;

-- 已有指向圣诞 hero 的宣传位 → 切到年度特刊（version 2：旧关闭态失效，重新露出）
update public.forum_card_items fci
set label      = '2026 年度特刊',
    hero_id    = ny.id,
    status     = 'active',
    priority   = 100,
    version    = 2,
    starts_at  = null,
    ends_at    = null,
    updated_at = now()
from public.home_heroes ny
where ny.builtin_key = 'new-year-2026'
  and fci.kind = 'hero'
  and fci.hero_id in (
    select id from public.home_heroes where builtin_key = 'christmas-xmas'
  );

-- 空库重放（没有圣诞 hero 行 / 没有任何 hero 宣传位）时兜底插入年度特刊卡
insert into public.forum_card_items (label, kind, hero_id, status, priority, version)
select '2026 年度特刊', 'hero', ny.id, 'active', 100, 2
from public.home_heroes ny
where ny.builtin_key = 'new-year-2026'
  and ny.status = 'published'
  and ny.is_archived = false
  and not exists (select 1 from public.forum_card_items where kind = 'hero');

notify pgrst, 'reload schema';

commit;
