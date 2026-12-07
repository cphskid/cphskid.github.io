-- =============================================================================
-- 時空冒險樂園：時光幣、每日任務、商店
--
-- 原則（規劃書「樂園商店、時光幣與社交規劃」，2026-10-04 Chuck 定案）：
--   錢只有一個出口：時光幣只由樂園發。遊戲只把進度存好（例如島嶼開拓者的 island_saves），
--   金額由這裡的費率表（park_coin_rates）和各設施登記的 <前綴>_coin_sources(學生) 決定。
--   伺服器記一本帳（park_coin_ledger），每筆有唯一的來源編號（學生＋來源），重送不會重複入帳；
--   前端改不了金額。守護異世界自己的銅幣不動、不合併。
--
--   島嶼開拓者：每一步依輕、中、重給 5／10／20，整章通關 30，每顆星 10；
--     重玩整章遞減：二刷給整章獎勵的一半、三刷四分之一、四刷起不給；看到新結局另給 30。
--     費率、各步的輕中重之後用全體通關時間中位數校正（改表就好，不用改程式）。
--   守護異世界：每蓋到一個樂園護照章給 20。
--   每日任務：每天 3 個（週末 4 個），各 10（2026-11-25 從 5 調上來），全做完再加 10；做到了自動入帳。
--   時光動物祕境：每關第一次過關 50（終章 100）、第二次 20、彩蛋 10。
--   本週冒險值＝這週新賺到的時光幣（不是餘額），週一（臺灣時間）重置；花掉也不會掉。
--
-- 商店四類：主角（換裝間的衣飾，價錢在 park_wear_items）、寵物（點心）、傢俱（寵物島）、本月限定。
--   寵物不賣（去認養島）；頭像、頭像框、勳章不賣；活動套裝之後用活動糖果換，不用時光幣。
--
-- 一樣只「加表、加函式」，守護異世界的東西一個都不動。
--
-- 怎麼套：Supabase 後台 → SQL Editor → 整份貼上 → Run。可以重複執行。
-- 順序：… → park_passport.sql → park_pet.sql → park_traveller.sql → 這份 → 各遊戲 SQL（島嶼開拓者
--       的 island_pioneer.sql 會登記自己的 island_coin_sources）。
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. 表
-- -----------------------------------------------------------------------------

-- 設施多一欄：「這個學生在我這裡該拿到哪些時光幣」的函式，形狀固定
--   <前綴>_coin_sources(uuid) returns table (source text, amount int, note text)
alter table public.park_facilities add column if not exists coins_fn text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'park_facilities_coins_fn_check') then
    alter table public.park_facilities add constraint park_facilities_coins_fn_check
      check (coins_fn ~ '^[a-z][a-z0-9_]*_coin_sources$');
  end if;
end $$;

-- 費率表：之後校正改這裡就好
create table if not exists public.park_coin_rates (
  code   text primary key check (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  amount int  not null check (amount >= 0),
  note   text not null default ''
);

-- 帳本：入帳是正的、花錢是負的。source 同一個學生不會重複。
create table if not exists public.park_coin_ledger (
  id         bigint generated always as identity primary key,
  student_id uuid not null references public.students(id) on delete cascade,
  source     text not null check (length(source) between 3 and 120),
  amount     int  not null check (amount <> 0),
  facility   text,                                   -- 從哪個設施來（每日任務、商店是 null）
  note       text not null default '',               -- 給小朋友看的一句話
  seen       boolean not null default false,         -- 樂園跳過「賺到了」的通知了沒
  created_at timestamptz not null default now(),
  unique (student_id, source)
);
create index if not exists park_coin_ledger_week on public.park_coin_ledger (student_id, created_at);

-- 每日任務：每個學生每天一筆（臺灣時間的日期）
create table if not exists public.park_daily (
  student_id uuid not null references public.students(id) on delete cascade,
  day        date not null,
  tasks      text[] not null,
  claimed    text[] not null default '{}',
  primary key (student_id, day)
);

-- 商店（主角的衣飾直接用 park_wear_items 的價錢，不在這張表）
--   cat：pet 寵物點心（ref＝park_pet_items 的 code，可以一直買）／furn 寵物島傢俱（ref＝傢俱 id，買一次）
--        theme 寵物島的風格（ref＝'theme-<code>'，買一次，也記在 park_student_furniture；上架在 park_isle.sql）
--        frame 頭像框（ref＝park_rewards 的 code，買一次，記在 park_student_rewards）
--   months：本月限定，只在那幾個月上架（1～12，null＝常駐）
create table if not exists public.park_shop_items (
  code   text primary key check (code ~ '^[a-z][a-z0-9-]{1,30}$'),
  cat    text not null check (cat in ('pet', 'furn')),
  ref    text not null,
  name   text not null,
  art    text not null,
  blurb  text not null default '',
  price  int  not null check (price > 0),
  months smallint[],
  active boolean not null default true,
  sort   int  not null default 0
);
alter table public.park_shop_items drop constraint if exists park_shop_items_cat_check;
alter table public.park_shop_items add constraint park_shop_items_cat_check check (cat in ('pet', 'furn', 'frame', 'theme'));
-- 活動商品（2026-11-19 聖誕）：sale_from 之前先預告（看得到、不能買），sale_to 之後下架；畫面放「活動」分頁（cat 'event'）
alter table public.park_shop_items add column if not exists sale_from date;
alter table public.park_shop_items add column if not exists sale_to date;
-- 聖誕活動的雪花結晶（park_snow.sql）：snow_price＝也能用雪花換，snow_only＝只能用雪花換
alter table public.park_shop_items add column if not exists snow_price int;
alter table public.park_shop_items add column if not exists snow_only boolean not null default false;

-- 買到的傢俱（點心直接放進桌寵背包）
-- 商店退貨紀錄（2026-12-02 問題回報 #115）：買後 24 小時內、沒在用的可以退，全額退回，每天最多退 1 次（臺灣日期）
create table if not exists public.park_shop_refunds (
  student_id  uuid not null references public.students(id) on delete cascade,
  source      text not null,                     -- 退掉的那筆購買（park_coin_ledger.source）
  name        text not null,
  price       int  not null,
  day         date not null,
  refunded_at timestamptz not null default now(),
  primary key (student_id, source)
);
alter table public.park_shop_refunds enable row level security;
revoke all on public.park_shop_refunds from anon, authenticated;

create table if not exists public.park_student_furniture (
  student_id uuid not null references public.students(id) on delete cascade,
  item       text not null,
  got_at     timestamptz not null default now(),
  primary key (student_id, item)
);

-- -----------------------------------------------------------------------------
-- 2. 初始資料（重跑會更新數值，不會多出東西）
-- -----------------------------------------------------------------------------
insert into public.park_coin_rates (code, amount, note) values
  ('light',          5,  '輕：開場、結尾、撥雲找地點、不會失敗的對話（2 分以內）'),
  ('medium',         10, '中：一個機制的小謎題（3～5 分）'),
  ('heavy',          20, '重：每章倒數第二步的大難題（6 分以上）'),
  ('chapter',        30, '整章通關（回到現在那一刻）'),
  ('star',           10, '每顆星（一章最多 3 顆）'),
  ('ending',         30, '重玩時看到新的結局'),
  ('challenge',      10, '⭐⭐⭐再挑戰第一次過關'),
  ('guardian_stamp', 20, '守護異世界每蓋到一個樂園護照章'),
  ('daily',          10, '每日任務一個（2026-11-25 從 5 調成 10）'),
  ('daily_all',      10, '每日任務當天全做完'),
  ('daily_week',     30, '一週有 5 天每日任務全做完')
on conflict (code) do update set note = excluded.note;   -- 金額校正過就不蓋回去

-- 2026-11-25「讓時光幣更容易賺」（Chuck 選 A+B+C）：
--   每日任務一個 5 → 10。只在第一次套這一版時調（那時還沒有 animal_clear 這一列），之後重跑不會蓋掉校正過的金額。
update public.park_coin_rates set amount = 10
 where code = 'daily' and amount = 5
   and not exists (select 1 from public.park_coin_rates where code = 'animal_clear');
--   A 時光動物祕境過關發幣；C 寵物島：釣魚上限、照顧夥伴、食材攤收購
--   照顧夥伴（care:）、食材攤收購（sell:）、商店退貨（refund:）只進錢包，不算本週冒險值（park_coin_counts）
insert into public.park_coin_rates (code, amount, note) values
  ('animal_clear',  50,  '時光動物祕境：每一關第一次過關'),
  ('animal_finale', 100, '時光動物祕境：終章第一次過關'),
  ('animal_again',  20,  '時光動物祕境：同一關第二次過關（第三次起不給）'),
  ('animal_egg',    10,  '時光動物祕境：每找到一顆彩蛋'),
  ('fish_daily',    20,  '寵物島釣魚：一天最多賺幾枚'),
  ('care_feed',     3,   '寵物島：今天第一次餵夥伴'),
  ('care_pat',      3,   '寵物島：今天第一次摸摸夥伴'),
  ('care_play',     4,   '寵物島：今天第一次陪夥伴玩（願望或丟球）'),
  ('sell_daily',    30,  '寵物島食材攤：一天最多收購幾枚')
on conflict (code) do update set note = excluded.note;

insert into public.park_pet_items (code, kind, name, icon, xp, facility, sort) values
  ('apple',   'special', '蘋果片',   '🍎', 2, null, 10),
  ('carrot',  'special', '紅蘿蔔',   '🥕', 2, null, 11),
  ('seeds',   'special', '葵花子',   '🌻', 2, null, 12),
  ('biscuit', 'special', '骨頭餅乾', '🦴', 3, null, 13),
  ('fish',    'special', '小魚乾',   '🐟', 3, null, 14),
  ('mooncake','special', '迷你月餅', '🥮', 4, null, 15),
  ('pumpkin-pie','special', '南瓜派',   '🥧', 4, null, 16),
  ('candy',      'special', '彩色糖果', '🍬', 3, null, 17),
  ('bat-cookie', 'special', '蝙蝠餅乾', '🦇', 4, null, 18)
on conflict (code) do update
  set kind = excluded.kind, name = excluded.name, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort;

insert into public.park_shop_items (code, cat, ref, name, art, blurb, price, months, sort) values
  ('pet-apple',    'pet',  'apple',     '蘋果片',   'img/pet/food/apple.webp',    '脆脆甜甜，大家都愛', 30, null, 1),
  ('pet-carrot',   'pet',  'carrot',    '紅蘿蔔',   'img/pet/food/carrot.webp',   '兔子和黃金鼠的最愛', 30, null, 2),
  ('pet-seeds',    'pet',  'seeds',     '葵花子',   'img/pet/food/seeds.webp',    '一顆一顆慢慢嗑', 30, null, 3),
  ('pet-biscuit',  'pet',  'biscuit',   '骨頭餅乾', 'img/pet/food/biscuit.webp',  '小狗看到會轉圈圈', 50, null, 4),
  ('pet-fish',     'pet',  'fish',      '小魚乾',   'img/pet/food/fish.webp',     '小貓看到會喵喵叫', 50, null, 5),
  ('furn-scratcher','furn','scratcher', '貓抓板',   'img/pet/furniture/scratcher.webp', '抓抓磨爪子，還能爬上去', 120, null, 10),
  ('furn-sandbox', 'furn', 'sandbox',   '小沙坑',   'img/pet/furniture/sandbox.webp',   '挖挖挖，看能挖到什麼', 150, null, 11),
  ('furn-trampoline','furn','trampoline','彈跳床',  'img/pet/furniture/trampoline.webp','跳得比雲還高', 180, null, 12),
  ('furn-hammock', 'furn', 'hammock',   '吊床',     'img/pet/furniture/hammock.webp',   '在樹下搖啊搖，睡個午覺', 200, null, 13),
  ('pet-mooncake', 'pet',  'mooncake',  '迷你月餅', 'img/pet/food/mooncake.webp', '中秋限定，咬一口有蛋黃', 60, '{9}', 20),
  ('furn-rabbit-lamp','furn','rabbit-lamp','兔子燈', 'img/pet/furniture/rabbit-lamp.webp', '中秋限定，晚上會亮', 250, '{9}', 21),
  -- 萬聖節（10 月）：點心吃了心情多 +2（park_pet.sql 的 park_pet_feed）
  ('pet-pumpkin-pie', 'pet', 'pumpkin-pie', '南瓜派',   'img/pet/food/pumpkin-pie.webp', '萬聖限定，吃了心情特別好', 50, '{10}', 1430),
  ('pet-candy',       'pet', 'candy',       '彩色糖果', 'img/pet/food/candy.webp',       '不給糖就搗蛋！吃了心情特別好', 40, '{10}', 1431),
  ('pet-bat-cookie',  'pet', 'bat-cookie',  '蝙蝠餅乾', 'img/pet/food/bat-cookie.webp',  '萬聖限定，吃了心情特別好', 50, '{10}', 1432),
  ('furn-pumpkin-lamp','furn','pumpkin-lamp','南瓜燈',   'img/pet/furniture/pumpkin-lamp.webp', '笑咪咪的南瓜，晚上會亮', 150, '{10}', 1433),
  ('furn-ghost-house', 'furn','ghost-house', '小鬼屋',   'img/pet/furniture/ghost-house.webp',  '寵物最愛躲進去嚇你一跳', 250, '{10}', 1434),
  ('furn-candy-bucket','furn','candy-bucket','糖果桶',   'img/pet/furniture/candy-bucket.webp', '滿滿的糖，寵物會去翻', 180, '{10}', 1435),
  ('furn-web-swing',   'furn','web-swing',   '蜘蛛網鞦韆','img/pet/furniture/web-swing.webp',  '小蜘蛛陪你一起盪', 220, '{10}', 1436),
  ('frame-pumpkin',  'frame', 'pumpkin',  '南瓜框',     '',  '頭像框，買了在護照換上', 100, '{10}', 1437),
  ('frame-batnight', 'frame', 'batnight', '月夜蝙蝠框', '', '頭像框，買了在護照換上', 100, '{10}', 1438)
on conflict (code) do update
  set cat = excluded.cat, ref = excluded.ref, name = excluded.name, art = excluded.art, blurb = excluded.blurb,
      price = excluded.price, months = excluded.months, sort = excluded.sort;

-- -----------------------------------------------------------------------------
-- 3. 讀取規則：費率、商品大家都看得到；帳本、任務、傢俱只有本人看得到。寫入一律走函式。
-- -----------------------------------------------------------------------------
alter table public.park_coin_rates        enable row level security;
alter table public.park_coin_ledger       enable row level security;
alter table public.park_daily             enable row level security;
alter table public.park_shop_items        enable row level security;
alter table public.park_student_furniture enable row level security;

revoke all on public.park_coin_rates, public.park_coin_ledger, public.park_daily,
              public.park_shop_items, public.park_student_furniture from anon, authenticated;
grant select on public.park_coin_rates, public.park_shop_items to anon, authenticated;
grant select on public.park_coin_ledger, public.park_daily, public.park_student_furniture to authenticated;

drop policy if exists park_coin_rates_read on public.park_coin_rates;
create policy park_coin_rates_read on public.park_coin_rates for select to anon, authenticated using (true);
drop policy if exists park_shop_items_read on public.park_shop_items;
create policy park_shop_items_read on public.park_shop_items for select to anon, authenticated using (true);
drop policy if exists park_coin_ledger_read on public.park_coin_ledger;
create policy park_coin_ledger_read on public.park_coin_ledger for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists park_daily_read on public.park_daily;
create policy park_daily_read on public.park_daily for select to authenticated
  using (student_id = public.current_student_id());
drop policy if exists park_student_furniture_read on public.park_student_furniture;
create policy park_student_furniture_read on public.park_student_furniture for select to authenticated
  using (student_id = public.current_student_id());

-- -----------------------------------------------------------------------------
-- 4. 小幫手（不開給人直接叫）
-- -----------------------------------------------------------------------------

create or replace function public.park_coin_rate(p_code text)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select amount from public.park_coin_rates where code = p_code), 0);
$$;

-- 臺灣時間的今天、這週一 0 點
create or replace function public.park_today()
returns date language sql stable set search_path = public, pg_temp as $$
  select (now() at time zone 'Asia/Taipei')::date;
$$;
create or replace function public.park_week_start()
returns timestamptz language sql stable set search_path = public, pg_temp as $$
  select (date_trunc('week', now() at time zone 'Asia/Taipei')) at time zone 'Asia/Taipei';
$$;

create or replace function public.park_coin_balance(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_coin_ledger where student_id = p_student;
$$;

-- 哪些入帳算冒險值：寵物島照顧夥伴（care:）、食材攤收購（sell:）只進錢包，不算（2026-11-25）
create or replace function public.park_coin_counts(p_source text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_source !~ '^(care|sell|refund|snow-convert):';   -- refund：商店退貨退回來的錢（2026-12-02）；snow-convert：聖誕活動結束雪花換幣（2026-12-04）
$$;

-- 本週冒險值：這週新賺到的（花掉的不扣）
create or replace function public.park_coin_week(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_coin_ledger
   where student_id = p_student and amount > 0 and created_at >= public.park_week_start()
     and public.park_coin_counts(source);
$$;

-- 入帳：同一個來源只算一次。回傳這次真的入帳的金額（重複的回 0）。
create or replace function public.park_coin_grant(p_student uuid, p_source text, p_amount int, p_facility text, p_note text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if p_student is null or coalesce(p_amount, 0) <= 0 then return 0; end if;
  insert into public.park_coin_ledger (student_id, source, amount, facility, note)
  values (p_student, p_source, p_amount, p_facility, coalesce(p_note, ''))
  on conflict (student_id, source) do nothing;
  get diagnostics v_n = row_count;
  return case when v_n > 0 then p_amount else 0 end;
end;
$$;

-- 守護異世界：每個樂園護照章 20（勳章類的不算，只有過關章）
create or replace function public.guardian_coin_sources(p_student uuid)
returns table (source text, amount int, note text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'guardian:stamp:' || x.stamp, public.park_coin_rate('guardian_stamp'), '蓋到護照章「' || s.name || '」'
    from public.park_student_stamps x
    join public.park_stamps s on s.facility = x.facility and s.code = x.stamp
   where x.student_id = p_student and x.facility = 'guardian';
$$;
update public.park_facilities set coins_fn = 'guardian_coin_sources' where code = 'guardian' and coins_fn is null;
-- 島嶼開拓者的 SQL 先套過了（已經有 island_coin_sources）就順便登記
update public.park_facilities set coins_fn = 'island_coin_sources'
 where code = 'island_pioneer' and coins_fn is null and to_regprocedure('public.island_coin_sources(uuid)') is not null;

-- 時光動物祕境（park_animal.sql 的 animal_progress / animal_eggs）：
--   每關第一次過關 50（終章 100）、同一關第二次過關 20、每顆彩蛋 10。之前就過關的孩子，打開樂園時一次補發。
create or replace function public.animal_coin_sources(p_student uuid)
returns table (source text, amount int, note text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if to_regclass('public.animal_progress') is null then return; end if;
  return query
    select 'animal:' || p.level || ':clear',
           public.park_coin_rate(case when p.level = 'storm' then 'animal_finale' else 'animal_clear' end),
           '祕境過關'::text
      from public.animal_progress p where p.student_id = p_student and p.first_clear_at is not null
    union all
    select 'animal:' || p.level || ':again', public.park_coin_rate('animal_again'), '祕境再過一次關'::text
      from public.animal_progress p where p.student_id = p_student and p.clears >= 2
    union all
    select 'animal:egg:' || e.egg, public.park_coin_rate('animal_egg'), '找到祕境彩蛋'::text
      from public.animal_eggs e where e.student_id = p_student;
end;
$$;
revoke all on function public.animal_coin_sources(uuid) from public, anon, authenticated;
update public.park_facilities set coins_fn = 'animal_coin_sources' where code = 'science_warrior' and coins_fn is null;

-- 把各設施「該拿到」的時光幣補進帳本。回傳這次新入帳的總額。
create or replace function public.park_coin_sync(p_student uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; r record; v_total int := 0;
begin
  if p_student is null then return 0; end if;
  perform public.park_stamp_sync(p_student);    -- 先把章補蓋好（守護異世界的幣看章）
  for f in select fa.code, fa.coins_fn from public.park_facilities fa where fa.coins_fn is not null loop
    continue when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                               where n.nspname = 'public' and p.proname = f.coins_fn);
    begin
      for r in execute format('select source, amount, note from public.%I($1)', f.coins_fn) using p_student loop
        v_total := v_total + public.park_coin_grant(p_student, r.source, r.amount, f.code, r.note);
      end loop;
    exception when others then
      raise warning '時光幣：% 算不出來（%）', f.code, sqlerrm;
    end;
  end loop;
  return v_total;
end;
$$;

-- 每日任務（2026-10-22 中改）：
--   1. 照顧寵物（固定）
--   2. 今天的指定島：從他能進去的島輪流（守護異世界／開拓者過去篇／開拓者現在篇的一個地點），帶小朋友玩遍
--   3. 題庫輪流：陪寵物玩、換個造型、在島上賺 20 幣、蓋到新勳章（全班同一天同一題，沒得做的跳下一題）
--   4. 週六、週日多一格加碼（題庫的另一題）
--   一週（週一到週日）有 5 天全部完成，再發週獎勵。舊的 play、wish、dress 還認得（之前排好的任務照算）。
-- 現在篇的地點：存檔 slot → 名字
create or replace function public.park_daily_places()
returns text[][] language sql immutable set search_path = public, pg_temp as $$
  select array[['village', '漁村'], ['town', '規則小鎮'], ['sky', '天空港'], ['isles', '離島巡航'], ['post', '景點明信片']];
$$;

create or replace function public.park_daily_name(p_task text)
returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare p text[][] := public.park_daily_places();
begin
  if p_task like 'go:%' then
    if p_task = 'go:guardian' then return '今天的指定島：去守護異世界玩一下'; end if;
    if p_task = 'go:past' then return '今天的指定島：去島嶼開拓者的過去篇玩一下'; end if;
    for i in 1 .. array_length(p, 1) loop
      if p_task = 'go:' || p[i][1] then return '今天的指定島：去現在的臺灣「' || p[i][2] || '」逛逛'; end if;
    end loop;
  end if;
  return case p_task
    when 'pet'   then '照顧寵物：餵牠或摸摸牠'
    when 'play'  then '去任何一座島玩一下'
    when 'wish'  then '陪寵物玩：完成牠的願望或丟球'
    when 'dress' then '換個造型：去換裝間換一件衣服或配件'
    when 'earn'  then '在島上賺到 20 時光幣'
    when 'stamp' then '在護照蓋到一個新的勳章'
    else p_task end;
end;
$$;

-- 這個學生進得去這座島嗎（跟 park_can_enter 同一套規則，給伺服器排任務用）
create or replace function public.park_daily_can(p_student uuid, p_facility text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.park_facilities f
      join public.park_class_members m on m.student_id = p_student
      left join public.park_class_facilities cf on cf.class_code = m.class_code and cf.facility = f.code
      left join public.park_trial_classes tc on tc.class_code = m.class_code and tc.facility = f.code
     where f.code = p_facility
       and ((f.status = 'open' and cf.facility is not null) or (f.status = 'trial' and tc.facility is not null)));
$$;

-- 島嶼開拓者有沒有存檔（slot 為 null＝過去篇任一章或大地圖），可選只看某段時間
create or replace function public.park_daily_island(p_student uuid, p_slot text, p_from timestamptz, p_to timestamptz)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  if to_regclass('public.island_saves') is null then return false; end if;
  execute 'select exists (select 1 from public.island_saves s where s.student_id = $1
             and (case when $2 is null then s.slot ~ ''^(ch[0-9]+|end|world)$'' else s.slot = $2 end)
             and ($3 is null or s.updated_at >= $3 and s.updated_at < $4))'
    into v using p_student, p_slot, p_from, p_to;
  return coalesce(v, false);
end;
$$;

-- 今天這個任務做了沒（從各處的紀錄看，不用小朋友回報）
create or replace function public.park_daily_done(p_student uuid, p_task text, p_day date)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v boolean := false; v_from timestamptz := p_day::timestamp at time zone 'Asia/Taipei';
        v_to timestamptz := (p_day + 1)::timestamp at time zone 'Asia/Taipei';
begin
  if p_task = 'pet' then
    select exists (select 1 from public.park_pets p where p.student_id = p_student
                      and (p.ate_at >= v_from and p.ate_at < v_to or p.fed_any_at >= v_from and p.fed_any_at < v_to
                           or p.patted_at >= v_from and p.patted_at < v_to)) into v;
  elsif p_task = 'wish' then
    select exists (select 1 from public.park_pets p where p.student_id = p_student
                      and p.played_at >= v_from and p.played_at < v_to) into v;
  elsif p_task = 'dress' then
    select exists (select 1 from public.park_travellers t where t.student_id = p_student
                      and t.updated_at >= v_from and t.updated_at < v_to) into v;
  elsif p_task = 'earn' then
    -- 各島給的（不算每日任務、商店）
    select coalesce(sum(l.amount), 0) >= 20 from public.park_coin_ledger l
     where l.student_id = p_student and l.amount > 0 and l.facility is not null
       and l.created_at >= v_from and l.created_at < v_to into v;
  elsif p_task = 'stamp' then
    select exists (select 1 from public.park_student_stamps s where s.student_id = p_student
                      and s.awarded_at >= v_from and s.awarded_at < v_to) into v;
  elsif p_task in ('play', 'go:guardian') then
    -- 守護異世界：今天過了一關，或角色今天存過檔
    select exists (select 1 from public.level_progress lp where lp.student_id = p_student
                      and lp.cleared_at >= v_from and lp.cleared_at < v_to)
        or exists (select 1 from public.characters c where c.student_id = p_student
                      and c.updated_at >= v_from and c.updated_at < v_to) into v;
    -- 島嶼開拓者：今天存過檔
    if not v and p_task = 'play' then
      v := public.park_daily_island(p_student, null, v_from, v_to)
        or exists (select 1 from unnest((public.park_daily_places())[:][1:1]) x
                    where public.park_daily_island(p_student, x, v_from, v_to));
    end if;
  elsif p_task = 'go:past' then
    v := public.park_daily_island(p_student, null, v_from, v_to);
  elsif p_task like 'go:%' then
    v := public.park_daily_island(p_student, substr(p_task, 4), v_from, v_to);
  end if;
  return coalesce(v, false);
end;
$$;

-- 排某一天的任務（第幾天決定輪到誰；全班同一天排到的一樣，進不去的島、沒得做的題目才換下一個）
create or replace function public.park_daily_pick(p_student uuid, p_day date)
returns text[] language plpgsql stable security definer set search_path = public, pg_temp as $$
declare n int := p_day - date '2026-01-05';   -- 那天是星期一
        places text[][] := public.park_daily_places();
        go text[] := '{}'; pool text[] := array['wish', 'dress', 'earn', 'stamp'];
        v text[] := array['pet']; k int;
begin
  if public.park_daily_can(p_student, 'guardian') then go := go || 'go:guardian'::text; end if;
  if public.park_daily_can(p_student, 'island_pioneer') then
    go := go || 'go:past'::text;
    -- 過去篇全破、打開過現在篇的人，才排得到現在篇的地點（一次輪一個）
    if exists (select 1 from unnest(places[:][1:1]) x where public.park_daily_island(p_student, x, null, null)) then
      go := go || ('go:' || places[n % array_length(places, 1) + 1][1]);
    end if;
  end if;
  v := v || case when cardinality(go) = 0 then 'play' else go[n % cardinality(go) + 1] end;
  -- 護照上能拿的勳章都拿光了，就不出「蓋新勳章」
  if not exists (select 1 from public.park_stamps s where s.active
                    and public.park_daily_can(p_student, s.facility)
                    and not exists (select 1 from public.park_student_stamps x
                                     where x.student_id = p_student and x.facility = s.facility and x.stamp = s.code)) then
    pool := array_remove(pool, 'stamp');
  end if;
  k := n % cardinality(pool);
  v := v || pool[k + 1];
  if extract(isodow from p_day) >= 6 then v := v || pool[(k + 2) % cardinality(pool) + 1]; end if;   -- 週末加碼
  return v;
end;
$$;

-- 今天的任務（第一次看到才排）
create or replace function public.park_daily_row(p_student uuid)
returns public.park_daily language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.park_daily; v_day date := public.park_today();
begin
  insert into public.park_daily (student_id, day, tasks)
  values (p_student, v_day, public.park_daily_pick(p_student, v_day))
  on conflict do nothing;
  select * into v from public.park_daily d where d.student_id = p_student and d.day = v_day;
  return v;
end;
$$;

-- 這週（週一到今天）有幾天每日任務全部完成
create or replace function public.park_daily_week_days(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from public.park_daily d
   where d.student_id = p_student and d.day >= (public.park_week_start() at time zone 'Asia/Taipei')::date
     and cardinality(d.claimed) >= cardinality(d.tasks);
$$;

create or replace function public.park_daily_json(p_student uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.park_daily := public.park_daily_row(p_student);
        v_mon date := (public.park_week_start() at time zone 'Asia/Taipei')::date;
begin
  return jsonb_build_object(
    'day', v.day,
    'each', public.park_coin_rate('daily'),
    'bonus', public.park_coin_rate('daily_all'),
    'weekend', extract(isodow from v.day) >= 6,
    'tasks', (select jsonb_agg(jsonb_build_object('code', t, 'name', public.park_daily_name(t),
                                                  'go', case when t = 'go:guardian' then 'guardian'
                                                             when t like 'go:%' then 'island_pioneer'
                                                             when t in ('pet', 'wish') then 'pet'
                                                             when t = 'dress' then 'wear' end,
                                                  'done', public.park_daily_done(p_student, t, v.day),
                                                  'claimed', t = any(v.claimed)) order by i)
                from unnest(v.tasks) with ordinality u(t, i)),
    'all', cardinality(v.claimed) >= cardinality(v.tasks),
    'week', jsonb_build_object('days', public.park_daily_week_days(p_student), 'need', 5,
                               'reward', public.park_coin_rate('daily_week'),
                               'got', exists (select 1 from public.park_coin_ledger l where l.student_id = p_student
                                                 and l.source = 'daily-week:' || v_mon)));
end;
$$;

-- 每日任務做到了就自動入帳（2026-11-25：兩週只有五分之一的孩子按過「領」）。
--   看今天和昨天（昨天做完沒回樂園的也補），做到沒領的一個個入帳，全做完再加全勤、週獎勵。
--   回傳 {amount, tasks:[這次自動領到的任務名]}；打開樂園（park_coins_me）時叫。
create or replace function public.park_daily_auto(p_student uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare d public.park_daily; t text; v_amt int := 0; v_names text[] := '{}'; v_g int; v_mon date; v_days int;
        v_today date := public.park_today();
begin
  if p_student is null then return jsonb_build_object('amount', 0, 'tasks', '[]'::jsonb); end if;
  perform public.park_daily_row(p_student);
  for d in select * from public.park_daily x where x.student_id = p_student and x.day in (v_today, v_today - 1)
            and cardinality(x.claimed) < cardinality(x.tasks) order by x.day for update loop
    foreach t in array d.tasks loop
      continue when t = any(d.claimed);
      continue when not public.park_daily_done(p_student, t, d.day);
      v_g := public.park_coin_grant(p_student, 'daily:' || d.day || ':' || t, public.park_coin_rate('daily'),
                                    null, '每日任務：' || public.park_daily_name(t));
      update public.park_daily set claimed = claimed || t where student_id = p_student and day = d.day
      returning * into d;
      v_amt := v_amt + v_g;
      v_names := v_names || public.park_daily_name(t);
    end loop;
    if cardinality(d.claimed) >= cardinality(d.tasks) then
      v_amt := v_amt + public.park_coin_grant(p_student, 'daily:' || d.day || ':all', public.park_coin_rate('daily_all'),
                                              null, '每日任務全部完成');
      v_mon := d.day - (extract(isodow from d.day)::int - 1);
      select count(*) into v_days from public.park_daily x
       where x.student_id = p_student and x.day between v_mon and v_mon + 6 and cardinality(x.claimed) >= cardinality(x.tasks);
      if v_days >= 5 then
        v_amt := v_amt + public.park_coin_grant(p_student, 'daily-week:' || v_mon, public.park_coin_rate('daily_week'),
                                                null, '這週有 5 天每日任務全部完成');
      end if;
    end if;
  end loop;
  return jsonb_build_object('amount', v_amt, 'tasks', to_jsonb(v_names));
end;
$$;
revoke all on function public.park_daily_auto(uuid) from public, anon, authenticated;

-- 這週一 0 點到現在、上週同一段時間的總覽給畫面用
create or replace function public.park_coins_state(p_student uuid)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'balance', public.park_coin_balance(p_student),
    'week', public.park_coin_week(p_student),
    'goal', 150,
    'daily', public.park_daily_json(p_student));
$$;

-- -----------------------------------------------------------------------------
-- 5. 給樂園畫面叫的
-- -----------------------------------------------------------------------------

-- 我的時光幣：先把各遊戲該給的補進帳本，再把做到的每日任務自動入帳，
-- 回傳 {balance, week, goal, daily, auto:{amount, tasks}, fresh:[還沒跳過通知的入帳]}
-- 不是學生回 null。
create or replace function public.park_coins_me()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_auto jsonb;
begin
  if v_me is null then return null; end if;
  perform public.park_coin_sync(v_me);
  v_auto := public.park_daily_auto(v_me);
  return public.park_coins_state(v_me) || jsonb_build_object('auto', v_auto,
    'fresh', coalesce((select jsonb_agg(jsonb_build_object('facility', g.facility, 'name', g.name, 'amount', g.amount, 'n', g.n)
                                        order by g.amount desc)
                         from (select l.facility, f.name, sum(l.amount)::int as amount, count(*)::int as n
                                 from public.park_coin_ledger l
                                 left join public.park_facilities f on f.code = l.facility
                                where l.student_id = v_me and not l.seen and l.amount > 0 and l.facility is not null
                                group by l.facility, f.name) g), '[]'::jsonb));
end;
$$;

-- 「賺到了」的通知看過了
create or replace function public.park_coins_seen()
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.park_coin_ledger set seen = true
   where student_id = public.current_student_id() and not seen;
$$;

-- 領每日任務的獎勵（要真的做到了才領得到）；3 個都領了自動加全勤獎
create or replace function public.park_daily_claim(p_task text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v public.park_daily; v_got int := 0;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  v := public.park_daily_row(v_me);
  select * into v from public.park_daily d where d.student_id = v_me and d.day = v.day for update;
  if not p_task = any(v.tasks) then raise exception '今天沒有這個任務'; end if;
  if p_task = any(v.claimed) then raise exception '這個已經領過了'; end if;
  if p_task in ('earn', 'stamp') then perform public.park_coin_sync(v_me); end if;   -- 剛在島上賺的先補進來
  if not public.park_daily_done(v_me, p_task, v.day) then raise exception '還沒做到喔，做完再來領'; end if;
  v_got := public.park_coin_grant(v_me, 'daily:' || v.day || ':' || p_task, public.park_coin_rate('daily'),
                                  null, '每日任務：' || public.park_daily_name(p_task));
  update public.park_daily set claimed = claimed || p_task where student_id = v_me and day = v.day
  returning * into v;
  if cardinality(v.claimed) >= cardinality(v.tasks) then
    v_got := v_got + public.park_coin_grant(v_me, 'daily:' || v.day || ':all', public.park_coin_rate('daily_all'),
                                            null, '每日任務全部完成');
    if public.park_daily_week_days(v_me) >= 5 then
      v_got := v_got + public.park_coin_grant(v_me, 'daily-week:' || (public.park_week_start() at time zone 'Asia/Taipei')::date,
                                              public.park_coin_rate('daily_week'), null, '這週有 5 天每日任務全部完成');
    end if;
  end if;
  return public.park_coins_state(v_me) || jsonb_build_object('got', v_got);
end;
$$;

-- 商店：{balance, month, items:[{cat, kind, code, name, art, blurb, price, owned, qty, slot, set}]}
--   cat：wear 主角（換裝間的衣飾）／pet 寵物點心／furn 傢俱／month 本月限定（kind＝wear、pet、furn 或 frame）
create or replace function public.park_shop()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_month int := extract(month from public.park_today())::int;
begin
  return jsonb_build_object(
    'balance', case when v_me is null then 0 else public.park_coin_balance(v_me) end,
    'month', v_month,
    'items', coalesce((select jsonb_agg(x order by x ->> 'cat', (x ->> 'sort')::int) from (
      select jsonb_build_object('cat', case when i.snow_price is not null then 'event' when i.months is not null then 'month' else 'wear' end, 'kind', 'wear', 'code', i.code, 'name', i.name, 'art', 'img/traveller/thumb/' || i.code || '.webp',
               'blurb', coalesce(s.name, ''), 'price', i.price, 'slot', i.slot, 'set', i.set_code, 'sort', coalesce(s.sort, 0) * 100 + i.sort,
               'snow', i.snow_price, 'snow_only', i.snow_only,
               'owned', v_me is not null and public.park_wear_owns(v_me, i.code)) as x
        from public.park_wear_items i left join public.park_wear_sets s on s.code = i.set_code
       where i.active and not i.free and i.price is not null
         and (i.months is null or v_month = any(i.months))
      union all
      select jsonb_build_object('cat', case when si.sale_from is not null then 'event' when si.months is not null then 'month' else si.cat end, 'kind', si.cat,
               'code', si.code, 'ref', si.ref, 'name', si.name, 'art', si.art, 'blurb', si.blurb, 'price', si.price, 'sort', si.sort,
               'soon', case when public.park_today() < si.sale_from then to_char(si.sale_from, 'FMMM/FMDD') end,
               'snow', si.snow_price, 'snow_only', si.snow_only,
               'owned', (si.cat in ('furn', 'theme') and exists (select 1 from public.park_student_furniture f
                                                      where f.student_id = v_me and f.item = si.ref))
                     or (si.cat = 'frame' and exists (select 1 from public.park_student_rewards b
                                                       where b.student_id = v_me and b.reward = si.ref)),
               'qty', case when si.cat = 'pet' then coalesce((select qty from public.park_pet_inventory v
                                                               where v.student_id = v_me and v.item = si.ref), 0) end)
        from public.park_shop_items si
       where si.active and (si.months is null or v_month = any(si.months))
         and (si.sale_to is null or public.park_today() <= si.sale_to)
    ) t), '[]'::jsonb));
end;
$$;

-- 買東西：p_cat 'wear'（衣飾 code）或 'shop'（park_shop_items 的 code）。
-- 錢不夠、已經有了、不在架上都擋掉。同一個人同時按兩次也不會扣兩次。
create or replace function public.park_shop_buy(p_cat text, p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_price int; v_name text; v_si public.park_shop_items;
        v_month int := extract(month from public.park_today())::int; v_n int; v_src text;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  perform pg_advisory_xact_lock(hashtext('park_coin:' || v_me::text));
  if p_cat = 'wear' then
    select i.price, i.name into v_price, v_name from public.park_wear_items i
     where i.code = p_code and i.active and not i.free and i.price is not null
       and (i.months is null or v_month = any(i.months));
    if v_price is null then raise exception '商店沒有賣這件（可能下架了）'; end if;
    if exists (select 1 from public.park_wear_items where code = p_code and snow_only) then
      raise exception '「%」只能用雪花結晶換', v_name;
    end if;
    if public.park_wear_owns(v_me, p_code) then raise exception '你已經有「%」了', v_name; end if;
    if public.park_coin_balance(v_me) < v_price then raise exception '時光幣不夠，再去冒險賺一點吧'; end if;
    -- 退貨過又再買：第二次起來源加 :2、:3（退貨的那筆購買紀錄留著）
    v_src := 'buy:wear:' || p_code;
    if exists (select 1 from public.park_coin_ledger where student_id = v_me and source = v_src) then
      select count(*) + 2 into v_n from public.park_coin_ledger where student_id = v_me and source like 'buy:wear:' || p_code || ':%';
      v_src := v_src || ':' || v_n;
    end if;
    insert into public.park_coin_ledger (student_id, source, amount, note)
    values (v_me, v_src, -v_price, '買了「' || v_name || '」');
    insert into public.park_student_wear (student_id, item, source) values (v_me, p_code, 'shop');
  elsif p_cat = 'shop' then
    select * into v_si from public.park_shop_items si
     where si.code = p_code and si.active and (si.months is null or v_month = any(si.months));
    if v_si.code is null then raise exception '商店沒有賣這個（可能下架了）'; end if;
    if v_si.snow_only then raise exception '「%」只能用雪花結晶換', v_si.name; end if;
    if public.park_today() < v_si.sale_from then raise exception '「%」% 才開賣，先去寵物島試套看看吧', v_si.name, to_char(v_si.sale_from, 'FMMM/FMDD'); end if;
    if public.park_today() > v_si.sale_to then raise exception '「%」的活動結束了', v_si.name; end if;
    v_name := v_si.name;
    if v_si.cat in ('furn', 'theme') and exists (select 1 from public.park_student_furniture f where f.student_id = v_me and f.item = v_si.ref) then
      raise exception '你已經有「%」了', v_name;
    end if;
    if v_si.cat = 'frame' and exists (select 1 from public.park_student_rewards b where b.student_id = v_me and b.reward = v_si.ref) then
      raise exception '你已經有「%」了', v_name;
    end if;
    if v_si.cat = 'pet' and coalesce((select qty from public.park_pet_inventory v where v.student_id = v_me and v.item = v_si.ref), 0) >= 9 then
      raise exception '背包裡的「%」已經很多了，先餵完再買', v_name;
    end if;
    if public.park_coin_balance(v_me) < v_si.price then raise exception '時光幣不夠，再去冒險賺一點吧'; end if;
    select count(*) + 1 into v_n from public.park_coin_ledger where student_id = v_me and source like 'buy:' || p_code || ':%';
    insert into public.park_coin_ledger (student_id, source, amount, note)
    values (v_me, 'buy:' || p_code || ':' || v_n, -v_si.price, '買了「' || v_name || '」');
    if v_si.cat in ('furn', 'theme') then   -- theme：寵物島的風格（park_isle.sql）
      insert into public.park_student_furniture (student_id, item) values (v_me, v_si.ref);
    elsif v_si.cat = 'frame' then
      insert into public.park_student_rewards (student_id, reward) values (v_me, v_si.ref);
    else
      insert into public.park_pet_inventory as v (student_id, item, qty) values (v_me, v_si.ref, 1)
      on conflict (student_id, item) do update set qty = v.qty + 1;
    end if;
  else
    raise exception '不知道要買什麼';
  end if;
  return public.park_shop() || jsonb_build_object('bought', v_name);
end;
$$;

-- 商店退貨（2026-12-02 問題回報 #115 貓咪「希望商品可退貨」，Chuck 定案）：
--   買後 24 小時內、還沒在用（衣飾沒穿著、島的風格沒套用、頭像框沒戴、點心還在背包）就能退，全額退回時光幣，每天最多退 1 次。
--   傢俱買了會自動擺上寵物島，所以傢俱不擋「擺著」，退的時候從島上收走。
--   退回來的錢記 'refund:<購買來源>'（不算本週冒險值、不送雪花），購買那筆留著；退過的衣飾再買，來源加 :2。
create or replace function public.park_shop_refund_item(p_me uuid, p_source text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_kind text; v_code text; v_name text; v_art text; v_cat text; v_ref text; v_why text;
begin
  if p_source like 'buy:wear:%' then
    v_kind := 'wear'; v_code := split_part(p_source, ':', 3); v_cat := 'wear'; v_ref := v_code;
    select i.name, 'img/traveller/thumb/' || i.code || '.webp' into v_name, v_art from public.park_wear_items i where i.code = v_code;
    if not exists (select 1 from public.park_student_wear w where w.student_id = p_me and w.item = v_code) then v_why := '已經不在你的衣櫃裡了';
    elsif exists (select 1 from public.park_travellers t, jsonb_each_text(t.look) e where t.student_id = p_me and e.value = v_code) then
      v_why := '正在穿著，先去換裝間脫下來才能退';
    end if;
  else
    v_kind := 'shop'; v_code := split_part(p_source, ':', 2);
    select si.name, si.art, si.cat, si.ref into v_name, v_art, v_cat, v_ref from public.park_shop_items si where si.code = v_code;
    if v_cat is null then v_why := '這個商品已經下架，不能退';
    elsif v_cat in ('furn', 'theme') and not exists (select 1 from public.park_student_furniture f where f.student_id = p_me and f.item = v_ref) then
      v_why := '已經不在了';
    elsif v_cat = 'theme' and exists (select 1 from public.park_isle i where i.student_id = p_me and 'theme-' || i.theme = v_ref) then
      v_why := '寵物島正在用這個風格，先去「裝扮」換回別的風格才能退';
    elsif v_cat = 'frame' and not exists (select 1 from public.park_student_rewards b where b.student_id = p_me and b.reward = v_ref) then
      v_why := '已經不在了';
    elsif v_cat = 'frame' and exists (select 1 from public.park_profiles pr where pr.student_id = p_me and pr.frame = v_ref) then
      v_why := '頭像正在用這個外框，先去護照換掉才能退';
    elsif v_cat = 'pet' and coalesce((select v.qty from public.park_pet_inventory v where v.student_id = p_me and v.item = v_ref), 0) < 1 then
      v_why := '已經用掉了，不能退';
    end if;
  end if;
  return jsonb_build_object('source', p_source, 'kind', v_kind, 'code', v_code, 'cat', v_cat, 'ref', v_ref,
                            'name', coalesce(v_name, v_code), 'art', v_art, 'why', v_why);
end;
$$;

create or replace function public.park_shop_refund_list(p_me uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'used_today', exists (select 1 from public.park_shop_refunds r where r.student_id = p_me and r.day = public.park_today()),
    'items', coalesce((select jsonb_agg(public.park_shop_refund_item(p_me, l.source)
                                         || jsonb_build_object('price', -l.amount, 'until', l.created_at + interval '24 hours')
                                         order by l.created_at desc)
                         from public.park_coin_ledger l
                        where l.student_id = p_me and l.source like 'buy:%' and l.amount < 0
                          and l.created_at > now() - interval '24 hours'
                          and not exists (select 1 from public.park_coin_ledger x where x.student_id = p_me and x.source = 'refund:' || l.source)),
                      '[]'::jsonb));
$$;

create or replace function public.park_shop_refunds()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null then return jsonb_build_object('used_today', false, 'items', '[]'::jsonb); end if;
  return public.park_shop_refund_list(v_me);
end;
$$;

create or replace function public.park_shop_refund(p_source text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); l public.park_coin_ledger; it jsonb; v_ref text;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  perform pg_advisory_xact_lock(hashtext('park_coin:' || v_me::text));
  select * into l from public.park_coin_ledger where student_id = v_me and source = p_source and source like 'buy:%' and amount < 0;
  if l.id is null then raise exception '找不到這筆購買'; end if;
  if exists (select 1 from public.park_coin_ledger where student_id = v_me and source = 'refund:' || p_source) then raise exception '這個已經退過了'; end if;
  if l.created_at <= now() - interval '24 hours' then raise exception '買超過 24 小時了，不能退'; end if;
  if exists (select 1 from public.park_shop_refunds r where r.student_id = v_me and r.day = public.park_today()) then
    raise exception '今天已經退過 1 次了，明天再來退';
  end if;
  it := public.park_shop_refund_item(v_me, p_source);
  if it ->> 'why' is not null then raise exception '%', it ->> 'why'; end if;
  v_ref := it ->> 'ref';
  if it ->> 'cat' = 'wear' then
    delete from public.park_student_wear where student_id = v_me and item = v_ref;
  elsif it ->> 'cat' in ('furn', 'theme') then
    delete from public.park_student_furniture where student_id = v_me and item = v_ref;
    if it ->> 'cat' = 'furn' then   -- 從寵物島收走（擺著的、收在倉庫的都拿掉）
      update public.park_isle i
         set layout = case when jsonb_typeof(i.layout -> 'items') = 'array'
                           then jsonb_set(i.layout, '{items}', coalesce((select jsonb_agg(e) from jsonb_array_elements(i.layout -> 'items') e
                                                                          where e ->> 0 is distinct from v_ref), '[]'::jsonb))
                           else i.layout end,
             stored = array_remove(i.stored, v_ref)
       where i.student_id = v_me;
    end if;
  elsif it ->> 'cat' = 'frame' then
    delete from public.park_student_rewards where student_id = v_me and reward = v_ref;
  elsif it ->> 'cat' = 'pet' then
    update public.park_pet_inventory set qty = qty - 1 where student_id = v_me and item = v_ref and qty >= 1;
  end if;
  insert into public.park_coin_ledger (student_id, source, amount, note, seen)
  values (v_me, 'refund:' || p_source, -l.amount, '退貨「' || (it ->> 'name') || '」', true);
  insert into public.park_shop_refunds (student_id, source, name, price, day) values (v_me, p_source, it ->> 'name', -l.amount, public.park_today());
  return public.park_shop() || jsonb_build_object('refunded', it ->> 'name', 'refund_kind', it ->> 'cat', 'refund_ref', v_ref,
                                                  'refunds', public.park_shop_refund_list(v_me));
end;
$$;

-- 班級排行（2026-10-09 改三種）：
--   week   本週冒險值＝這週新賺的時光幣（花掉不扣）
--   up     進步之星＝這週比上週多賺多少（只列有進步的）
--   medals 勳章牆＝總共拿到幾枚勳章（樂園護照上的章）
-- 每人旁邊掛代表勳章。同班同學或這班的老師才看得到。只列前 10 名（0 分的不列），
-- 另外回傳自己的名次，避免墊底的人被看見。算之前先幫全班補帳（通知照樣留給本人看）。
-- 同伴圈（park_lounge.sql）：代碼 '~'（或交誼廳 TRYIT）＝孩子這週自己的同伴圈；'*'＝全樂園前 50 名（只列加入同伴圈的孩子；加入同伴圈的孩子和管理員看得到）
-- 回傳 {kind, code, name, rows:[{rank, id, nickname, card, look, frame, medal:{name, art, rarity}, score, me}], me:{rank, score}|null, total, circle?, site?}
drop function if exists public.park_class_board(text);
-- 排行要比的人：'*' 全樂園、交誼廳的孩子比同伴圈、其他整班
create or replace function public.park_board_members(p_code text, p_me uuid, p_ring smallint)
returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  -- 全樂園只算有加入同伴圈的孩子（2026-11-06 Chuck：爸媽或老師關掉同伴圈，多半是不想讓孩子進入比較）
  select s.id from public.students s where p_code = '*' and public.park_lounge_on(s.id)
  union all
  select r from public.park_lounge_ring(p_me) r where p_code <> '*' and p_ring is not null
  union all
  select m.student_id from public.park_class_members m where p_code <> '*' and p_ring is null and m.class_code = p_code;
$$;
revoke all on function public.park_board_members(text, uuid, smallint) from public, anon, authenticated;
create or replace function public.park_class_board(p_code text, p_kind text default 'week')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_kind text := case when p_kind in ('week', 'up', 'medals') then p_kind else 'week' end;
  v_me uuid := public.current_student_id();
  v_m uuid;
  v_ws timestamptz := public.park_week_start();
  v_out jsonb;
  v_site boolean := v_code = '*';
  v_ring smallint;
  v_top int := 10;
  v_name text;
begin
  if v_site then
    if not (public.is_admin() or (v_me is not null and public.park_lounge_on(v_me))) then
      raise exception '全樂園排行要加入同伴圈才看得到';
    end if;
    v_top := 50;
    v_name := '全樂園';
    if v_me is not null and v_kind <> 'medals' then perform public.park_coin_sync(v_me); end if;
  elsif v_code in ('~', 'TRYIT') and v_me is not null then   -- 孩子看自己這週的同伴圈
    v_ring := public.park_lounge_assign(v_me);
    if v_ring is null then raise exception '同伴圈關掉了（爸媽或老師可以打開）'; end if;
    v_name := '我的同伴圈';
  else
    if not (public.is_teacher_of(v_code)
            or exists (select 1 from public.park_class_members where class_code = v_code and student_id = v_me)) then
      raise exception '你不在這個班';
    end if;
    v_name := case when v_ring is not null then '我的同伴圈' else (select c.name from public.classes c where c.code = v_code) end;
  end if;
  if v_kind <> 'medals' and not v_site then
    for v_m in select x from public.park_board_members(v_code, v_me, v_ring) x loop
      perform public.park_coin_sync(v_m);
    end loop;
  end if;
  with w as (
    select m.student_id, st.nickname,
           case v_kind
             when 'week' then public.park_coin_week(m.student_id)
             when 'up' then public.park_coin_week(m.student_id)
                            - coalesce((select sum(l.amount) from public.park_coin_ledger l
                                         where l.student_id = m.student_id and l.amount > 0 and public.park_coin_counts(l.source)
                                           and l.created_at >= v_ws - interval '7 days' and l.created_at < v_ws), 0)::int
             else (select count(*) from public.park_student_stamps x where x.student_id = m.student_id)::int
           end as score
      from public.park_board_members(v_code, v_me, v_ring) m(student_id) join public.students st on st.id = m.student_id
  ), r as (
    select w.*, case when w.score > 0 then rank() over (order by w.score desc) end as rank from w
  )
  select jsonb_build_object(
    'kind', v_kind,
    'code', v_code,
    'name', v_name,
    'circle', v_ring,
    'site', v_site,
    'total', (select count(*) from w),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                'rank', r.rank, 'id', r.student_id, 'nickname', r.nickname, 'score', r.score, 'me', r.student_id = v_me,
                -- 全樂園榜：對方也有加入同伴圈才點得開名片（park_student_card 同一條規則）
                'card', not v_site or r.student_id = v_me or public.is_admin() or public.park_lounge_on(r.student_id),
                'look', t.look, 'frame', coalesce(p.frame, 'plain'),
                'medal', (select jsonb_build_object('name', s.name, 'art', s.art, 'rarity', s.rarity)
                            from public.park_stamps s
                            join public.park_student_stamps x on x.facility = s.facility and x.stamp = s.code and x.student_id = r.student_id
                           where s.facility || '/' || s.code = p.featured))
              order by r.rank, r.nickname)
              from r left join public.park_profiles p on p.student_id = r.student_id
                     left join public.park_travellers t on t.student_id = r.student_id
             where r.rank is not null and r.rank <= v_top), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', r.rank, 'score', r.score) from r where r.student_id = v_me))
  into v_out;
  return v_out;
end;
$$;

-- 寵物島要知道買了哪些傢俱
create or replace function public.park_my_furniture()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(item order by got_at), '[]'::jsonb)
    from public.park_student_furniture where student_id = public.current_student_id();
$$;

-- 從桌面捷徑打開樂園（js/install.js 看到是捷徑開的才叫）：第一次送 50 時光幣，之後回 0
create or replace function public.park_app_home()
returns int language sql security definer set search_path = public, pg_temp as $$
  select public.park_coin_grant(public.current_student_id(), 'app:home', 50, null, '把樂園加到桌面');
$$;

-- -----------------------------------------------------------------------------
-- 6. 權限
-- -----------------------------------------------------------------------------
revoke all on function
  public.park_coin_rate(text), public.park_today(), public.park_week_start(), public.park_coin_balance(uuid),
  public.park_coin_week(uuid), public.park_coin_grant(uuid, text, int, text, text), public.guardian_coin_sources(uuid),
  public.park_coin_sync(uuid), public.park_daily_name(text), public.park_daily_done(uuid, text, date),
  public.park_daily_row(uuid), public.park_daily_json(uuid), public.park_coins_state(uuid),
  public.park_daily_places(), public.park_daily_can(uuid, text), public.park_daily_island(uuid, text, timestamptz, timestamptz),
  public.park_daily_pick(uuid, date), public.park_daily_week_days(uuid),
  public.park_coins_me(), public.park_coins_seen(), public.park_daily_claim(text), public.park_shop(),
  public.park_shop_buy(text, text), public.park_my_furniture(), public.park_class_board(text, text), public.park_app_home(),
  public.park_shop_refund_item(uuid, text), public.park_shop_refund_list(uuid), public.park_shop_refunds(), public.park_shop_refund(text)
  from public, anon, authenticated;
grant execute on function
  public.park_coins_me(), public.park_coins_seen(), public.park_daily_claim(text), public.park_shop(),
  public.park_shop_buy(text, text), public.park_my_furniture(), public.park_class_board(text, text), public.park_app_home(),
  public.park_shop_refunds(), public.park_shop_refund(text)
  to authenticated;
grant execute on function public.park_shop() to anon;
