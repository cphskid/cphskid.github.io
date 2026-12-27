-- =============================================================================
-- 時光博物館（設施 time_museum，2026-12-16 第一期）
-- =============================================================================
--
-- 一條可以左右橫移的長廊（museum/）：八個展廳＝島嶼開拓者八章。展品＝開拓者圖鑑卡（讀 island_saves，不另外存）。
-- 過了那一章（island_saves.done），那一廳的「動手展台」打開；第一～三廳還有工坊（考古、部落工藝坊、沉船打撈）。
--
--   museum_track(item)        學生：做完一件事。item：
--                               x-<廳>        動手展台三題做完（要那一章過關）
--                               c-<廳>-<0..2> 挑戰卡過關（要先做完 x-<廳>）
--                               t-12/48/96    時光長廊排好幾件
--                               w-<工坊>      今天的工坊做完（一天記一次）
--                               f-<寶物>      工坊找到寶物（museum_find_list 裡有的；同一個工坊一天最多 4 件）
--                               v-<廳>        走進那一廳＝時光手帳蓋章（2026-12-27）
--                               e-<廳>-<0..11> 點開看過那件展品（時光手帳「看過的展品」）
--   museum_clip(game, key)    學生：收到一則報紙頭條（時光手帳的剪報，2026-12-27；以前只存在平板）
--   museum_me()               學生：{done[], finds{寶物:次數}, shelf{格:寶物}, today{工坊:日期}, clips{遊戲:[頭條]}, played[玩過的小遊戲]}
--   museum_shelf_save(jsonb)  學生：「我的特展」12 格擺什麼（只能擺自己有的寶物）
--   museum_coin_sources(uuid) 樂園時光幣：展台 5、挑戰卡 3、長廊 12/48 件各 5、96 件 20、每種寶物第一次 3
--   museum_earned_stamps(uuid) 護照勳章：八枚（img/stamp/museum-*.webp；12/27 加手帳集滿八章、博物館留言本）
--
-- 套用順序：park_coins.sql → park_passport.sql → 開拓者 island_pioneer.sql → 這份（重跑沒關係）

create table if not exists public.museum_progress (
  student_id     uuid not null references public.students(id) on delete cascade,
  item           text not null check (item ~ '^[a-z][a-z0-9-]{1,30}$'),
  plays          int not null default 1,
  first_done_at  timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (student_id, item)
);
alter table public.museum_progress enable row level security;
revoke all on public.museum_progress from public, anon, authenticated;

create table if not exists public.museum_finds (
  student_id  uuid not null references public.students(id) on delete cascade,
  find        text not null,
  n           int not null default 1,
  first_at    timestamptz not null default now(),
  last_day    date not null default (now() at time zone 'Asia/Taipei')::date,
  day_n       int not null default 1,          -- last_day 那天找到幾次（防刷）
  primary key (student_id, find)
);
alter table public.museum_finds enable row level security;
revoke all on public.museum_finds from public, anon, authenticated;

create table if not exists public.museum_days (
  student_id  uuid not null references public.students(id) on delete cascade,
  work        text not null check (work in ('dig', 'craft', 'wreck')),
  day         date not null,
  primary key (student_id, work, day)
);
alter table public.museum_days enable row level security;
revoke all on public.museum_days from public, anon, authenticated;

create table if not exists public.museum_shelf (
  student_id  uuid primary key references public.students(id) on delete cascade,
  shelf       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
alter table public.museum_shelf enable row level security;
revoke all on public.museum_shelf from public, anon, authenticated;

-- 展廳 → 開拓者存檔格子；工坊 → 要先過哪一章。前端 src/data/halls.ts 要一樣。
create or replace function public.museum_halls()
returns table (hall text, work text)
language sql immutable as $$
  values ('ch1', 'dig'), ('ch2', 'craft'), ('ch3', 'wreck'), ('ch4', null), ('ch5', null), ('ch6', null), ('ch7', null), ('end', null);
$$;
-- 寶物 → 哪個工坊、稀有。前端 src/data/finds.ts 要一樣。
create or replace function public.museum_find_list()
returns table (find text, work text, rare boolean)
language sql immutable as $$
  values ('f-flake','dig',false),('f-shard1','dig',false),('f-shard2','dig',false),('f-shard3','dig',false),('f-adze','dig',false),
         ('f-sinker','dig',false),('f-knife','dig',false),('f-jade','dig',true),('f-needle','dig',false),('f-shell','dig',false),
         ('f-jaw','dig',false),('f-beads','dig',false),('f-pot','dig',false),
         ('f-basket','craft',false),('f-backbasket','craft',false),('f-cake','craft',false),('f-cloth-red','craft',false),
         ('f-cloth-blue','craft',false),('f-cloth-gold','craft',false),('f-cloth-rare','craft',true),('f-spoon','craft',false),
         ('f-cup','craft',false),('f-plate','craft',false),('f-millet','craft',false),('f-strap','craft',false),
         ('f-plate-blue','wreck',false),('f-bowl','wreck',false),('f-coins','wreck',false),('f-pipe','wreck',false),
         ('f-hides','wreck',false),('f-sugarjar','wreck',false),('f-bottle','wreck',false),('f-pewter','wreck',false),
         ('f-ball','wreck',false),('f-compass','wreck',false),('f-bell','wreck',true),('f-astrolabe','wreck',true);
$$;

create or replace function public.museum_cleared(p_student uuid, p_hall text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.island_saves s where s.student_id = p_student and s.slot = p_hall and s.done);
$$;

create or replace function public.museum_track(p_item text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := public.current_student_id();
  v_item text := lower(btrim(coalesce(p_item, '')));
  v_day  date := (now() at time zone 'Asia/Taipei')::date;
  v_work text;
  v_hall text;
  v_cnt  int;
begin
  if v_me is null then return; end if;
  if v_item ~ '^x-(ch[1-7]|end)$' then
    if not public.museum_cleared(v_me, substr(v_item, 3)) then return; end if;
  elsif v_item ~ '^c-(ch[1-7]|end)-[0-2]$' then
    v_hall := split_part(v_item, '-', 2);
    if not exists (select 1 from public.museum_progress p where p.student_id = v_me and p.item = 'x-' || v_hall) then return; end if;
  elsif v_item in ('t-12', 't-48', 't-96') then
    -- 長廊能排的件數＝開拓者拿到的圖鑑卡數
    if (select coalesce(sum(case when jsonb_typeof(s.data -> 'cards') = 'array' then jsonb_array_length(s.data -> 'cards') else 0 end), 0)
          from public.island_saves s where s.student_id = v_me and s.slot in ('ch1','ch2','ch3','ch4','ch5','ch6','ch7','end'))
       < substr(v_item, 3)::int then return; end if;
  elsif v_item ~ '^w-(dig|craft|wreck)$' then
    v_work := substr(v_item, 3);
    select h.hall into v_hall from public.museum_halls() h where h.work = v_work;
    if not public.museum_cleared(v_me, v_hall) then return; end if;
    insert into public.museum_days (student_id, work, day) values (v_me, v_work, v_day) on conflict do nothing;
    return;
  elsif v_item ~ '^v-(ch[1-7]|end)$' then
    null;   -- 走進展廳就蓋章，不用條件（暗的展廳也算走進去過）
  elsif v_item ~ '^e-(ch[1-7]|end)-([0-9]|1[01])$' then
    null;   -- 看過展品（前端只在拿到那張圖鑑卡、點開彩色展品時送）
  elsif v_item like 'f-%' then
    select f.work into v_work from public.museum_find_list() f where f.find = v_item;
    if v_work is null then return; end if;
    select h.hall into v_hall from public.museum_halls() h where h.work = v_work;
    if not public.museum_cleared(v_me, v_hall) then return; end if;
    -- 同一個工坊一天最多 4 件（主要寶物＋小東西＋稀有＋修好的陶罐）
    select coalesce(sum(m.day_n), 0) into v_cnt from public.museum_finds m join public.museum_find_list() f on f.find = m.find
     where m.student_id = v_me and f.work = v_work and m.last_day = v_day;
    if v_cnt >= 4 then return; end if;
    if v_item = 'f-pot' and (select count(*) from public.museum_finds m where m.student_id = v_me and m.find in ('f-shard1','f-shard2','f-shard3')) < 3 then return; end if;
    insert into public.museum_finds as m (student_id, find) values (v_me, v_item)
    on conflict (student_id, find) do update
      set n = m.n + 1, day_n = case when m.last_day = excluded.last_day then m.day_n + 1 else 1 end, last_day = excluded.last_day;
    return;
  else
    return;
  end if;
  insert into public.museum_progress as p (student_id, item) values (v_me, v_item)
  on conflict (student_id, item) do update set plays = p.plays + 1, updated_at = now();
end;
$$;

create or replace function public.museum_me()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'done',  coalesce((select jsonb_agg(p.item) from public.museum_progress p where p.student_id = public.current_student_id()), '[]'::jsonb),
    'finds', coalesce((select jsonb_object_agg(m.find, m.n) from public.museum_finds m where m.student_id = public.current_student_id()), '{}'::jsonb),
    'shelf', coalesce((select s.shelf from public.museum_shelf s where s.student_id = public.current_student_id()), '{}'::jsonb),
    'today', coalesce((select jsonb_object_agg(d.work, to_char(d.day, 'YYYY-MM-DD')) from public.museum_days d
                        where d.student_id = public.current_student_id() and d.day = (now() at time zone 'Asia/Taipei')::date), '{}'::jsonb));
$$;

create or replace function public.museum_shelf_save(p_shelf jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_student_id();
  v_ok jsonb;
begin
  if v_me is null or jsonb_typeof(p_shelf) <> 'object' then return; end if;
  -- 只留 s1～s12、而且是自己有的寶物
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into v_ok
    from jsonb_each_text(p_shelf) as e(k, v)
   where k ~ '^s([1-9]|1[0-2])$'
     and exists (select 1 from public.museum_finds m where m.student_id = v_me and m.find = v);
  insert into public.museum_shelf as s (student_id, shelf) values (v_me, v_ok)
  on conflict (student_id) do update set shelf = excluded.shelf, updated_at = now();
end;
$$;

-- ---------- 時光幣 ----------
insert into public.park_coin_rates (code, amount, note) values
  ('museum_table',     5, '時光博物館：動手展台第一次做完'),
  ('museum_challenge', 3, '時光博物館：挑戰卡第一次過關'),
  ('museum_line',      5, '時光博物館：時光長廊排好 12、48 件'),
  ('museum_line_all', 20, '時光博物館：時光長廊 96 件全部排好'),
  ('museum_find',      3, '時光博物館：工坊每種寶物第一次找到'),
  ('museum_stamps',   10, '時光博物館：時光手帳八個章都蓋到')
on conflict (code) do nothing;

create or replace function public.museum_coin_sources(p_student uuid)
returns table (source text, amount int, note text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'museum:' || p.item,
         case when p.item like 'x-%' then public.park_coin_rate('museum_table')
              when p.item like 'c-%' then public.park_coin_rate('museum_challenge')
              when p.item = 't-96' then public.park_coin_rate('museum_line_all')
              else public.park_coin_rate('museum_line') end,
         case when p.item like 'x-%' then '時光博物館：動手展台'
              when p.item like 'c-%' then '時光博物館：挑戰卡'
              else '時光博物館：時光長廊' end
    from public.museum_progress p where p.student_id = p_student and p.item ~ '^[xct]-'
  union all
  -- 2026-12-27 時光手帳八個章蓋滿
  select 'museum:stamps8', public.park_coin_rate('museum_stamps'), '時光博物館：時光手帳八個章都蓋到了'
   where (select count(*) from public.museum_progress p where p.student_id = p_student and p.item like 'v-%') >= 8
  union all
  select 'museum:' || m.find, public.park_coin_rate('museum_find'), '時光博物館：工坊找到新寶物'
    from public.museum_finds m where m.student_id = p_student;
$$;

-- ---------- 護照勳章 ----------
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('time_museum', 'village', '時光博物館', 'open', '八個展廳＝島嶼開拓者八章：拿到的圖鑑卡變展品，過章打開動手展台，考古、工藝坊、沉船打撈每天找寶物布置特展。在樂園地圖上的小島進去（/museum/）。', 11)
on conflict (code) do update set name = excluded.name, description = excluded.description;

-- 博物館留言本的勳章（park_survey.sql 的 park_survey_stamps；還沒裝問卷那份就沒有）
create or replace function public.museum_survey_stamps(p_student uuid)
returns setof text language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if to_regprocedure('public.park_survey_stamps(uuid,text)') is null then return; end if;
  return query execute 'select * from public.park_survey_stamps($1, $2)' using p_student, 'time_museum';
end;
$$;

create or replace function public.museum_earned_stamps(p_student uuid)
returns setof text language sql stable security definer set search_path = public, pg_temp as $$
  select 'tables' where (select count(*) from public.museum_progress p where p.student_id = p_student and p.item like 'x-%') >= 8
  union all
  select 'timeline' where exists (select 1 from public.museum_progress p where p.student_id = p_student and p.item = 't-48')
  union all
  select 'dig' where exists (select 1 from public.museum_finds m where m.student_id = p_student and m.find = 'f-pot')
  union all
  select 'craft' where (select count(distinct case when m.find like 'f-cloth-%' then 'cloth' else m.find end) from public.museum_finds m
                         where m.student_id = p_student and (m.find in ('f-basket', 'f-cake') or m.find like 'f-cloth-%')) >= 3
  union all
  select 'wreck' where exists (select 1 from public.museum_finds m where m.student_id = p_student and m.find in ('f-bell', 'f-astrolabe'))
  union all
  select 'curator' where (select count(*) from jsonb_object_keys(coalesce((select s.shelf from public.museum_shelf s where s.student_id = p_student), '{}'::jsonb))) >= 12
  union all
  select 'notebook' where (select count(*) from public.museum_progress p where p.student_id = p_student and p.item like 'v-%') >= 8
  union all
  -- 博物館留言本（park_survey.sql）；還沒裝問卷那份就跳過
  select x from public.museum_survey_stamps(p_student) x;
$$;
update public.park_facilities
   set stamps_fn = 'museum_earned_stamps', coins_fn = 'museum_coin_sources',
       url = coalesce(url, '/museum/'), url_dev = coalesce(url_dev, '/dev/museum/'), updated_at = now()
 where code = 'time_museum';

insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('time_museum', 'tables',   '動手展台達人', '八個展廳的動手展台都做完',             'img/stamp/museum-tables.webp',   1, 'collect', 'gold'),
  ('time_museum', 'timeline', '時光排列師',   '在時光長廊排好 48 件展品',             'img/stamp/museum-timeline.webp', 2, 'collect', 'silver'),
  ('time_museum', 'dig',      '小小考古學家', '集齊三片繩紋陶片，修好一個陶罐',       'img/stamp/museum-dig.webp',      3, 'clear',   'silver'),
  ('time_museum', 'craft',    '部落小學徒',   '跟長輩學會編籐籃、搗小米、織布',       'img/stamp/museum-craft.webp',    4, 'clear',   'silver'),
  ('time_museum', 'wreck',    '深海打撈員',   '從沉船撈到稀有的船鐘或航海星盤',       'img/stamp/museum-wreck.webp',    5, 'egg',     'silver'),
  ('time_museum', 'curator',  '小小策展人',   '把「我的特展」12 格全部擺滿',          'img/stamp/museum-curator.webp',  6, 'collect', 'gold'),
  ('time_museum', 'notebook', '時光手帳收藏家', '走進八個展廳，把時光手帳的章蓋滿',     'img/stamp/museum-notebook.webp', 7, 'collect', 'silver'),
  ('time_museum', 'survey',   '博物館小顧問', '在博物館留言本寫下你的想法',           'img/stamp/museum-survey.webp',   8, 'story',   'bronze')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- ---------- 權限 ----------
revoke all on function public.museum_halls(), public.museum_find_list(), public.museum_cleared(uuid, text), public.museum_track(text),
  public.museum_me(), public.museum_shelf_save(jsonb), public.museum_coin_sources(uuid), public.museum_earned_stamps(uuid), public.museum_survey_stamps(uuid)
  from public, anon, authenticated;
grant execute on function public.museum_track(text), public.museum_me(), public.museum_shelf_save(jsonb) to authenticated;

-- =============================================================================
-- 2026-12-25 動手展台改成小遊戲（先試：ch5 引水大師、ch3 大員商船）：每一關每一趟記一筆，之後統計大家玩的狀況
--   museum_game_log(game, level, result, stars, ms, tries, meta)
--     game：canal／trade；result：win（過關）、fail（時間用完沒過）、quit（沒過就離開）
--     tries：引水＝按了幾次放水、商船＝開了幾趟船；meta：這一趟發生過什麼（沖垮幾次、往上坡幾次…）
--   一個學生 10 分鐘最多 60 筆；讀統計直接查表（管理員用 SQL）
-- =============================================================================
create table if not exists public.museum_game_runs (
  id          bigserial primary key,
  student_id  uuid not null references public.students(id) on delete cascade,
  game        text not null check (game ~ '^[a-z]{2,12}$'),
  level       int  not null check (level between 0 and 20),
  result      text not null check (result in ('win', 'fail', 'quit')),
  stars       int  not null default 0 check (stars between 0 and 3),
  ms          int  not null default 0 check (ms >= 0),
  tries       int  not null default 0 check (tries >= 0),
  meta        jsonb not null default '{}'::jsonb,
  at          timestamptz not null default now()
);
create index if not exists museum_game_runs_game on public.museum_game_runs (game, level, at);
create index if not exists museum_game_runs_student on public.museum_game_runs (student_id, at);
alter table public.museum_game_runs enable row level security;
revoke all on public.museum_game_runs from public, anon, authenticated;

create or replace function public.museum_game_log(p_game text, p_level int, p_result text, p_stars int, p_ms int, p_tries int, p_meta jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null or p_game is null or p_game !~ '^[a-z]{2,12}$' or p_result not in ('win', 'fail', 'quit') then return; end if;
  if (select count(*) from public.museum_game_runs r where r.student_id = v_me and r.at > now() - interval '10 minutes') >= 60 then return; end if;
  insert into public.museum_game_runs (student_id, game, level, result, stars, ms, tries, meta)
  values (v_me, p_game, greatest(0, least(20, coalesce(p_level, 0))), p_result, greatest(0, least(3, coalesce(p_stars, 0))),
          greatest(0, least(3600000, coalesce(p_ms, 0))), greatest(0, least(999, coalesce(p_tries, 0))),
          case when jsonb_typeof(p_meta) = 'object' and length(p_meta::text) < 2000 then p_meta else '{}'::jsonb end);
end;
$$;
revoke all on function public.museum_game_log(text, int, text, int, int, int, jsonb) from public, anon;
grant execute on function public.museum_game_log(text, int, text, int, int, int, jsonb) to authenticated;

-- =============================================================================
-- 2026-12-27 時光手帳＋博物館留言本（Chuck：上正式前先補筆記本和問卷讓大家回饋）
--   手帳：v-<廳> 走進展廳蓋章、e-<廳>-<k> 看過展品（都走 museum_track）、剪報 museum_clips
--   留言本：樂園共用問卷 park_survey.sql 的 museum-v1（後台 管理 → 問卷 看結果）；要先套 park_survey.sql
-- =============================================================================
-- 2026-12-27 時光手帳的剪報：每個小遊戲收到過哪些頭條（以前只存在平板的 localStorage）
create table if not exists public.museum_clips (
  student_id  uuid not null references public.students(id) on delete cascade,
  game        text not null check (game ~ '^[a-z]{2,12}$'),
  key         text not null check (key ~ '^[a-z0-9@_-]{1,40}$'),
  at          timestamptz not null default now(),
  primary key (student_id, game, key)
);
alter table public.museum_clips enable row level security;
revoke all on public.museum_clips from public, anon, authenticated;

create or replace function public.museum_clip(p_game text, p_key text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null or p_game !~ '^[a-z]{2,12}$' or p_key !~ '^[a-z0-9@_-]{1,40}$' then return; end if;
  if (select count(*) from public.museum_clips c where c.student_id = v_me) >= 400 then return; end if;
  insert into public.museum_clips (student_id, game, key) values (v_me, p_game, p_key) on conflict do nothing;
end;
$$;

-- museum_me 多回 clips（剪報）、played（玩過的小遊戲，留言本「哪裡看不懂」的選項）
create or replace function public.museum_me()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'clips', coalesce((select jsonb_object_agg(g.game, g.keys) from (select c.game, jsonb_agg(c.key order by c.at) keys from public.museum_clips c
                        where c.student_id = public.current_student_id() group by c.game) g), '{}'::jsonb),
    'played', coalesce((select jsonb_agg(distinct r.game) from public.museum_game_runs r where r.student_id = public.current_student_id()), '[]'::jsonb),
    'done',  coalesce((select jsonb_agg(p.item) from public.museum_progress p where p.student_id = public.current_student_id()), '[]'::jsonb),
    'finds', coalesce((select jsonb_object_agg(m.find, m.n) from public.museum_finds m where m.student_id = public.current_student_id()), '{}'::jsonb),
    'shelf', coalesce((select s.shelf from public.museum_shelf s where s.student_id = public.current_student_id()), '{}'::jsonb),
    'today', coalesce((select jsonb_object_agg(d.work, to_char(d.day, 'YYYY-MM-DD')) from public.museum_days d
                        where d.student_id = public.current_student_id() and d.day = (now() at time zone 'Asia/Taipei')::date), '{}'::jsonb));
$$;
revoke all on function public.museum_clip(text, text), public.museum_me() from public, anon;
grant execute on function public.museum_clip(text, text), public.museum_me() to authenticated;

-- 博物館留言本：走過 3 廳、玩過 1 個小遊戲才能寫（沒逛就來領幣的擋掉）
create or replace function public.museum_survey_gate(p_student uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.museum_progress p where p.student_id = p_student and p.item like 'v-%') >= 3
     and exists (select 1 from public.museum_game_runs r where r.student_id = p_student);
$$;
revoke all on function public.museum_survey_gate(uuid) from public, anon, authenticated;

do $do$
begin
  if to_regclass('public.park_surveys') is null then raise notice '還沒套 park_survey.sql，博物館留言本先略過'; return; end if;
  insert into public.park_surveys (code, facility, kind, title, thanks, reward, stamp, gate_fn, locked, questions) values
    ('museum-v1', 'time_museum', 'test', '博物館留言本', '謝謝你！你說的話我都記下來了，博物館會越變越好玩。', 30, 'survey', 'museum_survey_gate',
     '先去逛 3 個展廳、玩一個展台小遊戲，再回來跟我說好不好玩！',
     $j$[
       {"id": "fun", "type": "face", "q": "時光博物館好玩嗎？", "goal": "點一個表情"},
       {"id": "fav", "type": "pick", "q": "哪一廳最好玩？", "goal": "點你最喜歡的", "from": "halls",
        "extra": [{"id": "all", "label": "都喜歡", "icon": "💛"}]},
       {"id": "stuck", "type": "yesno", "q": "有沒有哪裡看不懂、不知道要做什麼？", "goal": "點「有」或「沒有」",
        "then": {"type": "pick", "multi": true, "from": "played", "q": "是哪裡？可以點好幾個", "goal": "點完按「好了」",
                 "extra": [{"id": "work", "label": "考古、工藝坊、沉船工坊", "icon": "⛏️"}, {"id": "line", "label": "時光長廊", "icon": "🖼️"},
                           {"id": "book", "label": "時光手帳", "icon": "📒"}, {"id": "way", "label": "不知道要去哪裡", "icon": "🧭"}]}},
       {"id": "words", "type": "pick", "q": "畫面上的字……", "goal": "點一個",
        "options": [{"id": "much", "label": "太多了看不完", "icon": "😵"}, {"id": "ok", "label": "剛剛好", "icon": "👍"},
                    {"id": "more", "label": "可以再多一點", "icon": "📖"}]},
       {"id": "more", "type": "pick", "multi": true, "max": 2, "q": "你還想在博物館看到什麼？", "goal": "最多點 2 個，再按「好了」",
        "options": [{"id": "paper", "label": "更多好笑報紙", "icon": "📰"}, {"id": "game", "label": "更多小遊戲", "icon": "🎮"},
                    {"id": "hall", "label": "新的展廳", "icon": "🏛️"}, {"id": "hard", "label": "更難的關卡", "icon": "⭐"},
                    {"id": "shelf", "label": "布置我的特展", "icon": "🖼️"}, {"id": "own", "label": "我有別的想法", "icon": "✏️", "write": 30}]},
       {"id": "say", "type": "text", "q": "還有什麼想跟博物館說的嗎？", "goal": "可以打字，也可以跳過", "max": 100, "optional": true}
     ]$j$::jsonb)
  on conflict (code) do update set facility = excluded.facility, kind = excluded.kind, title = excluded.title, thanks = excluded.thanks,
    reward = excluded.reward, stamp = excluded.stamp, gate_fn = excluded.gate_fn, locked = excluded.locked, questions = excluded.questions;
end
$do$;
