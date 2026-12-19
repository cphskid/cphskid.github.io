-- =============================================================================
-- 時光實驗室（設施 time_lab，2026-11-06 第一期）
-- =============================================================================
--
-- 一間可以左右橫移的實驗室（lab/）：書櫃裡的互動書（每本三章）、牆上的工具。
-- 工具要在時光祕境島過關才點亮（讀 animal_progress），書一開始就能讀。
--
--   lab_track(item, stars)   學生：讀完一章（item＝章的代碼，stars＝這次幾顆星）。只有這一支能寫。
--   lab_me()                 學生：我讀完哪些章、幾顆星，祕境島過了哪幾關（點亮工具用）
--   lab_coin_sources(uuid)   樂園時光幣：每章第一次讀完 10、一本三章都讀完再 20、每個實驗第一次做完 5
--   lab_earned_stamps(uuid)  護照勳章：四本書各一枚、整個書櫃讀完、全部三星、12 個實驗都做完
--
-- 第二期（2026-11-10）：牆上的工具點開是「實驗」，item＝'x-<工具>'（x-forest…），清單在 lab_exps()；
-- 工具要在時光祕境島過關才算數（need＝祕境島關卡代碼），鏡子、噴水瓶一開始就能做（need 空）。
--
-- 章的代碼由前端決定（feed、band…），只有「哪幾章算一本書」寫在 lab_books()；之後加書改這裡。
-- 套用順序：park_coins.sql → park_passport.sql → park_animal.sql → park_survey.sql → 這份（重跑沒關係）
-- 2026-11-25：加實驗室留言本（樂園共用問卷 lab-v1、勳章 survey「實驗室小顧問」）
-- 2026-11-27：布置（lab_deco 表、lab_deco_save、lab_me 回 deco、勳章 tinker「實驗室奇想家」）

create table if not exists public.lab_progress (
  student_id     uuid not null references public.students(id) on delete cascade,
  item           text not null check (item ~ '^[a-z][a-z0-9-]{1,30}$'),
  stars          smallint not null default 0 check (stars between 0 and 3),
  plays          int not null default 0,
  first_done_at  timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (student_id, item)
);
alter table public.lab_progress enable row level security;
revoke all on public.lab_progress from public, anon, authenticated;

-- 2026-11-27 布置：實驗做完的成品擺在牆上哪一格。成品有哪些由前端算（看 lab_progress），這裡只記位置。
--   slots  { 格子代碼: 成品代碼 }   stored 收進抽屜的成品（不要自動擺回去）
--   dark   關燈中                   combos 發現過的組合彩蛋（四個都找到＝勳章 tinker「實驗室奇想家」）
create table if not exists public.lab_deco (
  student_id  uuid primary key references public.students(id) on delete cascade,
  slots       jsonb not null default '{}'::jsonb,
  stored      text[] not null default '{}',
  dark        boolean not null default false,
  combos      text[] not null default '{}',
  updated_at  timestamptz not null default now()
);
alter table public.lab_deco enable row level security;
revoke all on public.lab_deco from public, anon, authenticated;

-- 書櫃上的書：書代碼 → 三章。前端 src/data/books.ts 要跟這裡一樣。
create or replace function public.lab_books()
returns table (book text, name text, items text[])
language sql immutable as $$
  values ('animal', '動物本領圖鑑', array['feed', 'survive', 'ants']),
         ('sound',  '聲音與光之書', array['band', 'quiet', 'light']),
         ('sky',    '天空觀測書',   array['shadow', 'planets', 'north']),
         ('fire',   '火與鐵之書',   array['lab', 'fire', 'spot']);
$$;

-- 實驗：item → 要先過哪一關（祕境島 animal_progress.level）。前端 src/ui/App.tsx 的 EXPS 要跟這裡一樣。
create or replace function public.lab_exps()
returns table (item text, need text)
language sql immutable as $$
  values ('x-forest', 'forest'), ('x-nest', 'nest'), ('x-harbor', 'harbor'), ('x-town', 'town'),
         ('x-sky', 'sky'), ('x-pond', 'pond'), ('x-beacon', 'beacon'), ('x-stage', 'stage'),
         ('x-stars', 'stars'), ('x-storm', 'storm'), ('x-mirror', null), ('x-spray', null),
         -- 2026-11-27 四年級先行包：一開始就能玩
         ('x-circuit', null), ('x-tank', null), ('x-moon', null), ('x-bugcase', null),
         -- 2026-11-27 五下：火山島溫泉谷過關帶回來
         ('x-spring', 'spring'), ('x-steam', 'steam'),
         -- 2026-12-19 水溶液（一開始就能玩；做完解鎖寵物島時光食譜）
         ('x-sugar', null), ('x-cabbage', null);
$$;
-- 「實驗高手」勳章只算最早的 12 個（之後加的實驗不會讓已經拿到的孩子掉勳章）
create or replace function public.lab_exp_core()
returns setof text language sql immutable as $$
  values ('x-forest'), ('x-nest'), ('x-harbor'), ('x-town'), ('x-sky'), ('x-pond'),
         ('x-beacon'), ('x-stage'), ('x-stars'), ('x-storm'), ('x-mirror'), ('x-spray');
$$;

create or replace function public.lab_track(p_item text, p_stars int default 0)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me   uuid := public.current_student_id();
  v_item text := lower(btrim(coalesce(p_item, '')));
  v_st   smallint := least(greatest(coalesce(p_stars, 0), 0), 3);
begin
  if v_me is null then return; end if;
  -- 2026-11-30 布置第三包：閃亮發現 'sx-<實驗>'，要先做完那個實驗（有 'x-<實驗>'）才收；不算時光幣、勳章
  if v_item like 'sx-%' then
    if not exists (select 1 from public.lab_progress p where p.student_id = v_me and p.item = substr(v_item, 2)) then return; end if;
  elsif not exists (select 1 from public.lab_books() b where v_item = any (b.items))
     and not exists (select 1 from public.lab_exps() e where e.item = v_item
                      and (e.need is null or exists (select 1 from public.animal_progress a
                            where a.student_id = v_me and a.level = e.need and a.first_clear_at is not null)))
  then return; end if;
  insert into public.lab_progress as p (student_id, item, stars, plays) values (v_me, v_item, v_st, 1)
  on conflict (student_id, item) do update
    set stars = greatest(p.stars, excluded.stars), plays = p.plays + 1, updated_at = now();
end;
$$;

create or replace function public.lab_me()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'done', coalesce((select jsonb_object_agg(p.item, p.stars) from public.lab_progress p
                       where p.student_id = public.current_student_id()), '{}'::jsonb),
    'animal', case when to_regclass('public.animal_progress') is null then '[]'::jsonb else
      coalesce((select jsonb_agg(a.level) from public.animal_progress a
                 where a.student_id = public.current_student_id() and a.first_clear_at is not null), '[]'::jsonb) end,
    -- 2026-11-27 布置：成品擺在哪一格（沒存過＝null，前端自己把做過的成品擺上去）
    'deco', (select jsonb_build_object('slots', d.slots, 'stored', to_jsonb(d.stored), 'dark', d.dark, 'combos', to_jsonb(d.combos))
               from public.lab_deco d where d.student_id = public.current_student_id()),
    -- 2026-11-28 布置第二包：寵物夥伴進駐（照顧中的排第一；park_pet.sql 的 park_pets、park_pet_stage）
    'pets', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'species', p.species, 'name', p.name, 'active', p.active,
                                                         'stage', public.park_pet_stage(p.xp)) order by p.active desc, p.id)
                        from public.park_pets p where p.student_id = public.current_student_id()), '[]'::jsonb));
$$;

-- ---------- 時光幣 ----------
insert into public.park_coin_rates (code, amount, note) values
  ('lab_chapter', 10, '時光實驗室：互動書每章第一次讀完'),
  ('lab_book',    20, '時光實驗室：一本書三章都讀完'),
  ('lab_exp',      5, '時光實驗室：每個實驗第一次做完')
on conflict (code) do nothing;

create or replace function public.lab_coin_sources(p_student uuid)
returns table (source text, amount int, note text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'lab:ch:' || p.item, public.park_coin_rate('lab_chapter'), '時光實驗室：讀完一章'
    from public.lab_progress p where p.student_id = p_student
     and exists (select 1 from public.lab_books() b where p.item = any (b.items))
  union all
  select 'lab:x:' || substr(p.item, 3), public.park_coin_rate('lab_exp'), '時光實驗室：做完一個實驗'
    from public.lab_progress p join public.lab_exps() e on e.item = p.item where p.student_id = p_student
  union all
  select 'lab:book:' || b.book, public.park_coin_rate('lab_book'), '時光實驗室：讀完《' || b.name || '》'
    from public.lab_books() b
   where (select count(*) from public.lab_progress p where p.student_id = p_student and p.item = any (b.items))
         = cardinality(b.items);
$$;

-- ---------- 護照勳章 ----------
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('time_lab', 'village', '時光實驗室', 'open', '可以左右橫移的實驗室：書櫃裡的互動書、時光祕境島過關點亮的工具。在樂園地圖上的小島進去（/lab/）。', 10)
on conflict (code) do update set name = excluded.name, description = excluded.description;

create or replace function public.lab_earned_stamps(p_student uuid)
returns setof text language sql stable security definer set search_path = public, pg_temp as $$
  select 'book-' || b.book from public.lab_books() b
   where (select count(*) from public.lab_progress p where p.student_id = p_student and p.item = any (b.items))
         = cardinality(b.items)
  union all
  select 'shelf' where (select count(*) from public.lab_progress p, public.lab_books() b
                         where p.student_id = p_student and p.item = any (b.items))
                     >= (select sum(cardinality(b.items)) from public.lab_books() b)
  union all
  select 'stars' where (select count(*) from public.lab_progress p, public.lab_books() b
                         where p.student_id = p_student and p.item = any (b.items) and p.stars = 3)
                     >= (select sum(cardinality(b.items)) from public.lab_books() b)
  union all
  select 'exps' where (select count(*) from public.lab_progress p
                        where p.student_id = p_student and p.item in (select public.lab_exp_core())) >= 12
  union all
  select 'tinker' where (select cardinality(d.combos) from public.lab_deco d where d.student_id = p_student) >= 4
  union all
  select * from public.park_survey_stamps(p_student, 'time_lab');   -- 實驗室留言本（park_survey.sql）
$$;
update public.park_facilities
   set stamps_fn = 'lab_earned_stamps', coins_fn = 'lab_coin_sources',
       url = coalesce(url, '/lab/'), url_dev = coalesce(url_dev, '/dev/lab/'), updated_at = now()
 where code = 'time_lab';

insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('time_lab', 'book-animal', '動物本領圖鑑', '讀完書櫃上的《動物本領圖鑑》三章', 'img/stamp/lab-animal.webp', 1, 'clear',   'bronze'),
  ('time_lab', 'book-sound',  '聲音與光之書', '讀完書櫃上的《聲音與光之書》三章', 'img/stamp/lab-sound.webp',  2, 'clear',   'bronze'),
  ('time_lab', 'book-sky',    '天空觀測書',   '讀完書櫃上的《天空觀測書》三章',   'img/stamp/lab-sky.webp',    3, 'clear',   'bronze'),
  ('time_lab', 'book-fire',   '火與鐵之書',   '讀完書櫃上的《火與鐵之書》三章',   'img/stamp/lab-fire.webp',   4, 'clear',   'bronze'),
  ('time_lab', 'shelf',       '書櫃讀透透',   '書櫃上的每一本書都讀完',           'img/stamp/lab-shelf.webp',  5, 'collect', 'gold'),
  ('time_lab', 'stars',       '實驗室之星',   '每一章都拿到三顆星',               'img/stamp/lab-stars.webp',  6, 'master',  'rainbow'),
  ('time_lab', 'exps',        '實驗高手',     '實驗室裡的 12 個實驗都做完',       'img/stamp/lab-exp.webp',    7, 'collect', 'gold'),
  ('time_lab', 'survey',      '實驗室小顧問', '在實驗室留言本寫下你的想法',       'img/stamp/lab-survey.webp', 8, 'story',   'bronze'),
  ('time_lab', 'tinker',      '實驗室奇想家', '把成品擺在一起，找到實驗室裡藏著的 4 個驚喜', 'img/stamp/lab-tinker.webp', 9, 'egg', 'silver')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- ---------- 實驗室留言本（2026-11-25，樂園共用問卷 park_survey.sql 的第一份） ----------
-- 玩過 3 個實驗，或讀完 1 本書（三章），才能寫：沒玩過就來領幣的擋掉。
create or replace function public.lab_survey_gate(p_student uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.lab_progress p join public.lab_exps() e on e.item = p.item
           where p.student_id = p_student) >= 3
      or exists (select 1 from public.lab_books() b
                  where (select count(*) from public.lab_progress p where p.student_id = p_student and p.item = any (b.items))
                        = cardinality(b.items));
$$;

insert into public.park_surveys (code, facility, title, thanks, reward, stamp, gate_fn, locked, questions) values
  ('lab-v1', 'time_lab', '實驗室留言本', '謝謝你！你的想法我都記下來了，實驗室會越變越好玩。', 30, 'survey', 'lab_survey_gate',
   '先去玩 3 個實驗，或讀完一本書，再回來跟我說好不好玩！',
   $j$[
     {"id": "fun", "type": "face", "q": "時光實驗室好玩嗎？", "goal": "點一個表情"},
     {"id": "fav", "type": "pick", "q": "你最喜歡哪一個？", "goal": "點你最喜歡的", "from": "played",
      "extra": [{"id": "all", "label": "都喜歡", "icon": "💛"}]},
     {"id": "stuck", "type": "yesno", "q": "有沒有哪裡卡住、不知道要做什麼？", "goal": "點「有」或「沒有」",
      "then": {"type": "pick", "multi": true, "from": "played", "q": "是哪一個卡住？可以點好幾個", "goal": "點完按「好了」"}},
     {"id": "more", "type": "pick", "multi": true, "max": 2, "q": "你希望實驗室多一點什麼？", "goal": "最多點 2 個，再按「好了」",
      "options": [{"id": "exp", "label": "更多實驗", "icon": "🔬"}, {"id": "book", "label": "更多書", "icon": "📚"},
                  {"id": "hard", "label": "更難的挑戰", "icon": "⭐"}, {"id": "friend", "label": "跟朋友一起玩", "icon": "👫"},
                  {"id": "reward", "label": "更多獎勵和收集", "icon": "🎁"}, {"id": "decor", "label": "可以佈置實驗室", "icon": "🎨"}]},
     {"id": "say", "type": "text", "q": "還有什麼想跟實驗室說的嗎？", "goal": "可以打字，也可以跳過", "max": 100, "optional": true}
   ]$j$::jsonb)
on conflict (code) do update set title = excluded.title, thanks = excluded.thanks, reward = excluded.reward,
  stamp = excluded.stamp, gate_fn = excluded.gate_fn, locked = excluded.locked, questions = excluded.questions;

-- ---------- 試營運開放給所有班（2026-11-25 Chuck：所有班都能玩，仍標「試營運」） ----------
-- 試營運只認試玩班（park_trial_classes），所以把每一班都放進試玩班；新開的班用觸發器自動加。
-- 之後改成「開放中」時，這份不用動（觸發器只在 time_lab 是 trial 時加）。
insert into public.park_trial_classes (facility, class_code)
select 'time_lab', c.code from public.classes c
 where (select status from public.park_facilities where code = 'time_lab') = 'trial'
on conflict do nothing;

create or replace function public.lab_trial_new_class()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select status from public.park_facilities where code = 'time_lab') = 'trial' then
    insert into public.park_trial_classes (facility, class_code) values ('time_lab', new.code) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.lab_trial_new_class() from public, anon, authenticated;
drop trigger if exists lab_trial_new_class on public.classes;
create trigger lab_trial_new_class after insert on public.classes
  for each row execute function public.lab_trial_new_class();

-- ---------- 布置存檔（2026-11-27） ----------
-- 前端 src/data/deco.ts：格子代碼 s01…、成品代碼 d-…（書擋 d-book-…）、組合彩蛋 rainbow/fork/dry/dipper。
-- 只檢查格式和數量（成品不多、不換錢），擺沒拿到的成品前端本來就做不到。
create or replace function public.lab_deco_save(p_slots jsonb, p_stored text[], p_dark boolean, p_combos text[])
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_slots jsonb := '{}'; v_k text; v_v jsonb;
begin
  if v_me is null then return; end if;
  if jsonb_typeof(coalesce(p_slots, '{}')) <> 'object' then raise exception '擺放資料不對'; end if;
  for v_k, v_v in select * from jsonb_each(coalesce(p_slots, '{}')) limit 80 loop
    if v_k ~ '^s[0-9]{2}$' and jsonb_typeof(v_v) = 'string' and (v_v #>> '{}') ~ '^d-[a-z0-9-]{1,30}$' then
      v_slots := v_slots || jsonb_build_object(v_k, v_v);
    end if;
  end loop;
  insert into public.lab_deco as d (student_id, slots, stored, dark, combos, updated_at)
  values (v_me, v_slots,
          coalesce((select array_agg(distinct x) from unnest(p_stored[1:80]) x where x ~ '^d-[a-z0-9-]{1,30}$'), '{}'),
          coalesce(p_dark, false),
          coalesce((select array_agg(distinct x) from unnest(p_combos) x where x in ('rainbow', 'fork', 'dry', 'dipper')), '{}'),
          now())
  on conflict (student_id) do update
    set slots = excluded.slots, stored = excluded.stored, dark = excluded.dark,
        combos = (select coalesce(array_agg(distinct x), '{}') from unnest(d.combos || excluded.combos) x),  -- 找到過就不會掉
        updated_at = now();
end;
$$;

-- ---------- 權限 ----------
revoke all on function public.lab_books(), public.lab_exps(), public.lab_exp_core(), public.lab_track(text, int), public.lab_me(),
  public.lab_coin_sources(uuid), public.lab_earned_stamps(uuid), public.lab_survey_gate(uuid),
  public.lab_deco_save(jsonb, text[], boolean, text[]) from public, anon, authenticated;
grant execute on function public.lab_track(text, int), public.lab_me(), public.lab_deco_save(jsonb, text[], boolean, text[]) to authenticated;
