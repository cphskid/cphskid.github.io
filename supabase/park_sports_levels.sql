-- 寵物運動會「遊戲館」關卡進度（2026-12-04 Chuck：四個遊戲不綁在一起，孩子單選一個遊戲一關一關過下去）
-- 第一批：跑酷（game='dash'）10 關＝草原 1–5、小溪 6–10，第 5、10 關冠軍賽。每關最多 3 顆星。
-- 影子對手：同學（park_mates）在同一關最好的那一次。套在 park_sports.sql、park_lounge.sql 之後。

create table if not exists public.park_sports_levels (
  student_id uuid not null references public.students(id) on delete cascade,
  game       text not null,
  level      int  not null,
  stars      int  not null default 0,
  score      int  not null,              -- 跑酷＝秒數×100（越小越好）
  species    text not null,
  stage      int  not null default 1,
  pet_name   text,
  trace      jsonb,                      -- 重播用：每 0.2 秒的位置（公尺×10）
  plays      int  not null default 1,
  updated_at timestamptz not null default now(),
  primary key (student_id, game, level)
);
alter table public.park_sports_levels enable row level security;

create or replace function public.park_sports_lv_ok(p_game text, p_level int)
returns boolean language sql immutable as $$
  select p_game = 'dash' and p_level between 1 and 10;
$$;

-- 我的進度：{levels: {"1": {stars, best, plays}, …}}
create or replace function public.park_sports_lv_me(p_game text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null then return null; end if;
  return jsonb_build_object('levels', coalesce((select jsonb_object_agg(level::text, jsonb_build_object('stars', stars, 'best', score, 'plays', plays))
                                                  from public.park_sports_levels where student_id = v_me and game = p_game), '{}'::jsonb));
end;
$$;

-- 一關的影子對手：同學在這關的最好紀錄，挑成績和我接近的
create or replace function public.park_sports_lv_ghosts(p_game text, p_level int, p_n int default 3)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_mine int;
begin
  if v_me is null or not public.park_sports_lv_ok(p_game, p_level) then return '[]'::jsonb; end if;
  select score into v_mine from public.park_sports_levels where student_id = v_me and game = p_game and level = p_level;
  return coalesce((
    select jsonb_agg(jsonb_build_object('nick', s.nickname, 'species', b.species, 'stage', b.stage, 'name', b.pet_name,
                                        'score', b.score, 'trace', b.trace) order by abs(b.score - coalesce(v_mine, b.score)), random())
      from (select * from public.park_sports_levels b2
             where b2.game = p_game and b2.level = p_level and b2.student_id <> v_me
               and b2.student_id in (select public.park_mates(v_me))
             order by abs(b2.score - coalesce(v_mine, b2.score)), random()
             limit least(greatest(coalesce(p_n, 3), 0), 5)) b
      join public.students s on s.id = b.student_id), '[]'::jsonb);
end;
$$;

-- 跑完一關：星星取最多、成績取最好（影子紀錄跟著最好的那次）；要先過前一關才算
create or replace function public.park_sports_lv_done(p_game text, p_level int, p_stars int, p_score int,
                                                      p_species text, p_stage int, p_name text, p_trace jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_prev int; v_stars int := least(greatest(coalesce(p_stars, 0), 0), 3);
        v_score int := least(greatest(coalesce(p_score, 0), 300), 100000);
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  if not public.park_sports_lv_ok(p_game, p_level) then raise exception '沒有這一關'; end if;
  if p_level > 1 and not exists (select 1 from public.park_sports_levels where student_id = v_me and game = p_game and level = p_level - 1 and stars >= 1) then
    raise exception '要先過前一關';
  end if;
  if not exists (select 1 from public.park_pets where student_id = v_me and species = p_species) then raise exception '沒有這隻夥伴'; end if;
  perform pg_advisory_xact_lock(hashtext('park_sports_lv:' || v_me::text));
  select stars into v_prev from public.park_sports_levels where student_id = v_me and game = p_game and level = p_level;
  insert into public.park_sports_levels as l (student_id, game, level, stars, score, species, stage, pet_name, trace)
  values (v_me, p_game, p_level, v_stars, v_score, p_species, least(greatest(coalesce(p_stage, 1), 1), 3), left(p_name, 20),
          case when pg_column_size(p_trace) < 6000 then p_trace end)
  on conflict (student_id, game, level) do update set
    stars = greatest(l.stars, excluded.stars), plays = l.plays + 1, updated_at = now(),
    score = case when excluded.score < l.score then excluded.score else l.score end,
    species = case when excluded.score < l.score then excluded.species else l.species end,
    stage = case when excluded.score < l.score then excluded.stage else l.stage end,
    pet_name = case when excluded.score < l.score then excluded.pet_name else l.pet_name end,
    trace = case when excluded.score < l.score then excluded.trace else l.trace end;
  return public.park_sports_lv_me(p_game) || jsonb_build_object('newStars', greatest(v_stars - coalesce(v_prev, 0), 0));
end;
$$;

revoke all on function public.park_sports_lv_me(text) from public;
revoke all on function public.park_sports_lv_ghosts(text, int, int) from public;
revoke all on function public.park_sports_lv_done(text, int, int, int, text, int, text, jsonb) from public;
grant execute on function public.park_sports_lv_me(text) to authenticated;
grant execute on function public.park_sports_lv_ghosts(text, int, int) to authenticated;
grant execute on function public.park_sports_lv_done(text, int, int, int, text, int, text, jsonb) to authenticated;
