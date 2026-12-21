-- =============================================================================
-- 時空冒險樂園：主島桌寵（一期）
--
-- 小朋友在樂園村莊養一隻桌寵：會餓、會鬧脾氣，但不會死。
--   餓的規則（規劃書「心情與飢餓」）：一天沒餵會餓、再一天生氣、7 天沒來就睡著。
--   生氣時餵飽了還要摸摸哄一下才會好；睡著的點一下叫醒，醒來是「餓了」。
-- 道具：每天主島免費領基本飼料；各島的招牌點心只從任務拿（在那個遊戲蓋到護照章就送一個）。
-- 成長：吃東西、被摸會長經驗，分幼年、成長、完全體三階段。
-- 老師：班級可以開「上課時間桌寵休息」（週一到週五 8:00–16:00，臺灣時間）。
-- 寵物島：第一隻免費領；護照章蓋到 3 個、6 個，各可以再領一隻起始夥伴。一次只有一隻在小窩（active），
--   其他的住在寵物島，自給自足不會餓、也不會長大。換回小窩的時候是吃飽的；
--   小窩那隻餓了、生氣、睡著時不肯走，要先照顧好才能換。
--
-- 一樣只「加表、加函式」，守護異世界的東西一個都不動。
--
-- 怎麼套：Supabase 後台 → SQL Editor → 整份貼上 → Run。可以重複執行。
-- 順序：守護異世界 schema.sql → park_accounts.sql → park_teacher.sql → park_passport.sql → 這份。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. 表
-- -----------------------------------------------------------------------------

-- 桌寵的種類。starter＝一開始可以選的。圖在 img/pet/<code>.webp（正式美術 T 系列做好前先用佔位圖）。
create table if not exists public.park_pet_species (
  code    text primary key check (code ~ '^[a-z][a-z0-9-]{1,30}$'),
  name    text not null,
  series  text not null default 'animal',   -- animal / ancient / alien / robot（之後的系列）
  starter boolean not null default false,
  sort    int not null default 0
);

-- 道具。food＝基本食物，special＝各島招牌點心（facility＝從哪座島拿到）。
create table if not exists public.park_pet_items (
  code     text primary key check (code ~ '^[a-z][a-z0-9-]{1,30}$'),
  kind     text not null check (kind in ('food', 'special')),
  name     text not null,
  icon     text not null default '',        -- 正式圖示（T-10）做好前的佔位字
  xp       int  not null default 1 check (xp >= 0),
  facility text references public.park_facilities(code) on update cascade on delete set null,
  sort     int  not null default 0
);

-- 學生的桌寵。一次帶一隻（active），其他的住在窩裡。
create table if not exists public.park_pets (
  id         bigint generated always as identity primary key,
  student_id uuid not null references public.students(id) on delete cascade,
  species    text not null references public.park_pet_species(code) on update cascade,
  name       text not null,
  xp         int  not null default 0 check (xp >= 0),
  active     boolean not null default true,
  fed_at     timestamptz not null default now(),   -- 上次吃飽的時間：餓不餓由它即時算
  patted_at  timestamptz,                          -- 上次被摸的時間：開不開心
  pat_xp_on  date,                                 -- 摸摸一天只長一次經驗
  sulky      boolean not null default false,       -- 生氣時被餵飽了，還在鬧脾氣（摸摸才好）
  created_at timestamptz not null default now(),
  unique (student_id, species)
);
create unique index if not exists park_pets_one_active on public.park_pets (student_id) where active;
-- 心情點數（0～20，每小時少 1）：摸摸、玩、完成願望慢慢加上去；play_*：一天最多算幾次願望
alter table public.park_pets add column if not exists joy      int not null default 8;
alter table public.park_pets add column if not exists joy_at   timestamptz not null default now();
alter table public.park_pets add column if not exists played_at timestamptz;
alter table public.park_pets add column if not exists play_day date;
alter table public.park_pets add column if not exists play_n   int not null default 0;
alter table public.park_pets add column if not exists ate_at   timestamptz;
-- 上次餵（任何食物：時光飼料、水果、魚、烤點心都算）；每日任務「照顧寵物」看它
-- 2026-12-06 問題回報 #124：只有時光飼料會記 ate_at，餵水果/魚/點心不算，孩子只能摸摸才過關
alter table public.park_pets add column if not exists fed_any_at timestamptz;
-- 在休息屋（2026-11-06 Chuck：夥伴多了島上管不動，要有休息屋的概念；不限隻數，照顧中的不能進去）
alter table public.park_pets add column if not exists resting  boolean not null default false;
-- 2026-12-21 問題回報 #154 貓咪：照顧中的也能進休息屋（打開寵物島就自己出來）；rested_at＝進去的時間，出來時餓和心情往後挪，在裡面不會餓、不會不開心
alter table public.park_pets add column if not exists rested_at timestamptz;
-- 怎麼來的：adopt 自己領養（佔領養名額）／egg 蛋孵出來的（過關的蛋、爸媽的神秘蛋，不佔名額）
-- 2026-11-08 問題回報 #55：神秘蛋孵出起始夥伴時被算進領養名額，孩子等於少領一隻
alter table public.park_pets add column if not exists via text not null default 'adopt';

-- 背包
create table if not exists public.park_pet_inventory (
  student_id uuid not null references public.students(id) on delete cascade,
  item       text not null references public.park_pet_items(code) on update cascade on delete cascade,
  qty        int  not null default 0 check (qty >= 0),
  primary key (student_id, item)
);

-- 發過的道具（同一個來源只發一次：每天的飼料、每個護照章的點心）
create table if not exists public.park_pet_grants (
  student_id uuid not null references public.students(id) on delete cascade,
  source     text not null,      -- daily / stamp
  key        text not null,      -- daily：日期；stamp：設施:章
  item       text not null references public.park_pet_items(code) on update cascade on delete cascade,
  qty        int  not null,
  granted_at timestamptz not null default now(),
  seen       boolean not null default false,
  primary key (student_id, source, key)
);

-- 寵物島 2.0 的飼料盆：先放時光飼料（最多 3 份），照顧中的那隻餓了會自己吃（park_pet_bowl_eat）
create table if not exists public.park_pet_bowl (
  student_id uuid primary key references public.students(id) on delete cascade,
  portions   smallint not null default 0 check (portions between 0 and 3),
  filled_at  timestamptz not null default now()    -- 最後一次放飼料的時間：在這之前餓的不算（那時碗是空的）
);

-- 寵物島 B 期：新夥伴的蛋。過了對應的關卡（或爸媽任務的神秘蛋）就拿到一顆；
-- 第一顆蛋當天就孵，之後的蛋隔天登入才孵（hatch_on＝哪一天可以孵，臺灣日期）。
alter table public.park_pet_species add column if not exists egg_src  text;          -- stamp:<設施>:<章> / animal:<關卡>；null＝起始夥伴
alter table public.park_pet_species add column if not exists egg_hint text not null default '';   -- 圖鑑上「去哪拿蛋」
alter table public.park_pet_species add column if not exists skill    text not null default '';   -- 圖鑑上「牠的本事」
alter table public.park_pet_species add column if not exists skill_on boolean not null default false;   -- 本事現在就有作用（其他的等小遊戲）
create table if not exists public.park_pet_eggs (
  student_id uuid not null references public.students(id) on delete cascade,
  species    text not null references public.park_pet_species(code) on update cascade on delete cascade,
  source     text not null,               -- egg_src 或 parent
  got_at     timestamptz not null default now(),
  hatch_on   date not null,
  hatched_at timestamptz,
  primary key (student_id, species)
);
-- 補標舊資料：蛋孵出來的夥伴標 via = 'egg'（重跑沒關係）
do $$
begin
  update public.park_pets p set via = 'egg'
   where p.via = 'adopt'
     and exists (select 1 from public.park_pet_eggs e where e.student_id = p.student_id and e.species = p.species and e.hatched_at is not null);
  -- B 期以前的神秘蛋直接孵成起始夥伴、沒有蛋的紀錄：跟「和爸媽連起來」同一刻出現的那隻
  if to_regclass('public.park_parent_rewards') is not null then
    update public.park_pets p set via = 'egg'
     where p.via = 'adopt'
       and exists (select 1 from public.park_parent_rewards r where r.student_id = p.student_id and r.task = 'link'
                      and abs(extract(epoch from p.created_at - r.at)) < 2);
  end if;
end $$;
-- 每天一次的本事（穿山甲挖寶、藍鵲帶禮物、枯葉蝶被找到）
create table if not exists public.park_pet_skill_log (
  student_id uuid not null references public.students(id) on delete cascade,
  skill      text not null,
  day        date not null,
  other      uuid,                        -- 枯葉蝶：誰找到的／找到誰的
  item       text,
  at         timestamptz not null default now()
);
create index if not exists park_pet_skill_log_day on public.park_pet_skill_log (student_id, skill, day);

-- 寵物島 C 期：小遊戲（釣魚、澆果樹、烤點心）
-- 道具多一欄 buff：烤好的點心吃了會短暫得到能力（run 跑得快、jump 跳得高、swim 游得快、happy 心情超好）
alter table public.park_pet_items add column if not exists buff text;
alter table public.park_pets add column if not exists buff       text;
alter table public.park_pets add column if not exists buff_until timestamptz;
-- 2026-11-06 烤爐改版：裝飾過的點心效果 3 小時、加了食材攤配料的 4 小時（buff_hours）；
-- kind 多一種 cook＝食材攤買的材料（配料、魚餌、肥料），不能直接餵
alter table public.park_pet_items add column if not exists buff_hours int not null default 2;
alter table public.park_pet_items drop constraint if exists park_pet_items_kind_check;
alter table public.park_pet_items add constraint park_pet_items_kind_check check (kind in ('food', 'special', 'cook'));
-- 果樹：每種一棵（擺在島上的 tree-<種類>），澆水 3 天（不用連續）就結果；grow 3＝熟了可以收
create table if not exists public.park_pet_trees (
  student_id uuid not null references public.students(id) on delete cascade,
  tree       text not null check (tree in ('orange', 'apple', 'mango')),
  grow       smallint not null default 0 check (grow between 0 and 3),
  last_water date,
  harvests   int not null default 0,
  primary key (student_id, tree)
);
-- 小遊戲每天的紀錄：玩幾次、今天拿了幾個時光幣（釣魚一天最多 10 幣）、上一次的時間（擋連點）
create table if not exists public.park_pet_game_log (
  student_id uuid not null references public.students(id) on delete cascade,
  game       text not null,
  day        date not null,
  n          int not null default 0,
  coins      int not null default 0,
  last_at    timestamptz not null default now(),
  primary key (student_id, game, day)
);
alter table public.park_pet_trees    enable row level security;
alter table public.park_pet_game_log enable row level security;
revoke all on public.park_pet_trees, public.park_pet_game_log from anon, authenticated;

-- 班級設定多一欄：上課時間桌寵休息
alter table public.park_class_settings add column if not exists pet_quiet boolean not null default false;

-- -----------------------------------------------------------------------------
-- 2. 初始資料（重跑會更新名稱與數值）
-- -----------------------------------------------------------------------------
insert into public.park_pet_species (code, name, series, starter, sort) values
  ('puppy',   '小狗',   'animal', true, 1),
  ('kitten',  '小貓',   'animal', true, 2),
  ('hamster', '黃金鼠', 'animal', true, 3)
on conflict (code) do update
  set name = excluded.name, series = excluded.series, starter = excluded.starter, sort = excluded.sort;

-- 寵物島 B 期：九隻新夥伴（不能直接領養，要拿蛋）
insert into public.park_pet_species (code, name, series, starter, sort, egg_src, egg_hint, skill, skill_on) values
  ('bear',           '臺灣黑熊', 'taiwan',  false, 11, 'stamp:island_pioneer:ch2', '島嶼開拓者「山林與部落」過關', '收成果樹時多一顆果子', true),
  ('magpie',         '臺灣藍鵲', 'taiwan',  false, 12, 'stamp:island_pioneer:ch3', '島嶼開拓者「大航海時代」過關', '去別人的島玩，每天會叼一份小禮物回來', true),
  ('deer',           '梅花鹿',   'taiwan',  false, 13, 'stamp:island_pioneer:ch4', '島嶼開拓者「東寧屯田」過關',   '跳得特別高，運動會跳躍項目有加分', false),
  ('pangolin',       '穿山甲',   'taiwan',  false, 14, 'stamp:island_pioneer:ch7', '島嶼開拓者「縱貫與大圳」過關', '每天在島上挖到一樣小東西', true),
  ('leopard-cat',    '石虎',     'taiwan',  false, 15, 'stamp:island_pioneer:end', '島嶼開拓者最後一章「今天的島嶼」過關', '晚上（傍晚 6 點到早上 6 點）釣魚，有機會釣到會發光的夜光魚', true),
  ('dragon',         '小火龍',   'fantasy', false, 21, 'stamp:guardian:ch1',       '守護異世界「草地城堡」全破',   '烤點心時「剛剛好」的範圍比較大', true),
  ('unicorn',        '小獨角獸', 'fantasy', false, 22, 'stamp:guardian:a-boss-slayer', '守護異世界打贏 3 個魔王關（像第 5、10、14 關；魔王團戰不算）', '每天讓一棵果樹一下子長大一階', true),
  ('leaf-butterfly', '枯葉蝶',   'forest',  false, 31, 'animal:forest',            '時光動物祕境「森林」過關',     '會假裝成島上的一片葉子，同學來你的島找到牠，兩個人都有獎勵', true),
  ('ant-princess',   '小蟻公主', 'forest',  false, 32, 'animal:nest',              '時光動物祕境「螞蟻地下城」過關', '果子熟了會自動幫你收成', true),
  -- 2026-12-14 #145 Pikmin 許願多五種：現在篇四個地點＋祕境島星空航行各一顆蛋
  ('otter',          '歐亞水獺', 'taiwan',  false, 16, 'stamp:island_pioneer:v-village', '島嶼開拓者現在篇「漁村」經營到兩顆星', '游泳高手：每次去釣魚，第一條就從胖胖魚開始', true),
  ('sea-turtle',     '綠蠵龜',   'taiwan',  false, 17, 'stamp:island_pioneer:v-isles',   '島嶼開拓者現在篇「離島巡航」蓋到第一個郵戳', '每天從海邊帶回一份漂流小禮物', true),
  ('macaque',        '臺灣獼猴', 'taiwan',  false, 18, 'stamp:island_pioneer:v-town',    '島嶼開拓者現在篇「規則小鎮」破完一整區的案子', '爬樹高手：收成果樹時多摘一顆果子', true),
  ('flying-squirrel','白面鼯鼠', 'taiwan',  false, 19, 'stamp:island_pioneer:v-sky',     '島嶼開拓者現在篇「天空港」過第一關', '會滑翔：雪橇峰空中可以多跳一次', true),
  ('owl',            '領角鴞',   'forest',  false, 33, 'animal:stars',             '時光動物祕境「星空航行」過關',   '晚上（傍晚 6 點後）打開寵物島，會叼來一份點心', true)
on conflict (code) do update
  set name = excluded.name, series = excluded.series, starter = excluded.starter, sort = excluded.sort,
      egg_src = excluded.egg_src, egg_hint = excluded.egg_hint, skill = excluded.skill, skill_on = excluded.skill_on;
update public.park_pet_species set skill = v.skill, egg_hint = '一開始就能領養', skill_on = v.code in ('kitten', 'hamster')
  from (values ('puppy', '跑得快，運動會賽跑有加分'), ('kitten', '釣魚高手，魚上鉤會停比較久'),
               ('hamster', '愛收集，收成時多撿一顆種子')) v(code, skill)
 where park_pet_species.code = v.code;

-- C 期小遊戲拿到的：魚（釣魚）、果子（果樹）、烤好的點心（烤點心爐，有 buff）
insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort, buff) values
  ('fish-s',       'special', '小溪魚',     '🐟', 2, null, 30, null),
  ('fish-m',       'special', '胖胖魚',     '🐠', 3, null, 31, null),
  ('fish-l',       'special', '大鯉魚',     '🎏', 5, null, 32, null),
  ('fish-night',   'special', '夜光魚',     '✨', 6, null, 33, null),
  ('fruit-orange', 'special', '橘子',       '🍊', 2, null, 40, null),
  ('fruit-apple',  'special', '蘋果',       '🍎', 2, null, 41, null),
  ('fruit-mango',  'special', '芒果',       '🥭', 2, null, 42, null),
  ('bake-orange',  'special', '橘子小蛋糕', '🧁', 6, null, 50, 'run'),
  ('bake-apple',   'special', '蘋果派',     '🥧', 6, null, 51, 'jump'),
  ('bake-mango',   'special', '芒果布丁',   '🍮', 6, null, 52, 'happy'),
  ('bake-fish',    'special', '鮮魚餅乾',   '🍘', 6, null, 53, 'swim')
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort, buff = excluded.buff;

-- 食譜（2026-12-16 第一批新食譜，孩子 #150 想要食譜多一些）：烤點心爐照這張表扣材料。
-- hours＝直接拿的效果時數；裝飾 +1、加配料 +2。稀有魚（大鯉魚、夜光魚）做的點心比較難得，效果 3 小時起。
-- code 只能 bake-小寫字母（食材攤收購價、前端角標都靠這個格式）。
create table if not exists public.park_pet_recipes (
  code  text primary key check (code ~ '^bake-[a-z]+$'),
  name  text not null,
  icon  text not null default '🧁',
  need  text[] not null,
  buff  text not null,
  hours int  not null default 2 check (hours between 1 and 6),
  xp    int  not null default 6,
  sort  int  not null default 0
);
alter table public.park_pet_recipes enable row level security;
revoke all on public.park_pet_recipes from public, anon, authenticated;
insert into public.park_pet_recipes (code, name, icon, need, buff, hours, xp, sort) values
  ('bake-orange',    '橘子小蛋糕',   '🧁', '{fruit-orange,fruit-orange}', 'run',   2, 6, 50),
  ('bake-apple',     '蘋果派',       '🥧', '{fruit-apple,fruit-apple}',   'jump',  2, 6, 51),
  ('bake-mango',     '芒果布丁',     '🍮', '{fruit-mango,fruit-mango}',   'happy', 2, 6, 52),
  ('bake-fish',      '鮮魚餅乾',     '🍘', '{fish-s,fish-s}',             'swim',  2, 6, 53),
  ('bake-tart',      '橘子蘋果塔',   '🥧', '{fruit-orange,fruit-apple}',  'run',   2, 6, 54),
  ('bake-tropic',    '熱帶水果蛋糕', '🧁', '{fruit-orange,fruit-mango}',  'happy', 2, 6, 55),
  ('bake-mangopie',  '芒果蘋果派',   '🥧', '{fruit-mango,fruit-apple}',   'jump',  2, 6, 56),
  ('bake-seedbar',   '葵花子穀物棒', '🍫', '{seeds,seeds}',               'jump',  2, 6, 57),
  ('bake-fatfish',   '胖胖魚燒',     '🐟', '{fish-m,fish-m}',             'swim',  2, 7, 58),
  ('bake-carppie',   '大鯉魚派',     '🥧', '{fish-l,fruit-orange}',       'swim',  3, 9, 59),
  ('bake-starlight', '夜光星星餅',   '⭐', '{fish-night,seeds}',          'happy', 3, 9, 60)
on conflict (code) do update set name = excluded.name, icon = excluded.icon, need = excluded.need, buff = excluded.buff,
  hours = excluded.hours, xp = excluded.xp, sort = excluded.sort;
insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort, buff, buff_hours)
select r.code, 'special', r.name, r.icon, r.xp, null, r.sort, r.buff, r.hours from public.park_pet_recipes r
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort,
      buff = excluded.buff, buff_hours = excluded.buff_hours;

-- 時光食譜（2026-12-19 第二批）：在別的設施學會一件事才解鎖。unlock：'lab:<實驗室進度>'（lab_progress.item）或
-- 'isle:<開拓者勳章代碼>'（island_earned_stamps，就是過了那一章）；null＝第一批，一開始就能做。
-- 畫面不標科目：hint 只說去哪裡、做什麼。
alter table public.park_pet_recipes add column if not exists unlock text;
alter table public.park_pet_recipes add column if not exists hint text;
insert into public.park_pet_recipes (code, name, icon, need, buff, hours, xp, sort, unlock, hint) values
  ('bake-syrup',     '金黃糖漿鬆餅', '🥞', '{fruit-apple,seeds}',                   'run',   3, 9, 70, 'lab:x-sugar',      '去時光實驗室做「糖去哪了」'),
  ('bake-jelly',     '變色果凍',     '🍮', '{fruit-orange,fruit-apple,fruit-mango}', 'happy', 3, 9, 71, 'lab:x-cabbage',    '去時光實驗室做「紫色高麗菜汁」'),
  ('bake-seedmix',   '種子綜合棒',   '🍫', '{seeds,seeds,fruit-mango}',             'jump',  3, 9, 72, 'lab:x-pond',       '去時光實驗室做「水生植物」'),
  ('bake-mochi',     '小米麻糬',     '🍡', '{seeds,fruit-orange}',                  'jump',  3, 9, 73, 'isle:ch2',         '去島嶼開拓者過「山林與部落」'),
  ('bake-sugarcake', '蔗糖煎餅',     '🥮', '{fruit-mango,seeds}',                   'swim',  3, 9, 74, 'isle:ch3',         '去島嶼開拓者過「大航海時代」'),
  ('bake-teacookie', '茶香餅乾',     '🍪', '{fruit-apple,fruit-apple,seeds}',       'run',   3, 9, 75, 'isle:ch6',         '去島嶼開拓者過「開港與鐵路」'),
  ('bake-mangoice',  '芒果冰',       '🍧', '{fruit-mango,fruit-mango,fruit-orange}', 'happy', 3, 9, 76, 'isle:v-village',   '去島嶼開拓者的現在篇，讓漁村開張')
on conflict (code) do update set name = excluded.name, icon = excluded.icon, need = excluded.need, buff = excluded.buff,
  hours = excluded.hours, xp = excluded.xp, sort = excluded.sort, unlock = excluded.unlock, hint = excluded.hint;
insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort, buff, buff_hours)
select r.code, 'special', r.name, r.icon, r.xp, null, r.sort, r.buff, r.hours from public.park_pet_recipes r where r.unlock is not null
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort,
      buff = excluded.buff, buff_hours = excluded.buff_hours;
-- 學會了沒：開拓者的勳章函式在開拓者的 SQL（island_pioneer.sql），沒有那個函式的資料庫就當還沒學會
create or replace function public.park_pet_recipe_open(p_student uuid, p_unlock text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if p_unlock is null then return true; end if;
  if p_unlock like 'lab:%' then
    if to_regclass('public.lab_progress') is null then return false; end if;
    execute 'select exists (select 1 from public.lab_progress where student_id = $1 and item = $2)' into v using p_student, substr(p_unlock, 5);
    return v;
  end if;
  if p_unlock like 'isle:%' then
    if to_regprocedure('public.island_earned_stamps(uuid)') is null then return false; end if;
    execute 'select exists (select 1 from public.island_earned_stamps($1) x where x = $2)' into v using p_student, substr(p_unlock, 6);
    return v;
  end if;
  return false;
end;
$$;
revoke all on function public.park_pet_recipe_open(uuid, text) from public, anon, authenticated;
-- 還沒解鎖的時光食譜，點了帶去哪裡（2026-12-21 Chuck：直接帶到對應的遊戲）：
--   'lab'＝時光實驗室那個實驗；'animal'＝實驗的工具要先在時光祕境島過關（lab_exps.need）才算數，先去祕境島；'isle'＝島嶼開拓者
create or replace function public.park_pet_recipe_go(p_student uuid, p_unlock text)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_need text; v boolean;
begin
  if p_unlock like 'isle:%' then return 'isle'; end if;
  if p_unlock not like 'lab:%' or to_regprocedure('public.lab_exps()') is null then return null; end if;
  execute 'select need from public.lab_exps() where item = $1' into v_need using substr(p_unlock, 5);
  if v_need is null or to_regclass('public.animal_progress') is null then return 'lab'; end if;
  execute 'select exists (select 1 from public.animal_progress where student_id = $1 and level = $2 and first_clear_at is not null)'
    into v using p_student, v_need;
  return case when v then 'lab' else 'animal' end;
end;
$$;
revoke all on function public.park_pet_recipe_go(uuid, text) from public, anon, authenticated;

-- 做過哪些食譜（烤點心爐的「食譜書」打勾、全部做過拿「小烘焙師」勳章）
create table if not exists public.park_pet_baked (
  student_id uuid not null references public.students(id) on delete cascade,
  recipe     text not null references public.park_pet_recipes(code) on update cascade on delete cascade,
  n          int  not null default 1,
  first_at   timestamptz not null default now(),
  primary key (student_id, recipe)
);
alter table public.park_pet_baked enable row level security;
revoke all on public.park_pet_baked from public, anon, authenticated;
-- 以前烤過的：背包裡出現過這種點心就算（背包的列用完也不刪，只是 qty 變 0；點心只有烤點心爐做得出來）
insert into public.park_pet_baked (student_id, recipe, n, first_at)
select v.student_id, r.code, 1, now()
  from public.park_pet_inventory v join public.park_pet_recipes r on regexp_replace(v.item, '-(deco|gold)$', '') = r.code
 group by v.student_id, r.code
on conflict do nothing;

-- 裝飾過的點心（-deco 多 1 小時）、裝飾時加了配料（-gold 多 2 小時）；圖跟原本的點心共用，畫面加角標
insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort, buff, buff_hours)
select b.code || v.suf, 'special', v.pre || b.name, b.icon, b.xp + v.xp, null, b.sort * 10 + v.n, b.buff, b.hours + v.h
  from public.park_pet_recipes b,
       (values ('-deco', '裝飾', 1, 1, 1), ('-gold', '豪華', 2, 2, 2)) v(suf, pre, xp, h, n)
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort,
      buff = excluded.buff, buff_hours = excluded.buff_hours;

-- 食材攤（商店 cat pet，ref 這些道具）：配料裝飾點心時用、魚餌釣魚用、肥料澆水用
insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort) values
  ('cook-honey', 'cook', '蜂蜜',   '🍯', 0, null, 60),
  ('cook-cream', 'cook', '鮮奶油', '🍦', 0, null, 61),
  ('cook-choco', 'cook', '巧克力', '🍫', 0, null, 62),
  ('cook-bait',  'cook', '魚餌',   '🪱', 0, null, 63),
  ('cook-fert',  'cook', '肥料',   '🌱', 0, null, 64)
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort;
insert into public.park_shop_items (code, cat, ref, name, art, blurb, price, months, sort) values
  ('cook-honey', 'pet', 'cook-honey', '蜂蜜',   'img/pet/food/cook-honey.webp', '裝飾點心時加一份，效果變 4 小時', 10, null, 60),
  ('cook-cream', 'pet', 'cook-cream', '鮮奶油', 'img/pet/food/cook-cream.webp', '裝飾點心時加一份，效果變 4 小時', 10, null, 61),
  ('cook-choco', 'pet', 'cook-choco', '巧克力', 'img/pet/food/cook-choco.webp', '裝飾點心時加一份，效果變 4 小時', 12, null, 62),
  ('cook-bait',  'pet', 'cook-bait',  '魚餌',   'img/pet/food/cook-bait.webp',  '釣魚時用，接下來 5 條從中魚開始', 8, null, 63),
  ('cook-fert',  'pet', 'cook-fert',  '肥料',   'img/pet/food/cook-fert.webp',  '澆水時加一份，果樹多長一天', 15, null, 64)
on conflict (code) do update
  set cat = excluded.cat, ref = excluded.ref, name = excluded.name, art = excluded.art, blurb = excluded.blurb,
      price = excluded.price, months = excluded.months, sort = excluded.sort;

insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort) values
  ('kibble',      'food',    '時光飼料',     '🥣', 1, null,             1),
  ('magic-fruit', 'special', '異世界魔法果', '🍎', 5, 'guardian',       2),
  ('rice-ball',   'special', '八堡圳米糰',   '🍙', 5, 'island_pioneer', 3)
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp,
      facility = excluded.facility, sort = excluded.sort;

-- -----------------------------------------------------------------------------
-- 3. 讀取規則：目錄大家都看得到；桌寵與背包只有本人看得到。寫入一律走函式。
-- -----------------------------------------------------------------------------
alter table public.park_pet_species   enable row level security;
alter table public.park_pet_items     enable row level security;
alter table public.park_pets          enable row level security;
alter table public.park_pet_inventory enable row level security;
alter table public.park_pet_grants    enable row level security;
alter table public.park_pet_bowl      enable row level security;
alter table public.park_pet_eggs      enable row level security;
alter table public.park_pet_skill_log enable row level security;
revoke all on public.park_pet_eggs, public.park_pet_skill_log from anon, authenticated;

revoke all on public.park_pet_species, public.park_pet_items, public.park_pets,
              public.park_pet_inventory, public.park_pet_grants, public.park_pet_bowl from anon, authenticated;
grant select on public.park_pet_species, public.park_pet_items to anon, authenticated;
grant select on public.park_pets, public.park_pet_inventory to authenticated;

drop policy if exists park_pet_species_read on public.park_pet_species;
create policy park_pet_species_read on public.park_pet_species for select to anon, authenticated using (true);
drop policy if exists park_pet_items_read on public.park_pet_items;
create policy park_pet_items_read on public.park_pet_items for select to anon, authenticated using (true);
drop policy if exists park_pets_read on public.park_pets;
create policy park_pets_read on public.park_pets for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists park_pet_inventory_read on public.park_pet_inventory;
create policy park_pet_inventory_read on public.park_pet_inventory for select to authenticated
  using (student_id = public.current_student_id());

-- -----------------------------------------------------------------------------
-- 4. 小幫手（不開給人直接叫）
-- -----------------------------------------------------------------------------

-- 可以養幾隻：第一隻免費，護照章 3 個、6 個各多一隻
create or replace function public.park_pet_clears(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.park_student_stamps x
    join public.park_stamps t on t.facility = x.facility and t.code = x.stamp
   where x.student_id = p_student and t.kind = 'clear' and t.code not like 'a-%';   -- 守護異世界 a- 開頭是成就章
$$;
revoke all on function public.park_pet_clears(uuid) from public, anon, authenticated;

-- 已經用掉幾個領養名額
create or replace function public.park_pet_adopted(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.park_pets p join public.park_pet_species s on s.code = p.species
   where p.student_id = p_student and s.starter and p.via = 'adopt';
$$;
revoke all on function public.park_pet_adopted(uuid) from public, anon, authenticated;

create or replace function public.park_pet_slots(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  -- 只算「過關」章（kind = clear）：守護異世界一場就可能一次拿好幾個成就章，
  -- 全部算進來的話第一關打完就把三隻都開了（2026-10-25 Chuck 實測）
  select 1 + (n >= 3)::int + (n >= 6)::int
    from (select public.park_pet_clears(p_student) as n) c;
$$;

-- 經驗 → 階段：0 幼年、12 成長、40 完全體
create or replace function public.park_pet_stage(p_xp int)
returns int language sql immutable set search_path = public, pg_temp as $$
  select case when p_xp >= 40 then 3 when p_xp >= 12 then 2 else 1 end;
$$;

-- 這個學生現在是不是「上課時間桌寵休息」：任何一個班開了，週一到週五 8:00–16:00（臺灣時間）
create or replace function public.park_pet_quiet(p_student uuid, p_at timestamptz default now())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select extract(isodow from p_at at time zone 'Asia/Taipei') between 1 and 5
     and (p_at at time zone 'Asia/Taipei')::time >= time '08:00'
     and (p_at at time zone 'Asia/Taipei')::time <  time '16:00'
     and exists (select 1 from public.park_class_members m
                   join public.park_class_settings s on s.class_code = m.class_code
                  where m.student_id = p_student and s.pet_quiet);
$$;

-- 現在的心情點數（存的點數扣掉經過的小時）
create or replace function public.park_pet_joy_now(p public.park_pets, p_at timestamptz default now())
returns numeric language sql stable set search_path = public, pg_temp as $$
  select greatest(0, p.joy - extract(epoch from p_at - p.joy_at) / 3600)::numeric;
$$;

-- 桌寵現在的狀態：asleep 睡著 / angry 生氣 / hungry 餓了 / happy 開心（心情 13 點以上）/ normal 普通
create or replace function public.park_pet_mood(p public.park_pets, p_at timestamptz default now())
returns text language sql stable set search_path = public, pg_temp as $$
  select case
    when p_at - p.fed_at >= interval '7 days' then 'asleep'
    when p_at - p.fed_at >= interval '2 days' then 'angry'
    when p_at - p.fed_at >= interval '1 day'  then 'hungry'
    when p.sulky then 'angry'
    when public.park_pet_joy_now(p, p_at) >= 13 then 'happy'
    else 'normal' end;
$$;

-- 加心情點數（最多 20）
create or replace function public.park_pet_add_joy(p_id bigint, p_pts int)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.park_pets p
     set joy = least(20, round(public.park_pet_joy_now(p) + p_pts)::int), joy_at = now()
   where p.id = p_id;
$$;

-- 給畫面看的一隻。小窩那隻加上兩排狀態（0～5 格）：
--   full 飽足：還能撐幾小時（滿的是 24 小時，一格約 5 小時）；hungry_in：還有幾分鐘會餓
--   joy 心情：心情點數每 4 點一格（最少 1 格）；餓了 1；生氣、睡著 0
-- 寵物島上的（active = false）自給自足，mood 固定是 island。
create or replace function public.park_pet_json(p public.park_pets)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  with m as (
    select public.park_pet_mood(p) as mood,
           extract(epoch from now() - p.fed_at) / 3600 as fed_h,
           public.park_pet_joy_now(p) as joy_pts
  )
  select jsonb_build_object(
    'id', p.id, 'species', p.species, 'name', p.name, 'active', p.active, 'resting', p.resting,
    'buff', case when p.buff_until > now() then p.buff end, 'buff_until', case when p.buff_until > now() then p.buff_until end,
    'xp', p.xp, 'stage', public.park_pet_stage(p.xp),
    'next_xp', case public.park_pet_stage(p.xp) when 1 then 12 when 2 then 40 else null end,
    'mood', case when p.active then m.mood else 'island' end, 'fed_at', p.fed_at,
    'sulky', p.sulky and now() - p.fed_at < interval '1 day',   -- 吃飽了還在鬧脾氣（要摸摸）
    'full', case when not p.active then 5 else greatest(0, least(5, ceil(5 - m.fed_h * 5 / 24)))::int end,
    'hungry_in', case when p.active then greatest(0, round((24 - m.fed_h) * 60))::int end,
    'joy', case when not p.active then 4
                when m.mood in ('angry', 'asleep') then 0
                when m.mood = 'hungry' then 1
                else greatest(1, least(5, ceil(m.joy_pts / 4)))::int end)
  from m;
$$;

-- 發道具：每天的免費飼料（背包最多放 9 份）、每個護照章送那座島的招牌點心。回傳這次新發的。
create or replace function public.park_pet_grant(p_student uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_day text := to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD'); v_have int; v_n int; v_out jsonb;
begin
  -- 每天 3 份飼料，背包裡已經很多就少發一點（不囤）
  if not exists (select 1 from public.park_pet_grants g
                  where g.student_id = p_student and g.source = 'daily' and g.key = v_day) then
    select coalesce(sum(qty), 0) into v_have from public.park_pet_inventory
     where student_id = p_student and item = 'kibble';
    v_n := least(3, greatest(0, 9 - v_have));
    insert into public.park_pet_grants (student_id, source, key, item, qty, seen)
    values (p_student, 'daily', v_day, 'kibble', v_n, v_n = 0);
  end if;

  -- 每個護照章送一個那座島的點心（以前蓋的章也補送）
  insert into public.park_pet_grants (student_id, source, key, item, qty)
  select p_student, 'stamp', x.facility || ':' || x.stamp, i.code, 1
    from public.park_student_stamps x
    join public.park_pet_items i on i.facility = x.facility and i.kind = 'special'
   where x.student_id = p_student
  on conflict do nothing;

  -- 穿山甲的本事：每天在島上挖到一樣小點心
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'pangolin') then
    insert into public.park_pet_grants (student_id, source, key, item, qty)
    select p_student, 'dig', v_day, i.code, 1
      from public.park_pet_items i where i.code in ('apple', 'carrot', 'seeds', 'biscuit', 'fish')
     order by random() limit 1
    on conflict do nothing;
  end if;
  -- 綠蠵龜的本事：每天從海邊帶回一份漂流小禮物（2026-12-14）
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'sea-turtle') then
    insert into public.park_pet_grants (student_id, source, key, item, qty)
    select p_student, 'drift', v_day, i.code, 1
      from public.park_pet_items i where i.code in ('fish', 'seeds', 'biscuit', 'fish-s', 'fish-m')
     order by random() limit 1
    on conflict do nothing;
  end if;
  -- 領角鴞的本事：晚上（18 點後）打開寵物島，叼來一份點心，一天一次
  if extract(hour from now() at time zone 'Asia/Taipei') >= 18
     and exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'owl') then
    insert into public.park_pet_grants (student_id, source, key, item, qty)
    select p_student, 'owl', v_day, i.code, 1
      from public.park_pet_items i where i.code in ('apple', 'carrot', 'biscuit', 'fish')
     order by random() limit 1
    on conflict do nothing;
  end if;

  -- 還沒放進背包的（seen = false）放進去，並回傳給畫面說「拿到了什麼」
  with fresh as (
    update public.park_pet_grants g set seen = true
     where g.student_id = p_student and not g.seen
    returning g.source, g.key, g.item, g.qty
  )
  select coalesce(jsonb_agg(jsonb_build_object('source', f.source, 'key', f.key, 'item', f.item, 'qty', f.qty)
                            order by f.source, f.key), '[]'::jsonb)
    into v_out from fresh f;
  insert into public.park_pet_inventory as v (student_id, item, qty)
  select p_student, e ->> 'item', sum((e ->> 'qty')::int)
    from jsonb_array_elements(v_out) e group by e ->> 'item'
  on conflict (student_id, item) do update set qty = v.qty + excluded.qty;
  return v_out;
end;
$$;

-- 畫面要的一整包
-- 食材攤今天還收多少（park_pet_sell；park_coins.sql 還沒套就是 0）
create or replace function public.park_pet_sell_left(p_student uuid)
returns int language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if to_regprocedure('public.park_coin_rate(text)') is null then return 0; end if;
  return greatest(0, public.park_coin_rate('sell_daily') - coalesce((select g.coins from public.park_pet_game_log g
           where g.student_id = p_student and g.game = 'sell' and g.day = (now() at time zone 'Asia/Taipei')::date), 0))::int;
end;
$$;

create or replace function public.park_pet_state(p_student uuid, p_granted jsonb default '[]')
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'pets', coalesce((select jsonb_agg(public.park_pet_json(p) order by p.active desc, p.created_at)
                        from public.park_pets p where p.student_id = p_student), '[]'::jsonb),
    'inventory', coalesce((select jsonb_object_agg(v.item, v.qty)
                             from public.park_pet_inventory v where v.student_id = p_student and v.qty > 0), '{}'::jsonb),
    'species', (select jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'series', s.series, 'starter', s.starter,
                                                    'egg_hint', s.egg_hint, 'skill', s.skill, 'skill_on', s.skill_on)
                                 order by s.sort) from public.park_pet_species s),
    'eggs', coalesce((select jsonb_agg(jsonb_build_object('species', e.species, 'source', e.source, 'hatch_on', e.hatch_on) order by e.got_at)
                        from public.park_pet_eggs e where e.student_id = p_student and e.hatched_at is null), '[]'::jsonb),
    'trees', coalesce((select jsonb_object_agg(t.tree, jsonb_build_object('grow', t.grow,
                          'watered', t.last_water = (now() at time zone 'Asia/Taipei')::date, 'harvests', t.harvests))
                         from public.park_pet_trees t where t.student_id = p_student), '{}'::jsonb),
    'sell_left', public.park_pet_sell_left(p_student),
    'fish_coins', coalesce((select g.coins from public.park_pet_game_log g where g.student_id = p_student and g.game = 'fish'
                             and g.day = (now() at time zone 'Asia/Taipei')::date), 0),
    'items', (select jsonb_agg(jsonb_build_object('code', i.code, 'kind', i.kind, 'name', i.name, 'icon', i.icon, 'xp', i.xp, 'buff', i.buff,
                                                  'buff_hours', i.buff_hours, 'facility', i.facility,
                                                  'facility_name', (select f.name from public.park_facilities f where f.code = i.facility))
                               order by i.sort) from public.park_pet_items i),
    'quiet', public.park_pet_quiet(p_student),
    'slots', public.park_pet_slots(p_student),
    'adopted', public.park_pet_adopted(p_student),
    'stamps', (select count(*) from public.park_student_stamps x where x.student_id = p_student),
    'clears', public.park_pet_clears(p_student),
    'unlock_at', jsonb_build_array(3, 6),
    'bowl', coalesce((select b.portions from public.park_pet_bowl b where b.student_id = p_student), 0),
    'recipes', (select jsonb_agg(jsonb_build_object('code', r.code, 'need', r.need, 'buff', r.buff, 'hours', r.hours,
                                                    'time', r.unlock is not null, 'open', public.park_pet_recipe_open(p_student, r.unlock), 'hint', r.hint,
                                                    'unlock', r.unlock, 'go', case when r.unlock is not null and not public.park_pet_recipe_open(p_student, r.unlock)
                                                                                   then public.park_pet_recipe_go(p_student, r.unlock) end) order by r.sort)
                  from public.park_pet_recipes r),
    'baked', coalesce((select jsonb_object_agg(b.recipe, b.n) from public.park_pet_baked b where b.student_id = p_student), '{}'::jsonb),
    'granted', p_granted);
$$;

-- 取名：1 到 8 個字，跟暱稱一樣過濾不雅字
create or replace function public.park_pet_name_ok(p_name text)
returns text language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v text := btrim(coalesce(p_name, ''));
begin
  if v = '' or length(v) > 8 then raise exception '名字要 1 到 8 個字'; end if;
  if public.nickname_problem(v) is not null then raise exception '這個名字不能用，換一個'; end if;
  return v;
end;
$$;

-- 飼料盆：照顧中的那隻每次快餓的時候（或放飼料那時已經餓了）自己吃一份，一份跟餵時光飼料一樣撐 6 小時
create or replace function public.park_pet_bowl_eat(p_student uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_b public.park_pet_bowl; v public.park_pets; v_fed timestamptz; v_at timestamptz; v_n int := 0;
begin
  select * into v_b from public.park_pet_bowl where student_id = p_student for update;
  if v_b.student_id is null or v_b.portions <= 0 then return 0; end if;
  select * into v from public.park_pets p where p.student_id = p_student and p.active for update;
  if v.id is null then return 0; end if;
  v_fed := v.fed_at;
  while v_b.portions > 0 loop
    v_at := greatest(v_fed + interval '1 day', v_b.filled_at);       -- 什麼時候會去吃
    exit when v_at > now();
    v_fed := v_at - interval '1 day' + interval '6 hours';
    v_b.portions := v_b.portions - 1;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    update public.park_pets set fed_at = least(now(), v_fed), sulky = false where id = v.id;
    update public.park_pet_bowl set portions = v_b.portions where student_id = p_student;
  end if;
  return v_n;
end;
$$;

-- 飼料盆放一份時光飼料（從背包拿）
create or replace function public.park_pet_bowl_fill()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_left int; v_n int;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  perform public.park_pet_bowl_eat(v_me);
  select portions into v_n from public.park_pet_bowl where student_id = v_me;
  if coalesce(v_n, 0) >= 3 then raise exception '飼料盆滿了，最多放 3 份'; end if;
  update public.park_pet_inventory set qty = qty - 1
   where student_id = v_me and item = 'kibble' and qty > 0
  returning qty into v_left;
  if v_left is null then raise exception '背包裡沒有時光飼料了'; end if;
  insert into public.park_pet_bowl as b (student_id, portions, filled_at) values (v_me, 1, now())
  on conflict (student_id) do update set portions = b.portions + 1, filled_at = now();
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'bowl');
end;
$$;

-- 現在帶在身邊的那隻（上課時間休息中就不能互動）
create or replace function public.park_pet_mine(p_student uuid)
returns public.park_pets language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.park_pets;
begin
  if p_student is null then raise exception '請先登入學生帳號'; end if;
  perform public.park_pet_bowl_eat(p_student);
  select * into v from public.park_pets p where p.student_id = p_student and p.active for update;
  if v.id is null then raise exception '你還沒有桌寵'; end if;
  if public.park_pet_quiet(p_student) then raise exception '現在是上課時間，桌寵在休息，放學再來玩'; end if;
  return v;
end;
$$;

-- 給一顆蛋（已經有這隻或已經有蛋就不給）。第一顆蛋當天就能孵，之後的隔天。回傳 true＝給了
create or replace function public.park_pet_egg_give(p_student uuid, p_species text, p_source text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date := public.park_pet_today(); v_first boolean;
begin
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = p_species) then return false; end if;
  v_first := not exists (select 1 from public.park_pet_eggs e where e.student_id = p_student);
  insert into public.park_pet_eggs (student_id, species, source, hatch_on)
  values (p_student, p_species, p_source, case when v_first then v_today else v_today + 1 end)
  on conflict do nothing;
  return found;
end;
$$;

create or replace function public.park_pet_today()
returns date language sql stable set search_path = public, pg_temp as $$
  select (now() at time zone 'Asia/Taipei')::date;
$$;

-- 看看過了哪些關、該拿哪些蛋（打開桌寵時補發）
create or replace function public.park_pet_egg_check(p_student uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_ok boolean;
begin
  for r in select s.code, s.egg_src from public.park_pet_species s
            where s.egg_src is not null
              and not exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = s.code)
              and not exists (select 1 from public.park_pet_eggs e where e.student_id = p_student and e.species = s.code)
            order by s.sort loop
    v_ok := false;
    if r.egg_src like 'stamp:%' then
      v_ok := exists (select 1 from public.park_student_stamps x
                       where x.student_id = p_student and x.facility = split_part(r.egg_src, ':', 2)
                         and x.stamp = split_part(r.egg_src, ':', 3));
    elsif r.egg_src like 'animal:%' and to_regclass('public.animal_progress') is not null then
      execute 'select exists (select 1 from public.animal_progress a where a.student_id = $1 and a.level = $2 and a.first_clear_at is not null)'
         into v_ok using p_student, split_part(r.egg_src, ':', 2);
    end if;
    if v_ok then perform public.park_pet_egg_give(p_student, r.code, r.egg_src); end if;
  end loop;
end;
$$;

-- 孵蛋：到了孵化日的蛋孵出來，住到寵物島（還沒有照顧中的那隻就直接住進來）。回傳孵出來的種類
create or replace function public.park_pet_hatch(p_student uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_out jsonb := '[]';
begin
  for r in select e.species from public.park_pet_eggs e
            where e.student_id = p_student and e.hatched_at is null and e.hatch_on <= public.park_pet_today()
            order by e.got_at for update loop
    insert into public.park_pets (student_id, species, name, active, via)
    values (p_student, r.species, (select name from public.park_pet_species where code = r.species),
            not exists (select 1 from public.park_pets p where p.student_id = p_student and p.active), 'egg')
    on conflict (student_id, species) do nothing;
    update public.park_pet_eggs set hatched_at = now() where student_id = p_student and species = r.species;
    v_out := v_out || to_jsonb(r.species);
  end loop;
  return v_out;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. 給樂園畫面叫的
-- -----------------------------------------------------------------------------

-- 打開桌寵：順便發今天的飼料和護照章的點心
create or replace function public.park_pet_me()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_g jsonb; v_h jsonb;
begin
  if v_me is null then return null; end if;
  perform public.park_pet_egg_check(v_me);
  v_h := public.park_pet_hatch(v_me);
  v_g := public.park_pet_grant(v_me);
  perform public.park_pet_bowl_eat(v_me);
  return public.park_pet_state(v_me, v_g) || jsonb_build_object('hatched', v_h);
end;
$$;

-- 領養：p_species 給 null 或 'random' 就從還沒養的起始夥伴裡隨機挑。
-- 第一隻直接住進小窩；之後解鎖的住到寵物島。
create or replace function public.park_pet_adopt(p_species text, p_name text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_sp text; v_name text; v_have int;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  -- 只算自己領養的起始夥伴（蛋孵出來的，連神秘蛋孵出的起始夥伴，都不佔領養名額）
  v_have := public.park_pet_adopted(v_me);
  if v_have >= public.park_pet_slots(v_me) then
    raise exception '%', case when v_have = 0 then '現在不能領養' when v_have >= 3 then '起始夥伴都領養完了'
                              else '再多過幾關，就能領養下一隻夥伴' end;
  end if;
  if p_species is null or p_species = 'random' then
    select s.code into v_sp from public.park_pet_species s
     where s.starter and not exists (select 1 from public.park_pets p where p.student_id = v_me and p.species = s.code)
     order by random() limit 1;
  else
    select s.code into v_sp from public.park_pet_species s where s.code = p_species and s.starter;
    if exists (select 1 from public.park_pets p where p.student_id = v_me and p.species = v_sp) then
      raise exception '你已經有這隻了';
    end if;
  end if;
  if v_sp is null then raise exception '沒有這種桌寵'; end if;
  v_name := public.park_pet_name_ok(coalesce(nullif(btrim(p_name), ''), (select name from public.park_pet_species where code = v_sp)));
  insert into public.park_pets (student_id, species, name, active)
  values (v_me, v_sp, v_name, not exists (select 1 from public.park_pets p where p.student_id = v_me and p.active));
  return public.park_pet_state(v_me) || jsonb_build_object('adopted', v_sp);
end;
$$;

-- 換寵物：把寵物島上的一隻帶回小窩，原本小窩那隻回島上。
create or replace function public.park_pet_swap(p_pet bigint)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v public.park_pets; v_mood text;
begin
  v := public.park_pet_mine(v_me);
  if v.id = p_pet then raise exception '牠已經在小窩裡了'; end if;
  if not exists (select 1 from public.park_pets p where p.id = p_pet and p.student_id = v_me) then
    raise exception '找不到這隻寵物';
  end if;
  v_mood := public.park_pet_mood(v);
  if v_mood = 'asleep' then raise exception '%', v.name || '在睡覺，先叫醒牠、餵飽牠才能換'; end if;
  if v_mood = 'hungry' then raise exception '%', v.name || '肚子餓了，不肯走，先餵牠吃東西'; end if;
  if v_mood = 'angry' then raise exception '%', v.name || '還在生氣，先把牠照顧好才能換'; end if;
  update public.park_pets set active = false where id = v.id;
  -- 在島上自給自足：回到小窩時是吃飽的
  update public.park_pets set active = true, resting = false, fed_at = now(), sulky = false, patted_at = null, joy = 8, joy_at = now() where id = p_pet;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'swap');
end;
$$;

-- 休息屋：p_rest true＝進去休息（不在島上走動），false＝出來玩。照顧中的那隻要留在身邊。
-- 進出休息屋。照顧中的也能進（#154）：出來時把在裡面的時間從餓和心情扣回來（飼料、心情不會因為休息變差）
create or replace function public.park_pet_rest_one(v public.park_pets, p_rest boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_gap interval;
begin
  if coalesce(p_rest, false) then
    if not v.resting then update public.park_pets set resting = true, rested_at = now() where id = v.id; end if;
  elsif v.resting then
    v_gap := case when v.rested_at is null then interval '0' else now() - v.rested_at end;
    update public.park_pets
       set resting = false, rested_at = null,
           fed_at = case when v.active then least(now(), v.fed_at + v_gap) else v.fed_at end,
           joy_at = case when v.active then least(now(), v.joy_at + v_gap) else v.joy_at end
     where id = v.id;
  end if;
end;
$$;

create or replace function public.park_pet_rest(p_pet bigint, p_rest boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v public.park_pets;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into v from public.park_pets where id = p_pet and student_id = v_me;
  if v.id is null then raise exception '找不到這隻寵物'; end if;
  perform public.park_pet_rest_one(v, p_rest);
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'rest');
end;
$$;

-- 大家都去休息／大家都出來玩（#154）
create or replace function public.park_pet_rest_all(p_rest boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v public.park_pets;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  for v in select * from public.park_pets where student_id = v_me loop
    perform public.park_pet_rest_one(v, p_rest);
  end loop;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'rest');
end;
$$;

-- 餵食：一份飼料撐 6 小時（約一格多），點心撐 10 小時；肚子是滿的就不吃。
-- 飼料要隔 15 分鐘才能再餵（慢慢吃）；點心隨時都吃。吃東西心情也 +1（節日點心 +3）。
-- 照顧夥伴的時光幣（2026-11-25）：今天第一次餵、第一次摸、第一次陪玩各給一點（care_feed / care_pat / care_play），
-- 只進錢包、不算冒險值（park_coin_counts）。回傳 {coins, balance} 讓畫面跳「+3」。
create or replace function public.park_pet_care_coin(p_student uuid, p_what text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_got int := 0;
begin
  if to_regprocedure('public.park_coin_grant(uuid,text,integer,text,text)') is not null then
    v_got := public.park_coin_grant(p_student, 'care:' || (now() at time zone 'Asia/Taipei')::date || ':' || p_what,
                                    public.park_coin_rate('care_' || p_what), null, '照顧夥伴');
    return jsonb_build_object('coins', v_got, 'balance', public.park_coin_balance(p_student));
  end if;
  return jsonb_build_object('coins', 0);
end;
$$;

create or replace function public.park_pet_feed(p_item text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_student_id();
  v public.park_pets;
  v_i public.park_pet_items;
  v_mood text;
  v_left int;
begin
  v := public.park_pet_mine(v_me);
  v_mood := public.park_pet_mood(v);
  if v_mood = 'asleep' then raise exception '牠在睡覺，先點一下叫醒牠'; end if;
  select * into v_i from public.park_pet_items i where i.code = p_item;
  if v_i.code is null then raise exception '沒有這種食物'; end if;
  if v_i.kind = 'cook' then raise exception '這是烤點心或釣魚用的材料，不能直接吃'; end if;
  if v_i.kind = 'food' and now() - v.fed_at < interval '1 hour' then raise exception '牠吃得飽飽的，等一下再餵'; end if;
  if v_i.kind = 'food' and v.ate_at is not null and now() - v.ate_at < interval '15 minutes' then
    raise exception '牠還在消化，等一下再餵'; end if;
  update public.park_pet_inventory set qty = qty - 1
   where student_id = v_me and item = p_item and qty > 0
  returning qty into v_left;
  if v_left is null then raise exception '背包裡沒有了'; end if;
  -- fed_at＝「肚子空掉的時間往前推 24 小時」：吃一份就往後加幾小時，最多加到現在（滿）
  update public.park_pets
     set fed_at = least(now(), greatest(fed_at, now() - interval '1 day')
                               + case when v_i.kind = 'food' then interval '6 hours' else interval '10 hours' end),
         ate_at = case when v_i.kind = 'food' then now() else ate_at end, fed_any_at = now(), xp = xp + v_i.xp,
         sulky = (v_mood = 'angry'),       -- 餓到生氣：吃飽了還在鬧脾氣
         buff = coalesce(v_i.buff, buff),  -- 烤好的點心：2 小時的能力（裝飾 3、豪華 4）
         buff_until = case when v_i.buff is not null then now() + make_interval(hours => v_i.buff_hours) else buff_until end
   where id = v.id;
  perform public.park_pet_add_joy(v.id, case when p_item in ('pumpkin-pie', 'candy', 'bat-cookie') then 3
                                             when v_i.buff = 'happy' then 8 else 1 end);
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'feed', 'was', v_mood, 'xp', v_i.xp)
         || public.park_pet_care_coin(v_me, 'feed');
end;
$$;

-- 摸摸：睡著的叫醒（醒來是餓的）；鬧脾氣的哄好；平常心情 +2（3 分鐘內一直摸不再加），一天長一次經驗
create or replace function public.park_pet_pat()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_student_id();
  v public.park_pets;
  v_mood text;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_xp int := 0;
  v_tired boolean := false;
  v_coin jsonb := '{}';
begin
  v := public.park_pet_mine(v_me);
  v_mood := public.park_pet_mood(v);
  if v_mood = 'asleep' then
    update public.park_pets set fed_at = now() - interval '1 day', sulky = false where id = v.id;
  elsif v_mood in ('angry', 'hungry') and not v.sulky then
    null;   -- 餓的時候不給摸，要先餵
  else
    if v.pat_xp_on is distinct from v_today then v_xp := 1; end if;
    if v.patted_at is null or now() - v.patted_at >= interval '3 minutes' then
      perform public.park_pet_add_joy(v.id, 2);
    else v_tired := true;
    end if;
    update public.park_pets
       set patted_at = now(), sulky = false, xp = xp + v_xp, pat_xp_on = v_today
     where id = v.id;
    v_coin := public.park_pet_care_coin(v_me, 'pat');
  end if;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'pat', 'was', v_mood, 'xp', v_xp, 'tired', v_tired) || v_coin;
end;
$$;

-- 一起玩：p_kind = 'wish'（完成牠的願望：心情 +4，一天前 3 次各長 1 點經驗）／'ball'（丟球：心情 +2）
-- 1 分鐘內連續玩不再加（畫面上的願望、丟球不會那麼快，擋的是連點）
create or replace function public.park_pet_play(p_kind text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_me uuid := public.current_student_id();
  v public.park_pets;
  v_mood text;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_xp int := 0;
  v_n int;
begin
  if p_kind not in ('wish', 'ball') then raise exception '不知道要玩什麼'; end if;
  v := public.park_pet_mine(v_me);
  v_mood := public.park_pet_mood(v);
  if v_mood in ('asleep', 'hungry', 'angry') then raise exception '牠現在不想玩，先照顧好牠'; end if;
  if v.played_at is null or now() - v.played_at >= interval '1 minute' then
    perform public.park_pet_add_joy(v.id, case p_kind when 'wish' then 4 else 2 end);
  end if;
  v_n := case when v.play_day = v_today then v.play_n else 0 end;
  if p_kind = 'wish' and v_n < 3 then v_xp := 1; v_n := v_n + 1; end if;
  update public.park_pets set played_at = now(), play_day = v_today, play_n = v_n, xp = xp + v_xp where id = v.id;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'play', 'was', v_mood, 'xp', v_xp)
         || public.park_pet_care_coin(v_me, 'play');
end;
$$;

-- 改名：p_pet 給哪一隻就改哪一隻（自己的才行）；沒給＝照顧中那隻（舊版前端）。2026-11-12 問題回報 #61
drop function if exists public.park_pet_rename(text);
create or replace function public.park_pet_rename(p_name text, p_pet bigint default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_name text;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  v_name := public.park_pet_name_ok(p_name);
  if p_pet is null then
    update public.park_pets set name = v_name where student_id = v_me and active;
  else
    update public.park_pets set name = v_name where student_id = v_me and id = p_pet;
  end if;
  if not found then raise exception '找不到這隻夥伴'; end if;
  return public.park_pet_state(v_me);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5b. 寵物島 C 期小遊戲（2026-11-06 Chuck 開工；不限次數，但獎勵有上限）
-- -----------------------------------------------------------------------------
-- 小遊戲紀錄：擋 1.5 秒內連點，回傳今天這一筆
create or replace function public.park_pet_game_tick(p_student uuid, p_game text)
returns public.park_pet_game_log language plpgsql security definer set search_path = public, pg_temp as $$
declare v_day date := (now() at time zone 'Asia/Taipei')::date; v public.park_pet_game_log;
begin
  select * into v from public.park_pet_game_log where student_id = p_student and game = p_game and day = v_day for update;
  if v.student_id is not null and v.last_at > now() - interval '1.5 seconds' then raise exception '慢慢來，等一下再試'; end if;
  insert into public.park_pet_game_log as g (student_id, game, day, n, last_at) values (p_student, p_game, v_day, 1, now())
  on conflict (student_id, game, day) do update set n = g.n + 1, last_at = now()
  returning * into v;
  return v;
end;
$$;

create or replace function public.park_pet_give(p_student uuid, p_item text, p_qty int)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.park_pet_inventory as v (student_id, item, qty) values (p_student, p_item, p_qty)
  on conflict (student_id, item) do update set qty = v.qty + excluded.qty;
$$;

-- 釣魚：p_size 0 沒釣到、1 小、2 中、3 大（連續釣到越來越大，畫面算）。
-- 晚上（18:00～06:00）有石虎、釣到中大魚時有機會變成夜光魚；大魚 +2 幣、中魚 +1 幣，一天最多 fish_daily 幣（2026-11-25 10 → 20）。
create or replace function public.park_pet_fish(p_size int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v public.park_pet_game_log; v_item text; v_coin int := 0; v_got int := 0;
        v_h int := extract(hour from now() at time zone 'Asia/Taipei');
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  if p_size is null or p_size not between 0 and 3 then raise exception '沒有這種魚'; end if;
  v := public.park_pet_game_tick(v_me, 'fish');
  if p_size > 0 then
    v_item := case p_size when 1 then 'fish-s' when 2 then 'fish-m' else 'fish-l' end;
    if p_size >= 2 and (v_h >= 18 or v_h < 6) and random() < .4
       and exists (select 1 from public.park_pets p where p.student_id = v_me and p.species = 'leopard-cat') then
      v_item := 'fish-night';
    end if;
    perform public.park_pet_give(v_me, v_item, 1);
    v_coin := least(case p_size when 3 then 2 when 2 then 1 else 0 end, greatest(0, coalesce(nullif(public.park_coin_rate('fish_daily'), 0), 10) - v.coins));
    if v_coin > 0 then
      v_got := public.park_coin_grant(v_me, 'fish:' || v.day || ':' || v.n, v_coin, null, '寵物島釣魚');
      update public.park_pet_game_log set coins = coins + v_got where student_id = v_me and game = 'fish' and day = v.day;
    end if;
  end if;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'fish', 'item', v_item, 'coins', v_got);
end;
$$;

-- 用一個魚餌（食材攤買）：畫面記著接下來 5 條從中魚開始算
create or replace function public.park_pet_bait()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  update public.park_pet_inventory set qty = qty - 1 where student_id = v_me and item = 'cook-bait' and qty > 0;
  if not found then raise exception '背包裡沒有魚餌了，可以去商店的食材攤買'; end if;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'bait', 'bait', 5);
end;
$$;

-- 收成：熟了（grow 3）才能收；3 顆果子，有黑熊多 1 顆、有臺灣獼猴再多 1 顆，有黃金鼠多撿 1 份葵花子
create or replace function public.park_pet_reap(p_student uuid, p_tree text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int := 3; v_seed int := 0;
begin
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'bear') then v_n := v_n + 1; end if;
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'macaque') then v_n := v_n + 1; end if;
  if exists (select 1 from public.park_pets p where p.student_id = p_student and p.species = 'hamster') then v_seed := 1; end if;
  update public.park_pet_trees set grow = 0, harvests = harvests + 1 where student_id = p_student and tree = p_tree and grow = 3;
  if not found then raise exception '還沒結果喔，再澆幾天水'; end if;
  perform public.park_pet_give(p_student, 'fruit-' || p_tree, v_n);
  if v_seed > 0 then perform public.park_pet_give(p_student, 'seeds', v_seed); end if;
  return jsonb_build_object('fruit', 'fruit-' || p_tree, 'n', v_n, 'seeds', v_seed);
end;
$$;

-- 澆果樹：島上要擺著這棵樹；每棵一天澆一次，澆 3 天就熟。
-- 小獨角獸：每天第一次澆水多長一階；小蟻公主：熟了自動收成。p_fert：加一份肥料（食材攤買）多長一階。
drop function if exists public.park_pet_water(text);
create or replace function public.park_pet_water(p_tree text, p_fert boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_day date := (now() at time zone 'Asia/Taipei')::date;
        t public.park_pet_trees; v_add int := 1; v_magic boolean := false; v_reap jsonb;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  if p_tree not in ('orange', 'apple', 'mango') then raise exception '沒有這種果樹'; end if;
  if not exists (select 1 from public.park_isle i, jsonb_array_elements(coalesce(i.layout -> 'items', '[]'::jsonb)) e
                  where i.student_id = v_me and e ->> 0 = 'tree-' || p_tree) then
    raise exception '先把果樹種在島上'; end if;
  perform public.park_pet_game_tick(v_me, 'water');
  insert into public.park_pet_trees (student_id, tree) values (v_me, p_tree) on conflict do nothing;
  select * into t from public.park_pet_trees where student_id = v_me and tree = p_tree for update;
  if t.grow >= 3 then raise exception '果子熟了，先收成吧'; end if;
  if t.last_water = v_day then raise exception '今天喝飽了，明天再來澆'; end if;
  if exists (select 1 from public.park_pets p where p.student_id = v_me and p.species = 'unicorn')
     and not exists (select 1 from public.park_pet_skill_log l where l.student_id = v_me and l.skill = 'unicorn' and l.day = v_day) then
    v_add := 2; v_magic := true;
    insert into public.park_pet_skill_log (student_id, skill, day, item) values (v_me, 'unicorn', v_day, p_tree);
  end if;
  if p_fert then
    update public.park_pet_inventory set qty = qty - 1 where student_id = v_me and item = 'cook-fert' and qty > 0;
    if not found then raise exception '背包裡沒有肥料了，可以去商店的食材攤買'; end if;
    v_add := v_add + 1;
  end if;
  update public.park_pet_trees set grow = least(3, grow + v_add), last_water = v_day
   where student_id = v_me and tree = p_tree returning * into t;
  if t.grow = 3 and exists (select 1 from public.park_pets p where p.student_id = v_me and p.species = 'ant-princess') then
    v_reap := public.park_pet_reap(v_me, p_tree);
  end if;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'water', 'tree', p_tree, 'grow', t.grow, 'magic', v_magic, 'fert', p_fert, 'reap', v_reap);
end;
$$;

create or replace function public.park_pet_harvest(p_tree text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_reap jsonb;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  v_reap := public.park_pet_reap(v_me, p_tree);
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'harvest', 'reap', v_reap);
end;
$$;

-- 烤點心：照食譜用兩樣材料，顧火候顧得好出兩個、不好出一個（不會烤失敗）。
-- p_deco：烤好後有幫它裝飾（-deco，效果多 1 小時）；p_top：裝飾時加的配料（食材攤買，-gold，效果多 2 小時）
-- 材料照 park_pet_recipes（時光食譜要先解鎖）；第一次做的食譜記進 park_pet_baked（回傳 first），一批都做過蓋勳章（回傳 medal＝勳章代碼）
drop function if exists public.park_pet_bake(text, boolean);
create or replace function public.park_pet_bake(p_recipe text, p_good boolean, p_deco boolean default false, p_top text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_need text[]; v_k text; v_left int; v_n int := case when p_good then 2 else 1 end;
        v_item text := p_recipe; v_new boolean; v_medal boolean; v_unlock text; v_chef boolean;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select r.need, r.unlock into v_need, v_unlock from public.park_pet_recipes r where r.code = p_recipe;
  if v_need is null then raise exception '沒有這個食譜'; end if;
  if not public.park_pet_recipe_open(v_me, v_unlock) then raise exception '這道時光食譜還沒解鎖'; end if;
  if not exists (select 1 from public.park_isle i, jsonb_array_elements(coalesce(i.layout -> 'items', '[]'::jsonb)) e
                  where i.student_id = v_me and e ->> 0 = 'oven') then
    raise exception '先把烤點心爐擺到島上'; end if;
  perform public.park_pet_game_tick(v_me, 'bake');
  foreach v_k in array (select array_agg(distinct x) from unnest(v_need) x) loop
    update public.park_pet_inventory set qty = qty - (select count(*) from unnest(v_need) y where y = v_k)
     where student_id = v_me and item = v_k and qty >= (select count(*) from unnest(v_need) y where y = v_k)
    returning qty into v_left;
    if v_left is null then raise exception '材料不夠，再去收成或釣魚'; end if;
  end loop;
  if p_top is not null then
    if not coalesce(p_deco, false) then raise exception '配料要在裝飾的時候加'; end if;
    if p_top not in ('cook-honey', 'cook-cream', 'cook-choco') then raise exception '沒有這種配料'; end if;
    update public.park_pet_inventory set qty = qty - 1 where student_id = v_me and item = p_top and qty > 0;
    if not found then raise exception '背包裡沒有這種配料了'; end if;
    v_item := p_recipe || '-gold';
  elsif coalesce(p_deco, false) then
    v_item := p_recipe || '-deco';
  end if;
  perform public.park_pet_give(v_me, v_item, v_n);
  insert into public.park_pet_baked as b (student_id, recipe) values (v_me, p_recipe)
  on conflict (student_id, recipe) do update set n = b.n + 1
  returning (xmax = 0) into v_new;
  -- 第一批 11 道都做過＝小烘焙師；時光食譜 7 道都做過＝時光小廚師（護照「樂園活動」頁）
  if v_new and (select count(*) from public.park_pet_baked b join public.park_pet_recipes r on r.code = b.recipe
                 where b.student_id = v_me and (r.unlock is null) = (v_unlock is null))
             >= (select count(*) from public.park_pet_recipes r where (r.unlock is null) = (v_unlock is null)) then
    insert into public.park_student_stamps (student_id, facility, stamp)
    values (v_me, 'events', case when v_unlock is null then 'pet-baker' else 'pet-timechef' end)
    on conflict do nothing returning true into v_medal;
  end if;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'bake', 'item', v_item, 'n', v_n,
    'first', coalesce(v_new, false), 'medal', case when coalesce(v_medal, false) then case when v_unlock is null then 'pet-baker' else 'pet-timechef' end end);
end;
$$;

-- 小烘焙師勳章：放在「樂園活動」頁（設施 events，park_board.sql／park_snow.sql 也會建；這裡只補沒有的時候）
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('events', 'village', '樂園活動', 'open', '雪橇峰、寵物運動會、大聖誕樹等活動的勳章（不是地圖上的遊戲，老師不用開放）。', 20)
on conflict (code) do nothing;
insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('events', 'pet-baker', '小烘焙師', '在寵物島的烤點心爐，把食譜書上的 11 道點心都做過一次', 'img/stamp/event-pet-baker.webp', 30, 'collect', 'gold'),
  ('events', 'pet-timechef', '時光小廚師', '把食譜書「時光食譜」那一頁的 7 道點心都做過一次', 'img/stamp/event-pet-timechef.webp', 31, 'collect', 'rainbow')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- 食材攤收購（2026-11-25）：小遊戲拿到的魚、果子、烤點心可以賣一個換時光幣，一天最多 sell_daily 枚。
-- 只進錢包、不算冒險值（park_coin_counts）。商店買的點心、每天的飼料不收。
create or replace function public.park_pet_sell_price(p_item text)
returns int language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_item = 'fish-s' then 1 when p_item = 'fish-m' then 2 when p_item = 'fish-l' then 3 when p_item = 'fish-night' then 4
    when p_item like 'fruit-%' then 2
    when p_item ~ '^bake-[a-z]+-gold$' then 8 when p_item ~ '^bake-[a-z]+-deco$' then 6 when p_item ~ '^bake-[a-z]+$' then 5
  end;
$$;
create or replace function public.park_pet_sell(p_item text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_price int := public.park_pet_sell_price(p_item);
        v_left int; v public.park_pet_game_log; v_got int;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  if v_price is null then raise exception '食材攤不收這個'; end if;
  v_left := public.park_pet_sell_left(v_me);
  if v_left <= 0 then raise exception '食材攤今天收夠了，明天再來賣'; end if;
  update public.park_pet_inventory set qty = qty - 1 where student_id = v_me and item = p_item and qty > 0;
  if not found then raise exception '背包裡沒有了'; end if;
  insert into public.park_pet_game_log as g (student_id, game, day, n, last_at)
  values (v_me, 'sell', (now() at time zone 'Asia/Taipei')::date, 1, now())
  on conflict (student_id, game, day) do update set n = g.n + 1, last_at = now()
  returning * into v;
  v_got := public.park_coin_grant(v_me, 'sell:' || v.day || ':' || v.n, least(v_price, v_left), null, '食材攤收購');
  update public.park_pet_game_log set coins = coins + v_got where student_id = v_me and game = 'sell' and day = v.day;
  return public.park_pet_state(v_me) || jsonb_build_object('did', 'sell', 'item', p_item, 'coins', v_got,
                                                           'balance', public.park_coin_balance(v_me));
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. 給老師後台叫的：上課時間桌寵休息
-- -----------------------------------------------------------------------------
create or replace function public.park_pet_class_quiet(p_code text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if not public.is_teacher_of(v_code) then raise exception '這不是你的班'; end if;
  return coalesce((select s.pet_quiet from public.park_class_settings s where s.class_code = v_code), false);
end;
$$;

create or replace function public.park_pet_set_class_quiet(p_code text, p_quiet boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if not public.is_teacher_of(v_code) then raise exception '這不是你的班'; end if;
  insert into public.park_class_settings as s (class_code, pet_quiet) values (v_code, coalesce(p_quiet, false))
  on conflict (class_code) do update set pet_quiet = excluded.pet_quiet, updated_at = now();
  return coalesce(p_quiet, false);
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. 權限
-- -----------------------------------------------------------------------------
revoke all on function
  public.park_pet_stage(int), public.park_pet_quiet(uuid, timestamptz),
  public.park_pet_mood(public.park_pets, timestamptz), public.park_pet_json(public.park_pets),
  public.park_pet_joy_now(public.park_pets, timestamptz), public.park_pet_add_joy(bigint, int), public.park_pet_play(text),
  public.park_pet_grant(uuid), public.park_pet_state(uuid, jsonb), public.park_pet_name_ok(text),
  public.park_pet_mine(uuid), public.park_pet_me(), public.park_pet_adopt(text, text),
  public.park_pet_slots(uuid), public.park_pet_swap(bigint), public.park_pet_rest(bigint, boolean), public.park_pet_rest_all(boolean), public.park_pet_rest_one(public.park_pets, boolean),
  public.park_pet_feed(text), public.park_pet_pat(), public.park_pet_rename(text, bigint),
  public.park_pet_class_quiet(text), public.park_pet_set_class_quiet(text, boolean),
  public.park_pet_bowl_eat(uuid), public.park_pet_bowl_fill(),
  public.park_pet_egg_give(uuid, text, text), public.park_pet_egg_check(uuid), public.park_pet_hatch(uuid),
  public.park_pet_game_tick(uuid, text), public.park_pet_give(uuid, text, int), public.park_pet_reap(uuid, text),
  public.park_pet_fish(int), public.park_pet_water(text, boolean), public.park_pet_harvest(text),
  public.park_pet_bake(text, boolean, boolean, text), public.park_pet_bait(),
  public.park_pet_care_coin(uuid, text), public.park_pet_sell_left(uuid), public.park_pet_sell(text)
  from public, anon, authenticated;
grant execute on function
  public.park_pet_me(), public.park_pet_adopt(text, text), public.park_pet_feed(text), public.park_pet_swap(bigint),
  public.park_pet_rest(bigint, boolean), public.park_pet_rest_all(boolean), public.park_pet_fish(int), public.park_pet_water(text, boolean), public.park_pet_harvest(text),
  public.park_pet_bake(text, boolean, boolean, text), public.park_pet_bait(), public.park_pet_sell(text), public.park_pet_pat(), public.park_pet_play(text), public.park_pet_rename(text, bigint),
  public.park_pet_class_quiet(text), public.park_pet_set_class_quiet(text, boolean), public.park_pet_bowl_fill()
  to authenticated;
