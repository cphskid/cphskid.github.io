-- =============================================================================
-- 聖誕活動「雪花聖誕村」：雪花結晶（活動貨幣）、降臨月曆、雪山滑雪橇紀錄、全站大聖誕樹的總數
-- 2026-11-19 串「提案島嶼風格與聖誕活動」，Chuck 選雪花 A 方案：
--   滑雪 12＋學習設施 10＋每日任務 5＋寵物小遊戲 3，每天最多 30；降臨月曆另外算。
-- 2026-11-27（回報 #94 貓咪「希望多賺雪花」）Chuck 定：學習設施每筆 2→3、過關 4→6、每天 10→20（每天最多 40）；
--   月曆：那天有玩學習關卡（拿到 learn 雪花），那天開的格子雪花再送一次（advent-bonus:<格>）；大樹門檻 3k～40k 下修成 1.5k～20k。
--   活動 11/25～12/31；結束後剩下的雪花 10 片換 50 時光幣（打開樂園時自動換）。
-- 依賴：park_coins.sql（帳本、park_today、park_shop_items）、park_pet.sql（背包、小遊戲紀錄）。重跑不會壞資料。
-- =============================================================================

-- 活動期間（測試庫可以把 starts 改早一點試玩：update park_snow_cfg set starts = '2026-11-19'）
create table if not exists public.park_snow_cfg (
  id     int primary key default 1 check (id = 1),
  starts date not null,
  ends   date not null
);
insert into public.park_snow_cfg (id, starts, ends) values (1, '2026-11-25', '2026-12-31') on conflict (id) do nothing;
-- 降臨月曆第 1 格是哪一天（正式 12/1；測試庫可以改成今天試開）
alter table public.park_snow_cfg add column if not exists advent_from date not null default '2026-12-01';
-- 全站大聖誕樹 5 層的門檻（全站賺到的雪花；測試庫可以改小一點試）
alter table public.park_snow_cfg add column if not exists tree_tiers int[] not null default '{1500,4000,8000,13000,20000}';
alter table public.park_snow_cfg alter column tree_tiers set default '{1500,4000,8000,13000,20000}';
-- 2026-11-27 下修（只改還是舊預設的；測試庫自己設的小數字不動）
update public.park_snow_cfg set tree_tiers = '{1500,4000,8000,13000,20000}' where tree_tiers = '{3000,8000,15000,25000,40000}';
-- 2026-12-02 再下修（問題回報 #114 貓咪；正式 12/2 累計約 2,100、每天約 260，照舊門檻 12/31 只到第 3 層）：12/25 前約可亮到第 4 層
alter table public.park_snow_cfg alter column tree_tiers set default '{1500,3000,5000,7000,9000}';
update public.park_snow_cfg set tree_tiers = '{1500,3000,5000,7000,9000}' where tree_tiers = '{1500,4000,8000,13000,20000}';
-- 聖誕節起大樹「看起來」整棵亮（Chuck 2026-12-02）：只是樣子，沒亮滿的那層禮物還是要真的點到門檻才拿得到（12/31 前都算）
alter table public.park_snow_cfg add column if not exists tree_full_from date not null default '2026-12-25';
-- 全站煙火（js/fireworks.js，2026-12-03 Chuck）：fw_from～fw_to 每天開場秀＋大地圖天空煙火；ny_from～ny_to 開場秀改「新年快樂 2027」（持續一週）
--   測試庫想先看：update park_snow_cfg set fw_from = current_date
alter table public.park_snow_cfg add column if not exists fw_from date not null default '2026-12-24';
alter table public.park_snow_cfg add column if not exists fw_to   date not null default '2027-01-06';
alter table public.park_snow_cfg add column if not exists ny_from date not null default '2026-12-31';
alter table public.park_snow_cfg add column if not exists ny_to   date not null default '2027-01-06';
-- 第 4 層加碼的夥伴「發光星星頭飾」從這天起才能在寵物島戴（#117，2026-12-04 Chuck）。測試庫想先看：update park_snow_cfg set star_from = current_date
alter table public.park_snow_cfg add column if not exists star_from date not null default '2026-12-24';
alter table public.park_snow_cfg enable row level security;
revoke all on public.park_snow_cfg from public, anon, authenticated;

-- 雪花帳本：一筆一個來源（source 唯一，重算不會重複發）
--   kind：ski 滑雪／learn 學習設施／daily 每日任務／pet 寵物小遊戲／advent 降臨月曆／card 第一次寄聖誕卡（只一次）／buy 換東西（負的）／convert 活動結束換時光幣（負的）
create table if not exists public.park_snow_ledger (
  student_id uuid not null references public.students(id) on delete cascade,
  source     text not null,
  kind       text not null check (kind in ('ski', 'learn', 'daily', 'pet', 'advent', 'buy', 'convert')),
  amount     int  not null,
  day        date not null default (now() at time zone 'Asia/Taipei')::date,
  created_at timestamptz not null default now(),
  primary key (student_id, source)
);
-- 2026-11-27 加 card（第一次寄聖誕卡送雪花）：舊表的 check 要換掉
alter table public.park_snow_ledger drop constraint if exists park_snow_ledger_kind_check;
alter table public.park_snow_ledger add constraint park_snow_ledger_kind_check check (kind in ('ski', 'learn', 'daily', 'pet', 'advent', 'card', 'buy', 'convert'));
create index if not exists park_snow_ledger_day on public.park_snow_ledger (day, kind);
alter table public.park_snow_ledger enable row level security;
revoke all on public.park_snow_ledger from public, anon, authenticated;

-- 滑雪紀錄（只有自己看得到最遠紀錄）
create table if not exists public.park_snow_ski (
  student_id uuid primary key references public.students(id) on delete cascade,
  best       int not null default 0,
  runs       int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.park_snow_ski enable row level security;
revoke all on public.park_snow_ski from public, anon, authenticated;

-- 降臨月曆：開過哪幾格（late＝用補開機會開的）
create table if not exists public.park_snow_advent (
  student_id uuid not null references public.students(id) on delete cascade,
  day        int  not null check (day between 1 and 25),
  late       boolean not null default false,
  opened_at  timestamptz not null default now(),
  primary key (student_id, day)
);
alter table public.park_snow_advent enable row level security;
revoke all on public.park_snow_advent from public, anon, authenticated;

-- 商店：用雪花換（snow_price）；snow_only＝不能用時光幣買（麋鹿雪橇）
-- （欄位 snow_price、snow_only 開在 park_coins.sql）
update public.park_shop_items set snow_price = round(price / 10.0)::int where code like any (array['theme-xmas', 'furn-xm-%', 'furn-house-ginger']) and snow_price is null;
insert into public.park_shop_items (code, cat, ref, name, art, blurb, price, months, sort, sale_from, sale_to, snow_price, snow_only) values
  ('furn-xm-sled', 'furn', 'xm-sled', '麋鹿雪橇', 'img/pet/furniture/xm-sled.webp', '雪花限定：只能用雪花結晶換', 1, null, 508, '2026-11-25', '2026-12-31', 30, true)
on conflict (code) do update set name = excluded.name, art = excluded.art, blurb = excluded.blurb, snow_price = excluded.snow_price,
  snow_only = excluded.snow_only, sale_from = excluded.sale_from, sale_to = excluded.sale_to, sort = excluded.sort;

-- 每天各來源上限
create or replace function public.park_snow_cap(p_kind text)
returns int language sql immutable as $$
  select case p_kind when 'ski' then 12 when 'learn' then 20 when 'daily' then 5 when 'pet' then 3 when 'card' then 5 else 0 end;
$$;

create or replace function public.park_snow_balance(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_snow_ledger where student_id = p_student;
$$;

-- 發雪花：照當天那一類的上限扣掉已經拿的，回傳真的發了幾片
create or replace function public.park_snow_give(p_student uuid, p_source text, p_kind text, p_amount int, p_day date)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_left int; v_n int;
begin
  if p_amount <= 0 or exists (select 1 from public.park_snow_ledger where student_id = p_student and source = p_source) then return 0; end if;
  if p_kind = 'advent' then v_n := p_amount;
  else
    select public.park_snow_cap(p_kind) - coalesce(sum(amount), 0) into v_left from public.park_snow_ledger
     where student_id = p_student and kind = p_kind and day = p_day;
    v_n := least(p_amount, greatest(v_left, 0));
  end if;
  if v_n <= 0 then return 0; end if;
  insert into public.park_snow_ledger (student_id, source, kind, amount, day) values (p_student, p_source, p_kind, v_n, p_day)
  on conflict do nothing;
  return v_n;
end;
$$;

-- 月曆加倍：哪天開的格子是雪花、那天也有玩學習關卡（拿到 learn 雪花）→ 同樣片數再送一次（先開月曆、晚點才去玩也算）
create or replace function public.park_snow_advent_bonus(p_student uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_n int := 0;
begin
  for r in select a.day, (a.opened_at at time zone 'Asia/Taipei')::date as d, (public.park_snow_gift(a.day) ->> 'n')::int as n
             from public.park_snow_advent a
            where a.student_id = p_student and public.park_snow_gift(a.day) ->> 'kind' = 'snow'
              and not exists (select 1 from public.park_snow_ledger s where s.student_id = p_student and s.source = 'advent-bonus:' || a.day) loop
    if exists (select 1 from public.park_snow_ledger s where s.student_id = p_student and s.kind = 'learn' and s.day = r.d and s.amount > 0) then
      v_n := v_n + public.park_snow_give(p_student, 'advent-bonus:' || r.day, 'advent', r.n, r.d);
    end if;
  end loop;
  return v_n;
end;
$$;

-- 從時光幣帳本、寵物小遊戲紀錄補發雪花（只算活動期間；打開樂園時叫）
--   學習設施：開拓者（island:）、祕境島（animal:）、守護異世界（guardian:play / guardian:stamp）、時光實驗室（lab:）、試煉島（quiz: / quizfix:）每一筆 +2，
--            過關（…:clear）或守護蓋章 +6（第一次過關才會有這筆）；每天最多 20（2026-11-27 從 2／4／10 調高）
--   每日任務：當天全部做完（daily:<日期>:all）+5
--   寵物小遊戲：釣魚、澆果樹、烤點心每玩一次 +1，每天最多 3
create or replace function public.park_snow_sync(p_student uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_snow_cfg; r record; v_today date := public.park_today();
begin
  select * into c from public.park_snow_cfg where id = 1;
  if p_student is null or v_today < c.starts then return; end if;
  for r in select l.source, (l.created_at at time zone 'Asia/Taipei')::date as d from public.park_coin_ledger l
            where l.student_id = p_student and l.amount > 0
              and l.created_at >= (c.starts::timestamp at time zone 'Asia/Taipei') and (l.created_at at time zone 'Asia/Taipei')::date <= c.ends
              and not exists (select 1 from public.park_snow_ledger s where s.student_id = p_student and s.source = 'c:' || l.source)
            order by l.created_at loop
    if r.source like 'daily:%:all' then
      perform public.park_snow_give(p_student, 'c:' || r.source, 'daily', 5, r.d);
    elsif r.source ~ '^(island|animal|lab|quiz|quizfix|guardian:play|guardian:stamp):' then
      perform public.park_snow_give(p_student, 'c:' || r.source, 'learn',
        case when r.source like '%:clear' or r.source like 'guardian:stamp:%' then 6 else 3 end, r.d);
    end if;
  end loop;
  for r in select g.game, g.day, g.n from public.park_pet_game_log g
            where g.student_id = p_student and g.day between c.starts and c.ends
              and g.game in ('fish', 'water', 'bake') loop   -- 食材攤收購（sell）不算
    for k in 1 .. least(r.n, 3) loop
      perform public.park_snow_give(p_student, 'pet:' || r.game || ':' || r.day || ':' || k, 'pet', 1, r.day);
    end loop;
  end loop;
  perform public.park_snow_advent_bonus(p_student);
end;
$$;

-- 降臨月曆每一格的禮物：kind snow（雪花 n 片）／pet（點心 ref×n）／furn（傢俱 ref）
create or replace function public.park_snow_gift(p_day int)
returns jsonb language sql immutable as $$
  select (array[
    '{"kind":"snow","n":5}', '{"kind":"pet","ref":"biscuit","n":2}', '{"kind":"snow","n":5}', '{"kind":"pet","ref":"candy","n":2}',
    '{"kind":"snow","n":6}', '{"kind":"pet","ref":"cook-honey","n":2}', '{"kind":"snow","n":6}', '{"kind":"furn","ref":"xm-lamp"}',
    '{"kind":"snow","n":7}', '{"kind":"pet","ref":"fish","n":2}', '{"kind":"snow","n":7}', '{"kind":"pet","ref":"cook-cream","n":2}',
    '{"kind":"snow","n":8}', '{"kind":"pet","ref":"apple","n":2}', '{"kind":"snow","n":8}', '{"kind":"furn","ref":"xm-gifts"}',
    '{"kind":"snow","n":8}', '{"kind":"pet","ref":"cook-choco","n":2}', '{"kind":"snow","n":9}', '{"kind":"pet","ref":"seeds","n":3}',
    '{"kind":"snow","n":9}', '{"kind":"pet","ref":"cook-bait","n":3}', '{"kind":"snow","n":10}', '{"kind":"snow","n":10}',
    '{"kind":"furn","ref":"xm-sled"}'
  ])[p_day]::jsonb;
$$;

-- 月曆的「今天是第幾格」：12/1＝1、12/25＝25；還沒到是 0；12/25 以後是 25
create or replace function public.park_snow_advent_today()
returns int language sql stable set search_path = public, pg_temp as $$
  select greatest(0, least(25, (public.park_today() - c.advent_from) + 1))::int from public.park_snow_cfg c where c.id = 1;
$$;

-- 補開機會＝月曆第 1 格那天起每日任務全部做完的天數－已經補開的格數
create or replace function public.park_snow_makeups(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(0,
    (select count(*) from public.park_coin_ledger l where l.student_id = p_student and l.source like 'daily:%:all'
        and split_part(l.source, ':', 2) >= (select to_char(advent_from, 'YYYY-MM-DD') from public.park_snow_cfg where id = 1))
    - (select count(*) from public.park_snow_advent a where a.student_id = p_student and a.late))::int;
$$;

-- 全站大聖誕樹：活動期間大家「賺到」的雪花總數（換東西不扣）
create or replace function public.park_snow_tree_total()
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_snow_ledger where amount > 0;
$$;

-- 每一層的獎勵（有參與＝活動期間賺過至少 1 片雪花的人都拿得到）：
--   1 雪花頭像框  2 寵物聖誕帽（夥伴在島上戴著）  3 聖誕樹傢俱  5 點燈小幫手頭像框
--   4 島名多一組聖誕字＋「聖誕樹守護者」限定勳章（護照「樂園活動」頁，活動結束後一直留著）＋夥伴發光星星頭飾（acc-star，cfg.star_from 起才能戴）
--     （#117 孩子覺得只有聖誕字太無趣，2026-12-04 Chuck 同意加碼，聖誕字保留）
create table if not exists public.park_snow_tree_got (
  student_id uuid not null references public.students(id) on delete cascade,
  tier       int  not null check (tier between 1 and 5),
  got_at     timestamptz not null default now(),
  primary key (student_id, tier)
);
alter table public.park_snow_tree_got enable row level security;
revoke all on public.park_snow_tree_got from public, anon, authenticated;
insert into public.park_rewards (code, kind, name, need_stamps, need_page, sort, need_kind, need_n, need_stamp) values
  ('snowflake', 'frame', '雪花框',       0, null, 23, 'shop', 0, null),
  ('snowstar',  'frame', '點燈小幫手框', 0, null, 24, 'shop', 0, null)
on conflict (code) do update set name = excluded.name, sort = excluded.sort, need_kind = excluded.need_kind;

-- 聖誕樹守護者勳章：放在「樂園活動」設施（park_board.sql 也會建這個設施並掛 stamps_fn；這裡只補沒有的時候）
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('events', 'village', '樂園活動', 'open', '雪橇峰、寵物運動會、大聖誕樹等活動的勳章（不是地圖上的遊戲，老師不用開放）。', 20)
on conflict (code) do nothing;
insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('events', 'xtree26-keeper', '聖誕樹守護者', '2026 聖誕活動期間，大聖誕樹亮到第 4 層時，有一起點燈（賺過雪花）', 'img/stamp/event-xtree26-keeper.webp', 0, 'collect', 'gold')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- 活動送的傢俱（大樹第 3 層、降臨月曆第 8/16/25 格）小朋友之前已經自己買了：用時光幣買的退時光幣（'refund:' 不算冒險值），
-- 用雪花買的把那筆購買拿掉（雪花回到口袋，不算進大樹總數）。重跑不會重複退。回傳 {coins, snow} 退了多少。
create or replace function public.park_snow_furn_refund_dup(p_student uuid, p_ref text, p_from text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text; v_coins int; v_snow int;
begin
  select coalesce(max(name), p_ref) into v_name from public.park_shop_items where cat = 'furn' and ref = p_ref;
  with ins as (
    insert into public.park_coin_ledger (student_id, source, amount, note, seen)
    select l.student_id, 'refund:' || l.source, -l.amount, p_from || '「' || v_name || '」，之前買的時光幣退給你', true
      from public.park_coin_ledger l
     where l.student_id = p_student and l.source like 'buy:furn-' || p_ref || ':%' and l.amount < 0
       and not exists (select 1 from public.park_coin_ledger r where r.student_id = p_student and r.source = 'refund:' || l.source)
    on conflict (student_id, source) do nothing
    returning amount)
  select coalesce(sum(amount), 0) into v_coins from ins;
  with del as (
    delete from public.park_snow_ledger where student_id = p_student and source = 'buy:furn-' || p_ref and amount < 0 returning amount)
  select coalesce(-sum(amount), 0) into v_snow from del;
  return jsonb_build_object('coins', v_coins, 'snow', v_snow);
end;
$$;
revoke all on function public.park_snow_furn_refund_dup(uuid, text, text) from public, anon, authenticated;

-- 大樹第 3 層送聖誕樹傢俱，但小朋友之前已經自己買了：用時光幣買的退時光幣（'refund:' 不算冒險值），
-- 用雪花買的把那筆購買拿掉（雪花回到口袋，不算進大樹總數）。重跑不會重複退。
create or replace function public.park_snow_tree_refund_dup(p_student uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.park_coin_ledger (student_id, source, amount, note, seen)
  select l.student_id, 'refund:' || l.source, -l.amount, '大聖誕樹送你聖誕樹傢俱，之前買的時光幣退給你', true
    from public.park_coin_ledger l
   where l.student_id = p_student and l.source like 'buy:furn-xm-tree:%' and l.amount < 0
     and not exists (select 1 from public.park_coin_ledger r where r.student_id = p_student and r.source = 'refund:' || l.source)
  on conflict (student_id, source) do nothing;
  delete from public.park_snow_ledger where student_id = p_student and source = 'buy:furn-xm-tree' and amount < 0;
end;
$$;
revoke all on function public.park_snow_tree_refund_dup(uuid) from public, anon, authenticated;

create or replace function public.park_snow_tree_grant(p_student uuid)
returns int[] language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_snow_cfg; v_total int; v_new int[] := '{}'; k int;
begin
  if p_student is null or not exists (select 1 from public.park_snow_ledger where student_id = p_student and amount > 0) then return v_new; end if;
  select * into c from public.park_snow_cfg where id = 1;
  v_total := public.park_snow_tree_total();
  for k in 1 .. 5 loop
    exit when v_total < c.tree_tiers[k];
    continue when exists (select 1 from public.park_snow_tree_got where student_id = p_student and tier = k);
    insert into public.park_snow_tree_got (student_id, tier) values (p_student, k);
    if k = 1 then insert into public.park_student_rewards (student_id, reward) values (p_student, 'snowflake') on conflict do nothing;
    elsif k = 2 then insert into public.park_student_furniture (student_id, item) values (p_student, 'acc-santa') on conflict do nothing;
    elsif k = 3 then
      -- 已經自己買過聖誕樹傢俱：把買的錢退回（2026-12-06 問題回報 #123：點到第 3 層等於什麼都沒拿到）
      if exists (select 1 from public.park_student_furniture where student_id = p_student and item = 'xm-tree') then
        perform public.park_snow_tree_refund_dup(p_student);
      else
        insert into public.park_student_furniture (student_id, item) values (p_student, 'xm-tree') on conflict do nothing;
      end if;
    elsif k = 4 then
      insert into public.park_student_furniture (student_id, item) values (p_student, 'words-xmas'), (p_student, 'acc-star') on conflict do nothing;
      insert into public.park_student_stamps (student_id, facility, stamp) values (p_student, 'events', 'xtree26-keeper') on conflict do nothing;
    else insert into public.park_student_rewards (student_id, reward) values (p_student, 'snowstar') on conflict do nothing;
    end if;
    v_new := v_new || k;
  end loop;
  return v_new;
end;
$$;

-- #123 補退：第 3 層拿到時已經自己買過聖誕樹傢俱的人（重跑不會重複）
select public.park_snow_tree_refund_dup(g.student_id)
  from public.park_snow_tree_got g
  join public.park_student_furniture f on f.student_id = g.student_id and f.item = 'xm-tree' and f.got_at < g.got_at - interval '1 second'
 where g.tier = 3;

-- #130 #131 補退：開降臨月曆送傢俱那格時已經自己買過那件傢俱的人（重跑不會重複）
select public.park_snow_furn_refund_dup(a.student_id, public.park_snow_gift(a.day) ->> 'ref', '降臨月曆送你')
  from public.park_snow_advent a
  join public.park_student_furniture f on f.student_id = a.student_id and f.item = public.park_snow_gift(a.day) ->> 'ref'
                                        and f.got_at < a.opened_at - interval '1 second'
 where public.park_snow_gift(a.day) ->> 'kind' = 'furn';

-- 已經拿到第 4 層的人補發勳章和星星頭飾（重跑不會重複）
insert into public.park_student_furniture (student_id, item) select student_id, 'acc-star' from public.park_snow_tree_got where tier = 4 on conflict do nothing;
insert into public.park_student_stamps (student_id, facility, stamp) select student_id, 'events', 'xtree26-keeper' from public.park_snow_tree_got where tier = 4 on conflict do nothing;

-- 活動結束：剩下的雪花換時光幣（一個人一次）。2026-12-04 Chuck 選 C：前 100 片每片 15 幣、超過的每片 10 幣，零頭也換
create or replace function public.park_snow_convert(p_student uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_snow_cfg; v_bal int; v_coins int;
begin
  select * into c from public.park_snow_cfg where id = 1;
  if public.park_today() <= c.ends then return 0; end if;
  if exists (select 1 from public.park_snow_ledger where student_id = p_student and source = 'convert:' || c.ends) then return 0; end if;
  v_bal := public.park_snow_balance(p_student);
  v_coins := least(v_bal, 100) * 15 + greatest(v_bal - 100, 0) * 10;
  if v_bal <= 0 then return 0; end if;
  insert into public.park_snow_ledger (student_id, source, kind, amount) values (p_student, 'convert:' || c.ends, 'convert', -v_bal);
  if v_coins > 0 then perform public.park_coin_grant(p_student, 'snow-convert:' || c.ends, v_coins, null, '聖誕活動剩下的雪花結晶換成時光幣'); end if;
  return v_coins;
end;
$$;

-- 狀態：{on, starts, ends, balance, today:{ski,learn,daily,pet}, caps, ski:{best,runs}, advent:{today, opened:[{day,late}], makeups}, tree:{total}, converted}
create or replace function public.park_snow_me()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_snow_cfg; v_today date := public.park_today(); v_conv int := 0; v_new int[] := '{}';
begin
  select * into c from public.park_snow_cfg where id = 1;
  if v_me is not null then
    perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
    perform public.park_snow_sync(v_me);
    v_conv := public.park_snow_convert(v_me);
    v_new := public.park_snow_tree_grant(v_me);
  end if;
  return jsonb_build_object(
    'on', v_today between c.starts and c.ends, 'ended', v_today > c.ends and v_today <= c.ends + 14, 'starts', c.starts, 'ends', c.ends,
    'balance', case when v_me is null then 0 else public.park_snow_balance(v_me) end,
    'today', (select coalesce(jsonb_object_agg(k, coalesce((select sum(amount) from public.park_snow_ledger
                 where student_id = v_me and kind = k and day = v_today), 0)), '{}') from unnest(array['ski', 'learn', 'daily', 'pet']) k),
    'caps', jsonb_build_object('ski', 12, 'learn', 20, 'daily', 5, 'pet', 3),
    'ski', coalesce((select jsonb_build_object('best', best, 'runs', runs) from public.park_snow_ski where student_id = v_me), '{"best":0,"runs":0}'),
    'advent', jsonb_build_object('today', case when v_today between c.starts and c.ends then public.park_snow_advent_today() else 0 end,
      'opened', coalesce((select jsonb_agg(jsonb_build_object('day', a.day, 'late', a.late, 'bonus', exists (select 1 from public.park_snow_ledger s
          where s.student_id = v_me and s.source = 'advent-bonus:' || a.day)) order by a.day) from public.park_snow_advent a where a.student_id = v_me), '[]'),
      'learn_today', exists (select 1 from public.park_snow_ledger s where s.student_id = v_me and s.kind = 'learn' and s.day = v_today and s.amount > 0),
      'makeups', case when v_me is null then 0 else public.park_snow_makeups(v_me) end),
    'tree', jsonb_build_object('total', public.park_snow_tree_total(), 'tiers', to_jsonb(c.tree_tiers), 'fresh', to_jsonb(v_new),
      'full', v_today >= c.tree_full_from, 'full_from', c.tree_full_from,
      'star', jsonb_build_object('from', c.star_from, 'on', v_today >= c.star_from),
      'fw', jsonb_build_object('from', c.fw_from, 'to', c.fw_to, 'ny_from', c.ny_from, 'ny_to', c.ny_to,
                               'special', public.park_snow_tree_total() >= c.tree_tiers[5]),
      'got', coalesce((select jsonb_agg(tier order by tier) from public.park_snow_tree_got where student_id = v_me), '[]'),
      'mine', coalesce((select sum(amount) from public.park_snow_ledger where student_id = v_me and amount > 0), 0),
      'mine_today', coalesce((select sum(amount) from public.park_snow_ledger where student_id = v_me and amount > 0 and day = v_today), 0)),
    'card', exists (select 1 from public.park_snow_ledger where student_id = v_me and source = 'card:first'),
    'converted', (select jsonb_build_object('snow', -l.amount, 'coins', coalesce((select g.amount from public.park_coin_ledger g where g.student_id = v_me and g.source = 'snow-convert:' || c.ends), 0))
                    from public.park_snow_ledger l where l.student_id = v_me and l.source = 'convert:' || c.ends));
end;
$$;

-- 寄出（分享或存下）聖誕卡：活動期間第一次送 5 片雪花，之後不再送（2026-11-27 Chuck：首次分享送雪花）
create or replace function public.park_snow_card_done()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_snow_cfg; v_got int := 0;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_snow_cfg where id = 1;
  perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
  if public.park_today() between c.starts and c.ends then
    v_got := public.park_snow_give(v_me, 'card:first', 'card', 5, public.park_today());
  end if;
  return public.park_snow_me() || jsonb_build_object('got', v_got);
end;
$$;

-- 滑雪一趟結束：p_snow 撿到幾片（伺服器照每天 12 片上限發）、p_dist 滑多遠（公尺）
create or replace function public.park_snow_ski_done(p_snow int, p_dist int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_snow_cfg; v_got int := 0; v_n int; v_best int;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_snow_cfg where id = 1;
  perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
  insert into public.park_snow_ski as k (student_id, best, runs) values (v_me, greatest(coalesce(p_dist, 0), 0), 1)
  on conflict (student_id) do update set best = greatest(k.best, excluded.best), runs = k.runs + 1, updated_at = now()
  returning best, runs into v_best, v_n;
  -- 共用活動排行榜（park_board.sql）：活動期間滑最遠榜；還沒裝那份就跳過
  if to_regprocedure('public.park_board_put(uuid,text,integer,jsonb)') is not null then
    perform public.park_board_put(v_me, 'ski-xmas26', greatest(coalesce(p_dist, 0), 0), null);
  end if;
  if public.park_today() between c.starts and c.ends then
    v_got := public.park_snow_give(v_me, 'ski:' || public.park_today() || ':' || v_n, 'ski', least(greatest(coalesce(p_snow, 0), 0), 40), public.park_today());
  end if;
  return public.park_snow_me() || jsonb_build_object('got', v_got, 'best', v_best);
end;
$$;

-- 開降臨月曆一格：今天那格隨時可開；以前沒開的要用補開機會
create or replace function public.park_snow_advent_open(p_day int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_snow_cfg; v_t int; v_late boolean; g jsonb;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_snow_cfg where id = 1;
  if public.park_today() not between c.starts and c.ends then raise exception '聖誕活動期間才能開月曆'; end if;
  perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
  v_t := public.park_snow_advent_today();
  if p_day < 1 or p_day > 25 or p_day > v_t then raise exception '這一格還沒到時間喔'; end if;
  if exists (select 1 from public.park_snow_advent where student_id = v_me and day = p_day) then raise exception '這一格已經開過了'; end if;
  v_late := p_day < v_t;
  if v_late and public.park_snow_makeups(v_me) <= 0 then raise exception '完成今天的每日任務，就能補開一格'; end if;
  insert into public.park_snow_advent (student_id, day, late) values (v_me, p_day, v_late);
  g := public.park_snow_gift(p_day);
  if g ->> 'kind' = 'snow' then
    perform public.park_snow_give(v_me, 'advent:' || p_day, 'advent', (g ->> 'n')::int, public.park_today());
    if public.park_snow_advent_bonus(v_me) > 0 then g := g || jsonb_build_object('bonus', true); end if;
  elsif g ->> 'kind' = 'pet' then
    insert into public.park_pet_inventory as v (student_id, item, qty) values (v_me, g ->> 'ref', (g ->> 'n')::int)
    on conflict (student_id, item) do update set qty = v.qty + excluded.qty;
  elsif exists (select 1 from public.park_student_furniture where student_id = v_me and item = g ->> 'ref') then
    -- 已經自己買過這件傢俱：把買的錢退回（2026-12-09 問題回報 #130 #131：開到拐杖糖路燈等於什麼都沒拿到）
    g := g || jsonb_build_object('dup', public.park_snow_furn_refund_dup(v_me, g ->> 'ref', '降臨月曆送你'));
  else
    insert into public.park_student_furniture (student_id, item) values (v_me, g ->> 'ref') on conflict do nothing;
  end if;
  return public.park_snow_me() || jsonb_build_object('gift', g || jsonb_build_object('day', p_day));
end;
$$;

-- 用雪花換商店的東西（有 snow_price 的）；活動期間才能換
create or replace function public.park_snow_buy(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_si public.park_shop_items; c public.park_snow_cfg; v_wi public.park_wear_items;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_snow_cfg where id = 1;
  -- 旅人的聖誕衣服（park_traveller.sql 的 snow_price，2026-11-28）
  select * into v_wi from public.park_wear_items where code = p_code and active and snow_price is not null;
  if v_wi.code is not null then
    if public.park_today() < c.starts then raise exception '「%」聖誕活動開始才能換', v_wi.name; end if;
    if public.park_today() > c.ends then raise exception '聖誕活動結束了'; end if;
    perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
    if public.park_wear_owns(v_me, p_code) then raise exception '你已經有「%」了', v_wi.name; end if;
    if public.park_snow_balance(v_me) < v_wi.snow_price then raise exception '雪花結晶不夠，去滑雪或玩遊戲多收集一點吧'; end if;
    insert into public.park_snow_ledger (student_id, source, kind, amount) values (v_me, 'buy:wear:' || p_code, 'buy', -v_wi.snow_price);
    insert into public.park_student_wear (student_id, item, source) values (v_me, p_code, 'snow') on conflict do nothing;
    return public.park_shop() || jsonb_build_object('bought', v_wi.name, 'snow', public.park_snow_balance(v_me));
  end if;
  select * into v_si from public.park_shop_items where code = p_code and active and snow_price is not null;
  if v_si.code is null then raise exception '這個不能用雪花換'; end if;
  if public.park_today() < greatest(c.starts, coalesce(v_si.sale_from, c.starts)) then raise exception '「%」11/25 才能換', v_si.name; end if;
  if public.park_today() > least(c.ends, coalesce(v_si.sale_to, c.ends)) then raise exception '聖誕活動結束了'; end if;
  perform pg_advisory_xact_lock(hashtext('park_snow:' || v_me::text));
  if v_si.cat in ('furn', 'theme') and exists (select 1 from public.park_student_furniture where student_id = v_me and item = v_si.ref) then
    raise exception '你已經有「%」了', v_si.name;
  end if;
  if public.park_snow_balance(v_me) < v_si.snow_price then raise exception '雪花結晶不夠，去滑雪或玩遊戲多收集一點吧'; end if;
  insert into public.park_snow_ledger (student_id, source, kind, amount) values (v_me, 'buy:' || p_code, 'buy', -v_si.snow_price);
  insert into public.park_student_furniture (student_id, item) values (v_me, v_si.ref) on conflict do nothing;
  return public.park_shop() || jsonb_build_object('bought', v_si.name, 'snow', public.park_snow_balance(v_me));
end;
$$;

revoke all on function public.park_snow_cap(text), public.park_snow_balance(uuid), public.park_snow_give(uuid, text, text, int, date),
  public.park_snow_sync(uuid), public.park_snow_advent_bonus(uuid), public.park_snow_makeups(uuid), public.park_snow_convert(uuid), public.park_snow_tree_grant(uuid) from public, anon, authenticated;
grant execute on function public.park_snow_me(), public.park_snow_ski_done(int, int), public.park_snow_advent_open(int),
  public.park_snow_buy(text), public.park_snow_tree_total(), public.park_snow_card_done() to authenticated;
