-- =============================================================================
-- 2027-01-01 後台「全班總覽」補上時光實驗室、時光博物館那一欄（Chuck：怎麼沒有後台遊玩摘要）
-- =============================================================================
--
--   lab_item_label(item)          老師看的名字（書的章、實驗）；前端 lab/src/ui/App.tsx、data/deco.ts 改名時這裡跟著改
--   lab_class_summary(code)       全班總覽：讀了幾章、做了幾個實驗、最近做什麼
--   museum_game_label(game, lv)   老師看的小遊戲名字；前端 museum/src/data/clips.ts GAME_NAMES
--   museum_class_summary(code)    全班總覽：過了幾個小遊戲、走過幾廳、工坊寶物、最近玩什麼、卡在哪
--
-- 回傳格式跟 animal_class_summary 一樣（park_teacher.sql park_class_overview 會自動呼叫）：
--   student_id, progress(0–100), last_played, status, attention, reason
-- 「要注意」只標來過但 7 天沒來，和博物館同一個小遊戲一直沒過；沒來過的不標（這兩個是自由逛的設施，不要整班亮紅）。
--
-- 套用順序：park_playlog.sql → park_lab.sql → park_museum.sql → 這份（重跑沒關係）

-- ---------- 時光實驗室 ----------
create or replace function public.lab_item_label(p_item text)
returns text language sql immutable as $$
  select coalesce((select v.name from (values
    ('feed', '餵食時間'), ('survive', '生存高手'), ('ants', '螞蟻王國'),
    ('band', '時光樂團'), ('quiet', '安靜小鎮'), ('light', '光的魔術'),
    ('shadow', '影子鎖'), ('planets', '行星排隊'), ('north', '找北極星'),
    ('lab', '鋼絲絨的祕密'), ('fire', '滅火救援隊'), ('spot', '漁村三十年'),
    ('x-forest', '枯葉蝶躲貓貓'), ('x-nest', '螞蟻窩分工'), ('x-harbor', '鐵釘生鏽'), ('x-town', '聲音高低'),
    ('x-sky', '日晷與影子'), ('x-pond', '水生植物'), ('x-beacon', '燃燒三要素'), ('x-stage', '光的實驗台'),
    ('x-stars', '行星與星空'), ('x-storm', '閃電數秒'), ('x-mirror', '鏡子反射'), ('x-spray', '水霧彩虹'),
    ('x-circuit', '電路工作台'), ('x-tank', '水的移動'), ('x-moon', '月亮的變化'), ('x-bugcase', '昆蟲的一生'),
    ('x-spring', '熱脹冷縮'), ('x-steam', '熱的旅行'), ('x-sugar', '糖去哪了'), ('x-cabbage', '紫色高麗菜汁')
  ) v(item, name) where v.item = p_item),
  case when p_item like 'sx-%' then '閃亮發現' else p_item end);
$$;

create or replace function public.lab_class_summary(p_code text)
returns table (student_id uuid, progress int, last_played timestamptz,
               status text, attention boolean, reason text)
language sql stable security definer set search_path = public, pg_temp as $$
  with target as (select upper(btrim(coalesce(p_code, ''))) as code),
  kids as (
    select m.student_id as id
      from public.park_class_members m join target t on t.code = m.class_code
     where public.is_teacher_of(t.code)
  ),
  tot as (
    select (select sum(cardinality(b.items)) from public.lab_books() b)::int as ch,
           (select count(*) from public.lab_exps())::int as ex
  ),
  prog as (
    select k.id,
           count(p.item) filter (where exists (select 1 from public.lab_books() b where p.item = any (b.items))) as ch,
           count(p.item) filter (where exists (select 1 from public.lab_exps() e where e.item = p.item)) as ex,
           max(p.updated_at) as at
      from kids k left join public.lab_progress p on p.student_id = k.id
     group by k.id
  ),
  play as (
    select l.student_id as id, max(l.last_seen) as at
      from public.park_play_log l join kids k on k.id = l.student_id
     where l.facility = 'time_lab'
     group by l.student_id
  ),
  latest as (
    select distinct on (p.student_id) p.student_id as id, p.item
      from public.lab_progress p join kids k on k.id = p.student_id
     where p.item not like 'sx-%'
     order by p.student_id, p.updated_at desc
  ),
  r as (
    select g.id, g.ch, g.ex, l.item, greatest(g.at, pl.at) as at
      from prog g left join play pl on pl.id = g.id left join latest l on l.id = g.id
  )
  select r.id,
         least(100, round(100.0 * (r.ch + r.ex) / nullif(t.ch + t.ex, 0)))::int,
         r.at,
         case
           when r.at is null then '還沒開始'
           when r.ch + r.ex = 0 then '來逛過，還沒讀完一章或做完一個實驗'
           else '讀了 ' || r.ch || '/' || t.ch || ' 章・做了 ' || r.ex || '/' || t.ex || ' 個實驗'
                || coalesce('・最近：' || public.lab_item_label(r.item), '')
         end,
         coalesce(r.at < now() - interval '7 days', false),
         case when r.at < now() - interval '7 days' then extract(day from now() - r.at)::int || ' 天沒玩了' end
    from r cross join tot t;
$$;

-- ---------- 時光博物館 ----------
create or replace function public.museum_game_label(p_game text, p_level int)
returns text language sql immutable as $$
  select case p_game
    when 'strata'   then '考古地層坑'
    when 'millet'   then '山坡小米曆第 ' || (p_level + 1) || ' 關'
    when 'trade'    then '大員商船'
    when 'camp'     then '營盤開墾第 ' || (p_level + 1) || ' 關'
    when 'canal'    then '引水大師第 ' || (p_level + 1) || ' 關'
    when 'tea'      then '騰雲號鋪鐵路第 ' || (p_level + 1) || ' 關'
    when 'rotation' then '三閘門輪作第 ' || (p_level + 1) || ' 關'
    when 'jianan'   then '三閘門輪作第 2 關'
    when 'isle'     then '島嶼大建設第 ' || (p_level + 1) || ' 關'
    else p_game end;
$$;

create or replace function public.museum_class_summary(p_code text)
returns table (student_id uuid, progress int, last_played timestamptz,
               status text, attention boolean, reason text)
language sql stable security definer set search_path = public, pg_temp as $$
  with target as (select upper(btrim(coalesce(p_code, ''))) as code),
  kids as (
    select m.student_id as id
      from public.park_class_members m join target t on t.code = m.class_code
     where public.is_teacher_of(t.code)
  ),
  prog as (
    select k.id,
           count(p.item) filter (where p.item ~ '^x-') as games,
           count(p.item) filter (where p.item ~ '^v-') as halls,
           max(p.updated_at) as at
      from kids k left join public.museum_progress p on p.student_id = k.id
     group by k.id
  ),
  finds as (
    select m.student_id as id, count(*) as n
      from public.museum_finds m join kids k on k.id = m.student_id
     group by m.student_id
  ),
  runs as (
    select g.student_id as id, max(g.at) as at
      from public.museum_game_runs g join kids k on k.id = g.student_id
     group by g.student_id
  ),
  play as (
    select l.student_id as id, max(l.last_seen) as at
      from public.park_play_log l join kids k on k.id = l.student_id
     where l.facility = 'time_museum'
     group by l.student_id
  ),
  -- 最近玩的那一關：過了沒、這一關總共沒過幾次
  latest as (
    select distinct on (g.student_id) g.student_id as id, g.game, g.level, g.result
      from public.museum_game_runs g join kids k on k.id = g.student_id
     order by g.student_id, g.at desc
  ),
  stuck as (
    select l.id, l.game, l.level,
           (select count(*) from public.museum_game_runs g
             where g.student_id = l.id and g.game = l.game and g.level = l.level and g.result = 'fail') as fails,
           exists (select 1 from public.museum_game_runs g
                    where g.student_id = l.id and g.game = l.game and g.level = l.level and g.result = 'win') as won
      from latest l
  ),
  r as (
    select p.id, p.games, p.halls, coalesce(f.n, 0) as finds, l.game, l.level, l.result,
           s.fails, s.won,
           greatest(p.at, ru.at, pl.at) as at
      from prog p
      left join finds f on f.id = p.id
      left join runs ru on ru.id = p.id
      left join play pl on pl.id = p.id
      left join latest l on l.id = p.id
      left join stuck s on s.id = p.id
  )
  select r.id,
         least(100, round(100.0 * r.games / 8))::int,
         r.at,
         case
           when r.at is null then '還沒開始'
           else '小遊戲過了 ' || r.games || '/8・走過 ' || r.halls || '/8 廳'
                || case when r.finds > 0 then '・寶物 ' || r.finds || ' 種' else '' end
                || coalesce('・最近：' || public.museum_game_label(r.game, r.level)
                            || case r.result when 'win' then ' 過關' when 'fail' then ' 沒過' else ' 沒玩完' end, '')
         end,
         coalesce(r.at < now() - interval '7 days' or (r.game is not null and not r.won and r.fails >= 5), false),
         case
           when r.at < now() - interval '7 days' then extract(day from now() - r.at)::int || ' 天沒玩了'
           when r.game is not null and not r.won and r.fails >= 5
             then public.museum_game_label(r.game, r.level) || '試了 ' || r.fails || ' 次還沒過'
         end
    from r;
$$;

revoke all on function public.lab_item_label(text), public.lab_class_summary(text),
  public.museum_game_label(text, int), public.museum_class_summary(text) from public, anon;
grant execute on function public.lab_class_summary(text), public.museum_class_summary(text) to authenticated;

-- 在樂園登記摘要函式（只補空的欄位）
update public.park_facilities
   set summary_fn = coalesce(summary_fn, 'lab_class_summary'), updated_at = now()
 where code = 'time_lab';
update public.park_facilities
   set summary_fn = coalesce(summary_fn, 'museum_class_summary'), updated_at = now()
 where code = 'time_museum';
