-- =============================================================================
-- 關卡對照（2026-12-27）：老師／家長後台「關卡對照」分頁用的過關紀錄。
-- 只讀現有的進度（開拓者 island_saves、祕境島 animal_progress、實驗室 lab_progress），不另外存資料。
-- 關卡代號要跟 js/level-map.js 一樣。哪一關對哪個年級單元寫在 js/level-map.js。
--
-- 套用順序：park_quiz.sql → park_lab.sql →（開拓者 island_pioneer.sql）→ 這份（重跑沒關係）
-- =============================================================================

-- 一個孩子過了哪些關（done）、玩過哪些（played）
create or replace function public.park_level_kid(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_done text[] := '{}';
  v_played text[] := public.quiz_played(p_student);
  v_more text[];
begin
  if to_regprocedure('public.island_earned_stamps(uuid)') is not null then
    -- 章節＝代號本身；現在篇的地方是 v-town、v-sky…，拿掉前面的 v-
    execute $q$ select coalesce(array_agg(regexp_replace(x, '^v-', '')), '{}') from public.island_earned_stamps($1) x
                 where x ~ '^(pro|end|ch[1-7]|v-(village|town|sky|isles|post))$' $q$ into v_more using p_student;
    v_done := v_done || v_more;
  end if;
  if to_regclass('public.animal_progress') is not null then
    execute $q$ select coalesce(array_agg('a-' || a.level), '{}') from public.animal_progress a
                 where a.student_id = $1 and a.clears > 0 $q$ into v_more using p_student;
    v_done := v_done || v_more;
  end if;
  if to_regclass('public.lab_progress') is not null then
    -- 實驗做完＝有 x-<工具>；書要三章都讀完
    select coalesce(array_agg(p.item), '{}') into v_more
      from public.lab_progress p join public.lab_exps() e on e.item = p.item where p.student_id = p_student;
    v_done := v_done || v_more;
    select coalesce(array_agg('b-' || x.book) filter (where x.n = x.total), '{}') into v_more
      from (select b.book, cardinality(b.items) total,
                   (select count(*) from public.lab_progress p where p.student_id = p_student and p.item = any (b.items)) n
              from public.lab_books() b) x;
    v_done := v_done || v_more;
    select coalesce(array_agg('b-' || b.book), '{}') into v_more from public.lab_books() b
     where exists (select 1 from public.lab_progress p where p.student_id = p_student and p.item = any (b.items));
    v_played := v_played || v_more;
  end if;
  return jsonb_build_object('done', to_jsonb(v_done), 'played', to_jsonb(v_played));
end;
$$;

-- 一班孩子的過關狀況（只有開班的大人和管理員能看）
create or replace function public.park_level_progress(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.park_require_staff();
  if not public.is_teacher_of(p_code) then raise exception '只能看自己的班'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', st.id, 'nickname', st.nickname) || public.park_level_kid(st.id)
                     order by st.nickname)
      from public.park_class_members m
      join public.students st on st.id = m.student_id
     where m.class_code = p_code), '[]'::jsonb);
end;
$$;

revoke all on function public.park_level_kid(uuid), public.park_level_progress(text) from public, anon, authenticated;
grant execute on function public.park_level_progress(text) to authenticated;

-- 後台「開放的遊戲」顯示的科目、年級補齊；祕境島換掉舊名字
update public.park_facilities set subject = '社會', grade_min = 5, grade_max = 6 where code in ('island_pioneer', 'time_museum');
update public.park_facilities set name = '時光祕境島', subject = '自然', grade_min = 4, grade_max = 5 where code = 'science_warrior';
update public.park_facilities set subject = '自然', grade_min = 4, grade_max = 5 where code = 'time_lab';
update public.park_facilities set subject = '社會・自然', grade_min = 4, grade_max = 5 where code = 'quiz';

notify pgrst, 'reload schema';
