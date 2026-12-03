-- 共用活動排行榜（2026-12-03 Chuck 定案，討論 doc https://claude.ai/artifact/UBWygFHgvUxLHHCSYZff8a ）
-- 雪橇峰、寵物運動會先用，之後週末活動、特殊活動只要在 park_boards 加一列，再在那個活動「存成績」的函式裡多叫一行 park_board_put。
--   範圍：同伴圈 '~'（預設）、自己的真的班（班級代碼）、全樂園 '*'（只算有開同伴圈的孩子）—— 跟班級排行 park_class_board 同一套規則（park_board_members）
--   期間：week 本週（週一臺灣時間重算）、event 整個活動期間（starts～ends）、day 今天（先不用，留著）
--   分數：low=true 越小越好（例如跑幾秒），不然越大越好。每人每榜每期只留最好那次。
--   獎勵：活動結束後，有參加的拿「參加章」、在自己同伴圈（活動最後一週的那圈＋真的班同學）前 N 名拿「冠軍章」，
--         蓋在護照「樂園活動」頁（設施 events，stamps_fn＝park_board_earned_stamps，打開護照時自動補蓋）。不發時光幣。
-- 套在 park_coins.sql（park_board_members、park_today、park_week_start）、park_lounge.sql、park_passport.sql 之後；
-- 雪橇峰要接上還要再套一次 park_snow.sql（park_snow_ski_done 裡叫 park_board_put），運動會再套一次 park_sports.sql。

-- -----------------------------------------------------------------------------
-- 1. 榜設定、成績
-- -----------------------------------------------------------------------------
create table if not exists public.park_boards (
  id        text primary key check (id ~ '^[a-z][a-z0-9-]{1,40}$'),
  name      text not null,              -- 榜的名字（孩子看得到）
  art       text,                       -- 小圖示
  unit      text not null default 'pt' check (unit in ('m', 'cm', 'cs', 'pt')),   -- 公尺／公分／秒×100／分
  low       boolean not null default false,   -- true＝越小越好
  periods   text[] not null default '{week}', -- 第一個是預設期間
  starts    date,                       -- 活動期間（常駐榜不填）
  ends      date,
  min_score int not null default 1,     -- 合理範圍，超出不收
  max_score int not null default 1000000,
  grp       text,                       -- 同一組的榜在畫面上排成分頁（運動會一盃 4 張圖一組）
  grp_name  text,
  play      text,                       -- 前端要開哪個活動：ski、sports
  reward    jsonb,                      -- {"top":3, "top_stamp":"ski26-top", "join_stamp":"ski26-join"}；常駐週榜不填
  sort      int not null default 0,
  active    boolean not null default true,
  check (periods <@ array['week', 'event', 'day']::text[] and cardinality(periods) > 0),
  check (not ('event' = any(periods)) or (starts is not null and ends is not null))
);
alter table public.park_boards enable row level security;
revoke all on public.park_boards from public, anon, authenticated;

-- period：'w:2026-11-30'（那週週一）、'e'（整個活動期間）、'd:2026-12-03'（那天）
create table if not exists public.park_board_scores (
  board      text not null references public.park_boards(id) on delete cascade on update cascade,
  period     text not null,
  student_id uuid not null references public.students(id) on delete cascade,
  score      int  not null,
  extra      jsonb,                     -- 例如運動會用哪隻夥伴
  hidden     boolean not null default false,   -- 管理員藏起來的（亂送的分數）
  updated_at timestamptz not null default now(),
  primary key (board, period, student_id)
);
create index if not exists park_board_scores_rank on public.park_board_scores (board, period, score);
alter table public.park_board_scores enable row level security;
revoke all on public.park_board_scores from public, anon, authenticated;

-- 這一期的代碼
create or replace function public.park_board_period(p_kind text)
returns text language sql stable set search_path = public, pg_temp as $$
  select case p_kind when 'week' then 'w:' || public.park_lounge_week()
                     when 'day' then 'd:' || public.park_today()
                     when 'event' then 'e' end;
$$;
-- 上週（週榜才有）
create or replace function public.park_board_last_week()
returns text language sql stable set search_path = public, pg_temp as $$
  select 'w:' || (public.park_lounge_week() - 7);
$$;
-- a 有沒有比 b 好
create or replace function public.park_board_better(p_low boolean, a int, b int)
returns boolean language sql immutable as $$
  select case when b is null then a is not null when p_low then a < b else a > b end;
$$;
-- 這個榜現在收不收成績
create or replace function public.park_board_open(b public.park_boards)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select b.active and (b.starts is null or public.park_today() >= b.starts) and (b.ends is null or public.park_today() <= b.ends);
$$;

-- -----------------------------------------------------------------------------
-- 2. 寫成績（只給各活動自己的「比完了」函式在伺服器裡叫，不開給前端）
--    回傳 {ok, best:這期破紀錄沒, score:這期最好}；榜沒開或分數不合理回 {ok:false}
-- -----------------------------------------------------------------------------
create or replace function public.park_board_put(p_student uuid, p_board text, p_score int, p_extra jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.park_boards; k text; v_p text; v_old int; v_new boolean := false; v_main int;
begin
  select * into b from public.park_boards where id = p_board;
  if b.id is null or p_student is null or not public.park_board_open(b) then return jsonb_build_object('ok', false); end if;
  if p_score is null or p_score < b.min_score or p_score > b.max_score then return jsonb_build_object('ok', false); end if;
  foreach k in array b.periods loop
    v_p := public.park_board_period(k);
    select score into v_old from public.park_board_scores where board = b.id and period = v_p and student_id = p_student;
    if public.park_board_better(b.low, p_score, v_old) then
      insert into public.park_board_scores as s (board, period, student_id, score, extra) values (b.id, v_p, p_student, p_score, p_extra)
      on conflict (board, period, student_id) do update set score = excluded.score, extra = excluded.extra, updated_at = now()
       where public.park_board_better(b.low, excluded.score, s.score);
      if k = b.periods[1] then v_new := true; end if;
    end if;
    if k = b.periods[1] then
      select score into v_main from public.park_board_scores where board = b.id and period = v_p and student_id = p_student;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'best', v_new, 'score', v_main);
end;
$$;
revoke all on function public.park_board_put(uuid, text, int, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. 看榜：回傳格式跟 park_class_board 一樣（前端榜的畫面共用），多了 board 的設定
--    p_code：'~' 同伴圈、'*' 全樂園、班級代碼；p_period：week/event/day，沒給用榜的第一個
-- -----------------------------------------------------------------------------
create or replace function public.park_board_json(b public.park_boards)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id', b.id, 'name', b.name, 'art', b.art, 'unit', b.unit, 'low', b.low, 'periods', to_jsonb(b.periods),
    'starts', b.starts, 'ends', b.ends, 'grp', b.grp, 'grp_name', b.grp_name, 'play', b.play, 'open', public.park_board_open(b),
    'reward', b.reward is not null);
$$;

create or replace function public.park_board(p_board text, p_code text default '~', p_period text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b public.park_boards;
  v_code text := upper(btrim(coalesce(p_code, '~')));
  v_me uuid := public.current_student_id();
  v_site boolean := v_code = '*';
  v_ring smallint;
  v_top int := 10;
  v_name text;
  v_kind text;
  v_p text;
  v_out jsonb;
begin
  select * into b from public.park_boards where id = p_board and active;
  if b.id is null then raise exception '沒有這個排行榜'; end if;
  v_kind := case when p_period = any(b.periods) then p_period else b.periods[1] end;
  v_p := public.park_board_period(v_kind);
  if v_site then
    if not (public.is_admin() or (v_me is not null and public.park_lounge_on(v_me))) then
      raise exception '全樂園排行要加入同伴圈才看得到';
    end if;
    v_top := 50; v_name := '全樂園';
  elsif v_code in ('~', 'TRYIT') and v_me is not null then
    v_ring := public.park_lounge_assign(v_me);
    if v_ring is null then raise exception '同伴圈關掉了（爸媽或老師可以打開）'; end if;
    v_name := '我的同伴圈';
  else
    if not (public.is_teacher_of(v_code)
            or exists (select 1 from public.park_class_members where class_code = v_code and student_id = v_me)) then
      raise exception '你不在這個班';
    end if;
    v_name := (select c.name from public.classes c where c.code = v_code);
  end if;
  with w as (
    select m.student_id, st.nickname, s.score
      from public.park_board_members(v_code, v_me, v_ring) m(student_id)
      join public.students st on st.id = m.student_id
      join public.park_board_scores s on s.board = b.id and s.period = v_p and s.student_id = m.student_id and not s.hidden
  ), r as (
    select w.*, rank() over (order by case when b.low then w.score else -w.score end) as rank from w
  ), lw as (   -- 週榜：上週前 3 名（同一個範圍）
    select st.nickname, s.score, rank() over (order by case when b.low then s.score else -s.score end) as rank
      from public.park_board_members(v_code, v_me, v_ring) m(student_id)
      join public.students st on st.id = m.student_id
      join public.park_board_scores s on s.board = b.id and s.period = public.park_board_last_week() and s.student_id = m.student_id and not s.hidden
     where v_kind = 'week'
  )
  select jsonb_build_object(
    'board', public.park_board_json(b),
    'period', v_kind,
    'code', v_code,
    'name', v_name,
    'circle', v_ring,
    'site', v_site,
    'total', (select count(*) from w),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                'rank', r.rank, 'id', r.student_id, 'nickname', r.nickname, 'score', r.score, 'me', r.student_id = v_me,
                'card', not v_site or r.student_id = v_me or public.is_admin() or public.park_lounge_on(r.student_id),
                'look', t.look, 'frame', coalesce(p.frame, 'plain'),
                'medal', (select jsonb_build_object('name', s.name, 'art', s.art, 'rarity', s.rarity)
                            from public.park_stamps s
                            join public.park_student_stamps x on x.facility = s.facility and x.stamp = s.code and x.student_id = r.student_id
                           where s.facility || '/' || s.code = p.featured))
              order by r.rank, r.nickname)
              from r left join public.park_profiles p on p.student_id = r.student_id
                     left join public.park_travellers t on t.student_id = r.student_id
             where r.rank <= v_top), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', r.rank, 'score', r.score,
                    -- 前面最近的一位：「再 12 公尺就超過小美」
                    'above', (select jsonb_build_object('nickname', a.nickname, 'score', a.score) from r a
                               where public.park_board_better(b.low, a.score, r.score)
                               order by case when b.low then -a.score else a.score end, a.nickname limit 1))
             from r where r.student_id = v_me),
    'last', (select jsonb_agg(jsonb_build_object('rank', lw.rank, 'nickname', lw.nickname, 'score', lw.score) order by lw.rank, lw.nickname)
               from lw where lw.rank <= 3))
  into v_out;
  return v_out;
end;
$$;

-- 現在看得到的榜（活動結束後再留 7 天看最後結果）＋我這期的最好
create or replace function public.park_boards_live()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public.park_board_json(b) || jsonb_build_object(
           'mine', (select s.score from public.park_board_scores s
                     where s.board = b.id and s.period = public.park_board_period(b.periods[1]) and s.student_id = public.current_student_id()))
         order by b.sort, b.id), '[]'::jsonb)
    from public.park_boards b
   where b.active and (b.starts is null or public.park_today() >= b.starts) and (b.ends is null or public.park_today() <= b.ends + 7);
$$;

-- 管理員：把亂送的分數藏起來（或放回來）
create or replace function public.park_board_hide(p_board text, p_student uuid, p_hidden boolean default true)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if not public.is_admin() then raise exception '只有管理員可以'; end if;
  update public.park_board_scores set hidden = coalesce(p_hidden, true) where board = p_board and student_id = p_student;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. 活動勳章：護照「樂園活動」頁
-- -----------------------------------------------------------------------------
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('events', 'village', '樂園活動', 'open', '雪橇峰、寵物運動會等活動的排行榜勳章（不是地圖上的遊戲，老師不用開放）。', 20)
on conflict (code) do update set name = excluded.name, description = excluded.description;
update public.park_facilities set stamps_fn = 'park_board_earned_stamps' where code = 'events';

-- 活動結束後誰該拿到哪些章：
--   參加章：活動期間有成績；冠軍章：在「自己的同伴圈」前 N 名。同伴圈每週換，所以用活動期間最後一次待的那一圈＋真的班同學一起比（並列一起算）。
--   活動結束後成績不會再變，所以算出來的結果固定；不用排程，打開護照（park_stamp_sync）時補蓋。
create or replace function public.park_board_earned_stamps(p_student uuid)
returns setof text language sql stable security definer set search_path = public, pg_temp as $$
  with b as (
    select * from public.park_boards
     where active and reward is not null and 'event' = any(periods) and ends < public.park_today()
  ), mine as (
    select b.*, s.score from b join public.park_board_scores s on s.board = b.id and s.period = 'e' and s.student_id = p_student and not s.hidden
  ), ring as (
    select m.id, c.week, c.grade, c.no from mine m
      cross join lateral (select x.week, x.grade, x.no from public.park_lounge_circles x
                           where x.student_id = p_student
                             and x.week between (date_trunc('week', m.starts))::date and (date_trunc('week', m.ends))::date
                           order by x.week desc limit 1) c
  ), peers as (
    select m.id, x.student_id from ring m join public.park_lounge_circles x on x.week = m.week and x.grade = m.grade and x.no = m.no
    union
    select m.id, cb.student_id from mine m
      join public.park_class_members ca on ca.student_id = p_student and ca.class_code <> 'TRYIT'
      join public.park_class_members cb on cb.class_code = ca.class_code
  )
  select m.reward ->> 'join_stamp' from mine m where m.reward ? 'join_stamp'
  union
  select m.reward ->> 'top_stamp' from mine m
   where m.reward ? 'top_stamp'
     and 1 + (select count(*) from peers p join public.park_board_scores s on s.board = m.id and s.period = 'e' and s.student_id = p.student_id and not s.hidden
               where p.id = m.id and p.student_id <> p_student and public.park_board_better(m.low, s.score, m.score))
         <= coalesce((m.reward ->> 'top')::int, 3);
$$;
revoke all on function public.park_board_earned_stamps(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. 第一批榜：聖誕雪橇峰、寵物運動會草原盃 4 張圖
-- -----------------------------------------------------------------------------
insert into public.park_boards (id, name, art, unit, low, periods, starts, ends, min_score, max_score, grp, grp_name, play, reward, sort) values
  ('ski-xmas26', '雪橇峰滑最遠', 'img/xmas/sled.webp', 'm', false, '{event}', '2026-11-25', '2026-12-31', 1, 200000,
   'xmas26', '聖誕雪橇峰', 'ski', '{"top": 3, "top_stamp": "ski26-top", "join_stamp": "ski26-join"}', 10),
  ('sports-meadow-run',    '草原跑道', 'img/sports/cup-3.webp', 'cs', true,  '{week}', null, null, 300, 60000, 'sports-meadow', '運動會草原盃', 'sports', null, 21),
  ('sports-garden-jump',   '花園跳台', 'img/sports/cup-3.webp', 'cm', false, '{week}', null, null, 1, 300,     'sports-meadow', '運動會草原盃', 'sports', null, 22),
  ('sports-brook-run',     '小溪邊',   'img/sports/cup-3.webp', 'cs', true,  '{week}', null, null, 300, 60000, 'sports-meadow', '運動會草原盃', 'sports', null, 23),
  ('sports-windmill-jump', '風車山丘', 'img/sports/cup-3.webp', 'cm', false, '{week}', null, null, 1, 300,     'sports-meadow', '運動會草原盃', 'sports', null, 24)
on conflict (id) do update set name = excluded.name, art = excluded.art, unit = excluded.unit, low = excluded.low, periods = excluded.periods,
  starts = excluded.starts, ends = excluded.ends, min_score = excluded.min_score, max_score = excluded.max_score, grp = excluded.grp,
  grp_name = excluded.grp_name, play = excluded.play, reward = excluded.reward, sort = excluded.sort;

insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('events', 'ski26-join', '雪橇峰滑雪客', '2026 聖誕活動期間在雪橇峰滑過雪橇', 'img/stamp/event-ski26-join.webp', 1, 'clear',  'bronze'),
  ('events', 'ski26-top',  '雪橇峰飛毛腿', '2026 聖誕活動結束時，雪橇峰滑最遠在自己的同伴圈前 3 名', 'img/stamp/event-ski26-top.webp', 2, 'master', 'gold')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- 雪橇峰：活動期間的榜從現有的最遠紀錄開始（雪橇峰 11/25 才開，以前的最遠都是活動期間滑的）
insert into public.park_board_scores (board, period, student_id, score)
select 'ski-xmas26', 'e', k.student_id, least(k.best, 200000) from public.park_snow_ski k where k.best >= 1
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 6. 權限
-- -----------------------------------------------------------------------------
revoke all on function public.park_board(text, text, text), public.park_boards_live(), public.park_board_hide(text, uuid, boolean),
  public.park_board_json(public.park_boards), public.park_board_open(public.park_boards) from public, anon, authenticated;
grant execute on function public.park_board(text, text, text), public.park_boards_live(), public.park_board_hide(text, uuid, boolean) to authenticated;
