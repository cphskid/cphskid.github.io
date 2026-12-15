-- 寵物運動會（2026-12-02 Chuck：派對遊戲風的盃賽，先做衝刺跨欄＋跳高、草原盃 4 張圖）
-- 孩子選一隻自己的夥伴上場，一場盃賽連比 4 張圖，照名次給分，加總拿金銀銅盃。
-- 對手是同學（park_mates：真的班＋這週同伴圈）在同一張圖的「影子紀錄」：存最好的一次跑法，前端重播，不是即時連線。
-- 套在 park_lounge.sql（park_mates）之後。

-- 每人每張圖最好的一次（影子紀錄）。score：跨欄＝秒數×100（越小越好）、跳高＝公分（越大越好）
create table if not exists public.park_sports_best (
  student_id uuid not null references public.students(id) on delete cascade,
  map        text not null,
  score      int  not null,
  species    text not null,
  stage      int  not null default 1,
  pet_name   text,
  trace      jsonb,               -- 重播用：跨欄＝每 0.2 秒的位置（公尺×10），跳高＝三跳的高度
  updated_at timestamptz not null default now(),
  primary key (student_id, map)
);
-- 每人每盃：最好的獎盃（1 銅 2 銀 3 金）、比過幾次
create table if not exists public.park_sports_cups (
  student_id uuid not null references public.students(id) on delete cascade,
  cup        text not null,
  medal      int  not null default 0,
  best_pts   int  not null default 0,
  plays      int  not null default 0,
  golds      int  not null default 0,
  updated_at timestamptz not null default now(),
  primary key (student_id, cup)
);
alter table public.park_sports_best enable row level security;
alter table public.park_sports_cups enable row level security;

-- 地圖表（前端 js/sports.js 的 CUPS 要一致）：low＝分數越小越好
create or replace function public.park_sports_map_low(p_map text)
returns boolean language sql immutable as $$
  select p_map in ('meadow-run', 'brook-run');
$$;
create or replace function public.park_sports_map_ok(p_map text)
returns boolean language sql immutable as $$
  select p_map in ('meadow-run', 'garden-jump', 'brook-run', 'windmill-jump');
$$;

-- 我的狀態：每盃獎盃、每張圖最好成績
create or replace function public.park_sports_me()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null then return null; end if;
  return jsonb_build_object(
    'cups', coalesce((select jsonb_object_agg(cup, jsonb_build_object('medal', medal, 'best', best_pts, 'plays', plays, 'golds', golds))
                        from public.park_sports_cups where student_id = v_me), '{}'::jsonb),
    'best', coalesce((select jsonb_object_agg(map, score) from public.park_sports_best where student_id = v_me), '{}'::jsonb));
end;
$$;

-- 一張圖的影子對手：同學在這張圖的最好紀錄，挑成績和我接近的，最多 p_n 個（不夠的前端用電腦夥伴補）
create or replace function public.park_sports_ghosts(p_maps text[], p_n int default 4)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null then return '{}'::jsonb; end if;
  return coalesce((
    select jsonb_object_agg(m, g) from (
      select m, coalesce((
        select jsonb_agg(jsonb_build_object('nick', s.nickname, 'species', b.species, 'stage', b.stage, 'name', b.pet_name,
                                            'score', b.score, 'trace', b.trace) order by r.k)
          from (select b2.student_id, row_number() over (order by abs(b2.score - coalesce(mine.score, b2.score)), random()) k
                  from public.park_sports_best b2
                  left join public.park_sports_best mine on mine.student_id = v_me and mine.map = m
                 where b2.map = m and b2.student_id in (select public.park_mates(v_me))) r
          join public.park_sports_best b on b.student_id = r.student_id and b.map = m
          join public.students s on s.id = b.student_id
         where r.k <= least(greatest(coalesce(p_n, 4), 0), 6)), '[]'::jsonb) g
        from unnest(p_maps) m where public.park_sports_map_ok(m)) x), '{}'::jsonb);
end;
$$;

-- 比完一盃：存每張圖（比以前好才換影子紀錄）＋這盃的獎盃
-- p_runs：[{map, score, species, stage, name, trace}]；p_pts 總分；p_medal 0～3（前端照名次算，伺服器只夾範圍）
create or replace function public.park_sports_done(p_cup text, p_runs jsonb, p_pts int, p_medal int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); r jsonb; v_map text; v_score int; v_prev public.park_sports_cups;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  if p_cup not in ('meadow') then raise exception '沒有這個盃'; end if;
  perform pg_advisory_xact_lock(hashtext('park_sports:' || v_me::text));
  for r in select * from jsonb_array_elements(coalesce(p_runs, '[]'::jsonb)) loop
    v_map := r->>'map';
    continue when not public.park_sports_map_ok(v_map);
    v_score := least(greatest(coalesce((r->>'score')::int, 0), 0), 100000);
    continue when v_score <= 0;
    if not exists (select 1 from public.park_pets where student_id = v_me and species = r->>'species') then continue; end if;
    insert into public.park_sports_best as b (student_id, map, score, species, stage, pet_name, trace)
    values (v_me, v_map, v_score, r->>'species', least(greatest(coalesce((r->>'stage')::int, 1), 1), 3), left(r->>'name', 20),
            case when pg_column_size(r->'trace') < 4000 then r->'trace' end)
    on conflict (student_id, map) do update set score = excluded.score, species = excluded.species, stage = excluded.stage,
      pet_name = excluded.pet_name, trace = excluded.trace, updated_at = now()
     where (public.park_sports_map_low(v_map) and excluded.score < b.score) or (not public.park_sports_map_low(v_map) and excluded.score > b.score);
    -- 共用活動排行榜（park_board.sql）：每張圖一個週榜；還沒裝那份就跳過
    if to_regprocedure('public.park_board_put(uuid,text,integer,jsonb)') is not null then
      perform public.park_board_put(v_me, 'sports-' || v_map, v_score,
        jsonb_build_object('species', r->>'species', 'stage', least(greatest(coalesce((r->>'stage')::int, 1), 1), 3), 'name', left(r->>'name', 20)));
    end if;
  end loop;
  select * into v_prev from public.park_sports_cups where student_id = v_me and cup = p_cup;
  insert into public.park_sports_cups as c (student_id, cup, medal, best_pts, plays, golds)
  values (v_me, p_cup, least(greatest(coalesce(p_medal, 0), 0), 3), least(greatest(coalesce(p_pts, 0), 0), 40), 1, case when p_medal >= 3 then 1 else 0 end)
  on conflict (student_id, cup) do update set medal = greatest(c.medal, excluded.medal), best_pts = greatest(c.best_pts, excluded.best_pts),
    plays = c.plays + 1, golds = c.golds + excluded.golds, updated_at = now();
  return public.park_sports_me() || jsonb_build_object('newMedal', least(greatest(coalesce(p_medal, 0), 0), 3) > coalesce(v_prev.medal, 0));
end;
$$;

-- 排行榜上按「挑戰他」：指定那位同學當影子對手（他每張圖最好那次）。同學（park_mates），或兩邊都有開同伴圈（全樂園榜看得到的人）才行
-- 回傳跟 park_sports_ghosts 一樣的形狀：{map: [{nick, species, stage, name, score, trace}]}
create or replace function public.park_sports_rival(p_student uuid, p_maps text[])
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null or p_student is null or p_student = v_me then return '{}'::jsonb; end if;
  if not (p_student in (select public.park_mates(v_me)) or (public.park_lounge_on(v_me) and public.park_lounge_on(p_student))) then
    return '{}'::jsonb;
  end if;
  return coalesce((select jsonb_object_agg(b.map, jsonb_build_array(jsonb_build_object('nick', s.nickname, 'species', b.species, 'stage', b.stage,
                                                                                         'name', b.pet_name, 'score', b.score, 'trace', b.trace)))
                     from public.park_sports_best b join public.students s on s.id = b.student_id
                    where b.student_id = p_student and b.map = any(p_maps)), '{}'::jsonb);
end;
$$;

revoke all on function public.park_sports_rival(uuid, text[]) from public;
grant execute on function public.park_sports_rival(uuid, text[]) to authenticated;
revoke all on function public.park_sports_me() from public;
revoke all on function public.park_sports_ghosts(text[], int) from public;
revoke all on function public.park_sports_done(text, jsonb, int, int) from public;
grant execute on function public.park_sports_me() to authenticated;
grant execute on function public.park_sports_ghosts(text[], int) to authenticated;
grant execute on function public.park_sports_done(text, jsonb, int, int) to authenticated;
