-- =============================================================================
-- 過年活動「羊年時光廟會」：紅包（活動貨幣）、戳戳樂、年獸峰、全站大花燈、年貨大街
-- 2026-12-28 串「規劃過年活動提案」，Chuck 8 題全部照建議（提案頁 https://claude.ai/artifact/Dkb7bfz8zb8n5uaHCypAna）：
--   活動 1/21（寒假第一天）～2/20（元宵）；戳戳樂取代降臨月曆；雪橇峰變年獸峰；全站大花燈取代大聖誕樹；
--   紅包每天上限跟雪花一樣（年獸峰 12、去島上冒險 20、每日任務 5、寵物小遊戲 3）；結束剩下的 1 個紅包＝10 時光幣（不分段、不算冒險值）；不做拜年卡。
-- 跟聖誕的 park_snow.sql 分開放：1/1 正式站還要靠那份把雪花換成時光幣，不去動它。寫法照抄那份（帳本 source 唯一、伺服器算上限）。
-- 依賴：park_coins.sql（帳本、park_today、park_shop_items、park_coin_counts）、park_pet.sql（背包、小遊戲紀錄）、park_board.sql（活動排行榜，沒有就跳過）。
-- 重跑不會壞資料。
-- =============================================================================

-- 活動設定（測試庫想先玩：update park_cny_cfg set starts = current_date）
create table if not exists public.park_cny_cfg (
  id        int primary key default 1 check (id = 1),
  starts    date not null default '2027-01-21',
  ends      date not null default '2027-02-20',
  cny_from  date not null default '2027-02-04',   -- 春節連假：戳戳樂每天多一次免費戳
  cny_to    date not null default '2027-02-10',
  double_day date not null default '2027-02-06',  -- 大年初一：年獸峰紅包加倍（上限也加倍）
  lamp_tiers int[] not null default '{1000,2500,4500,7000,10000}',   -- 全站大花燈 5 層（全站賺到的紅包）
  lamp_full_from date not null default '2027-02-20',  -- 元宵：大花燈「看起來」整盞亮（禮物還是要真的點到門檻）
  fw_from   date not null default '2027-02-05',   -- 除夕起全站煙火（js/fireworks.js 新年款）
  fw_to     date not null default '2027-02-10'
);
insert into public.park_cny_cfg (id) values (1) on conflict (id) do nothing;
alter table public.park_cny_cfg enable row level security;
revoke all on public.park_cny_cfg from public, anon, authenticated;

-- 紅包帳本：一筆一個來源（source 唯一，重算不會重複發）
--   kind：run 年獸峰／learn 去島上冒險／daily 每日任務／pet 寵物小遊戲／poke 戳戳樂洞裡的紅包／line 戳戳樂連線獎／buy 換東西（負的）／convert 活動結束換時光幣（負的）
create table if not exists public.park_cny_ledger (
  student_id uuid not null references public.students(id) on delete cascade,
  source     text not null,
  kind       text not null check (kind in ('run', 'learn', 'daily', 'pet', 'poke', 'line', 'buy', 'convert')),
  amount     int  not null,
  day        date not null default (now() at time zone 'Asia/Taipei')::date,
  created_at timestamptz not null default now(),
  primary key (student_id, source)
);
create index if not exists park_cny_ledger_day on public.park_cny_ledger (day, kind);
alter table public.park_cny_ledger enable row level security;
revoke all on public.park_cny_ledger from public, anon, authenticated;

-- 年獸峰紀錄
create table if not exists public.park_cny_run (
  student_id uuid primary key references public.students(id) on delete cascade,
  best       int not null default 0,
  runs       int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.park_cny_run enable row level security;
revoke all on public.park_cny_run from public, anon, authenticated;

-- 戳戳樂：每人一張 30 洞的板子，第一次打開就把獎品位置排好（layout[洞] = 獎品編號 1～30），之後不會變
create table if not exists public.park_cny_board (
  student_id uuid primary key references public.students(id) on delete cascade,
  layout     smallint[] not null check (array_length(layout, 1) = 30),
  created_at timestamptz not null default now()
);
alter table public.park_cny_board enable row level security;
revoke all on public.park_cny_board from public, anon, authenticated;
-- 戳過的洞：how＝free 當天免費／task 每日任務補戳／paid 付 30 時光幣補戳
create table if not exists public.park_cny_pokes (
  student_id uuid not null references public.students(id) on delete cascade,
  hole       int  not null check (hole between 1 and 30),
  how        text not null check (how in ('free', 'task', 'paid')),
  day        date not null,
  poked_at   timestamptz not null default now(),
  primary key (student_id, hole)
);
alter table public.park_cny_pokes enable row level security;
revoke all on public.park_cny_pokes from public, anon, authenticated;

-- 戳滿 7 次（不必連續、免費/補戳都算）送年節廟埕島＋傢俱任選一件（2027-01-01 Chuck：島嶼用送的，讓玩家想回來玩；廟埕不在年貨大街賣了）
--   第 7 次戳下去就送島（park_student_furniture 'theme-cny'），傢俱讓孩子自己挑，挑了記在 pick
create table if not exists public.park_cny_gift (
  student_id uuid primary key references public.students(id) on delete cascade,
  pick       text,
  got_at     timestamptz not null default now(),
  picked_at  timestamptz
);
alter table public.park_cny_gift enable row level security;
revoke all on public.park_cny_gift from public, anon, authenticated;

-- 戳戳樂的 30 個獎品（每個人都一樣，只有位置不同）：kind hb（紅包 n 個）／pet（點心 ref×n）／furn（傢俱 ref）／frame（頭像框 ref）
--   1～18 紅包 3～10 個（共 108 個）、19～24 點心、25～27 春節傢俱、28 夥伴舞獅頭套、29 戳戳樂頭像框、30 頭獎金羊花燈
create or replace function public.park_cny_prize(p int)
returns jsonb language sql immutable as $$
  select (array[
    '{"kind":"hb","n":3}', '{"kind":"hb","n":4}', '{"kind":"hb","n":5}', '{"kind":"hb","n":6}', '{"kind":"hb","n":8}', '{"kind":"hb","n":10}',
    '{"kind":"hb","n":3}', '{"kind":"hb","n":4}', '{"kind":"hb","n":5}', '{"kind":"hb","n":6}', '{"kind":"hb","n":8}', '{"kind":"hb","n":10}',
    '{"kind":"hb","n":3}', '{"kind":"hb","n":4}', '{"kind":"hb","n":5}', '{"kind":"hb","n":6}', '{"kind":"hb","n":8}', '{"kind":"hb","n":10}',
    '{"kind":"pet","ref":"biscuit","n":2}', '{"kind":"pet","ref":"candy","n":2}', '{"kind":"pet","ref":"cook-honey","n":2}',
    '{"kind":"pet","ref":"fish","n":2}', '{"kind":"pet","ref":"apple","n":2}', '{"kind":"pet","ref":"cook-cream","n":2}',
    '{"kind":"furn","ref":"cny-door"}', '{"kind":"furn","ref":"cny-lanterns"}', '{"kind":"furn","ref":"cny-skylantern"}',
    '{"kind":"furn","ref":"acc-lion"}', '{"kind":"frame","ref":"cnypoke"}', '{"kind":"furn","ref":"cny-goldsheep","top":true}'
  ])[p]::jsonb;
$$;

-- 每天各來源上限（大年初一年獸峰加倍）
create or replace function public.park_cny_cap(p_kind text, p_day date)
returns int language sql stable set search_path = public, pg_temp as $$
  select case p_kind
    when 'run' then case when p_day = (select double_day from public.park_cny_cfg where id = 1) then 24 else 12 end
    when 'learn' then 20 when 'daily' then 5 when 'pet' then 3 else 0 end;
$$;

create or replace function public.park_cny_balance(p_student uuid)
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_cny_ledger where student_id = p_student;
$$;

-- 發紅包：照當天那一類的上限扣掉已經拿的，回傳真的發了幾個（poke/line 不設每天上限：一張板子總數固定）
create or replace function public.park_cny_give(p_student uuid, p_source text, p_kind text, p_amount int, p_day date)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare v_left int; v_n int;
begin
  if p_amount <= 0 or exists (select 1 from public.park_cny_ledger where student_id = p_student and source = p_source) then return 0; end if;
  if p_kind in ('poke', 'line') then v_n := p_amount;
  else
    select public.park_cny_cap(p_kind, p_day) - coalesce(sum(amount), 0) into v_left from public.park_cny_ledger
     where student_id = p_student and kind = p_kind and day = p_day;
    v_n := least(p_amount, greatest(v_left, 0));
  end if;
  if v_n <= 0 then return 0; end if;
  insert into public.park_cny_ledger (student_id, source, kind, amount, day) values (p_student, p_source, p_kind, v_n, p_day)
  on conflict do nothing;
  return v_n;
end;
$$;

-- 從時光幣帳本、寵物小遊戲紀錄補發紅包（只算活動期間；打開樂園時叫）。跟雪花一樣：
--   去島上冒險（開拓者、祕境島、守護、實驗室、試煉島）每一筆 +3，過關或守護蓋章 +6，每天最多 20；每日任務全部做完 +5；寵物小遊戲每玩一次 +1，每天最多 3
create or replace function public.park_cny_sync(p_student uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_cny_cfg; r record; v_today date := public.park_today();
begin
  select * into c from public.park_cny_cfg where id = 1;
  if p_student is null or v_today < c.starts then return; end if;
  for r in select l.source, (l.created_at at time zone 'Asia/Taipei')::date as d from public.park_coin_ledger l
            where l.student_id = p_student and l.amount > 0
              and l.created_at >= (c.starts::timestamp at time zone 'Asia/Taipei') and (l.created_at at time zone 'Asia/Taipei')::date <= c.ends
              and not exists (select 1 from public.park_cny_ledger s where s.student_id = p_student and s.source = 'c:' || l.source)
            order by l.created_at loop
    if r.source like 'daily:%:all' then
      perform public.park_cny_give(p_student, 'c:' || r.source, 'daily', 5, r.d);
    elsif r.source ~ '^(island|animal|lab|quiz|quizfix|guardian:play|guardian:stamp):' then
      perform public.park_cny_give(p_student, 'c:' || r.source, 'learn',
        case when r.source like '%:clear' or r.source like 'guardian:stamp:%' then 6 else 3 end, r.d);
    end if;
  end loop;
  for r in select g.game, g.day, g.n from public.park_pet_game_log g
            where g.student_id = p_student and g.day between c.starts and c.ends
              and g.game in ('fish', 'water', 'bake') loop
    for k in 1 .. least(r.n, 3) loop
      perform public.park_cny_give(p_student, 'pet:' || r.game || ':' || r.day || ':' || k, 'pet', 1, r.day);
    end loop;
  end loop;
end;
$$;

-- 戳戳樂的次數：
--   可以戳的總數＝活動開始到今天的天數＋春節連假已經過的天數（每天多 1 次），最多 30
--   今天的免費次數＝1（春節連假 2），只能今天用；錯過的天要補戳：每日任務全部做完＝1 次免費補戳，不然付 30 時光幣（每天最多付 3 次）
create or replace function public.park_cny_poke_info(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c public.park_cny_cfg; v_today date := public.park_today(); v_end date; v_owed int; v_total int; v_free int; v_used int;
        v_tasks int; v_task_used int; v_paid int;
begin
  select * into c from public.park_cny_cfg where id = 1;
  if v_today < c.starts then return jsonb_build_object('entitled', 0, 'poked', 0, 'free_left', 0, 'task_left', 0, 'paid_left', 0, 'price', 30); end if;
  v_end := least(v_today, c.ends);
  v_owed := least(30, (v_end - c.starts + 1) + greatest(0, least(v_end, c.cny_to) - c.cny_from + 1));
  select count(*) into v_total from public.park_cny_pokes where student_id = p_student;
  v_free := case when v_today between c.starts and c.ends then case when v_today between c.cny_from and c.cny_to then 2 else 1 end else 0 end;
  select count(*) into v_used from public.park_cny_pokes where student_id = p_student and day = v_today and how = 'free';
  select count(*) into v_tasks from public.park_coin_ledger l where l.student_id = p_student and l.source like 'daily:%:all'
     and split_part(l.source, ':', 2) between to_char(c.starts, 'YYYY-MM-DD') and to_char(c.ends, 'YYYY-MM-DD');
  select count(*) into v_task_used from public.park_cny_pokes where student_id = p_student and how = 'task';
  select count(*) into v_paid from public.park_cny_pokes where student_id = p_student and day = v_today and how = 'paid';
  return jsonb_build_object('entitled', v_owed, 'poked', v_total,
    'free_left', least(greatest(v_free - v_used, 0), greatest(v_owed - v_total, 0)),
    'task_left', greatest(v_tasks - v_task_used, 0),
    'paid_left', case when v_today between c.starts and c.ends then greatest(3 - v_paid, 0) else 0 end,
    'missed', greatest(v_owed - v_total - least(greatest(v_free - v_used, 0), greatest(v_owed - v_total, 0)), 0),
    'price', 30);
end;
$$;

-- 連線：5 排（每排 6 洞）＋6 列（每列 5 洞），湊滿一條 +5 紅包
create or replace function public.park_cny_lines(p_student uuid)
returns int[] language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(l order by l), '{}') from (
    select r as l from generate_series(0, 4) r
     where (select count(*) from public.park_cny_pokes p where p.student_id = p_student and (p.hole - 1) / 6 = r) = 6
    union all
    select 10 + k from generate_series(0, 5) k
     where (select count(*) from public.park_cny_pokes p where p.student_id = p_student and (p.hole - 1) % 6 = k) = 5
  ) t;
$$;

-- 活動送的傢俱之前已經自己買了：用時光幣買的退時光幣（'refund:' 不算冒險值），用紅包買的把那筆購買拿掉
create or replace function public.park_cny_furn_refund_dup(p_student uuid, p_ref text, p_from text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text; v_coins int; v_hb int;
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
    delete from public.park_cny_ledger where student_id = p_student and source = 'buy:furn-' || p_ref and amount < 0 returning amount)
  select coalesce(-sum(amount), 0) into v_hb from del;
  return jsonb_build_object('coins', v_coins, 'hb', v_hb);
end;
$$;
revoke all on function public.park_cny_furn_refund_dup(uuid, text, text) from public, anon, authenticated;

-- 戳一個洞：伺服器挑用哪一種次數（先用今天的免費、再用每日任務補戳、最後才付時光幣；p_pay=false 時不會扣錢）
create or replace function public.park_cny_poke(p_hole int, p_pay boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_cny_cfg; v_today date := public.park_today(); i jsonb; v_how text;
        v_prize int; g jsonb; v_before int[]; v_after int[]; v_new int[]; k int; v_extra jsonb := '{}';
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_cny_cfg where id = 1;
  if v_today not between c.starts and c.ends then raise exception '過年活動期間才能戳戳樂'; end if;
  if p_hole is null or p_hole < 1 or p_hole > 30 then raise exception '沒有這個洞'; end if;
  perform pg_advisory_xact_lock(hashtext('park_cny:' || v_me::text));
  perform public.park_cny_board_make(v_me);
  if exists (select 1 from public.park_cny_pokes where student_id = v_me and hole = p_hole) then raise exception '這個洞已經戳過了'; end if;
  i := public.park_cny_poke_info(v_me);
  if (i ->> 'poked')::int >= (i ->> 'entitled')::int then raise exception '今天的次數用完了，明天再來戳！'; end if;
  if (i ->> 'free_left')::int > 0 then v_how := 'free';
  elsif (i ->> 'task_left')::int > 0 then v_how := 'task';
  elsif not coalesce(p_pay, false) then raise exception '要付 30 時光幣補戳';
  elsif (i ->> 'paid_left')::int <= 0 then raise exception '今天已經補戳 3 次了，明天再來';
  else
    perform pg_advisory_xact_lock(hashtext('park_coin:' || v_me::text));
    if public.park_coin_balance(v_me) < 30 then raise exception '時光幣不夠 30 枚'; end if;
    insert into public.park_coin_ledger (student_id, source, amount, note) values (v_me, 'cnypoke:' || v_today || ':' || p_hole, -30, '戳戳樂補戳一次');
    v_how := 'paid';
  end if;
  v_before := public.park_cny_lines(v_me);
  insert into public.park_cny_pokes (student_id, hole, how, day) values (v_me, p_hole, v_how, v_today);
  select layout[p_hole] into v_prize from public.park_cny_board where student_id = v_me;
  g := public.park_cny_prize(v_prize);
  if g ->> 'kind' = 'hb' then
    perform public.park_cny_give(v_me, 'poke:' || p_hole, 'poke', (g ->> 'n')::int, v_today);
  elsif g ->> 'kind' = 'pet' then
    insert into public.park_pet_inventory as v (student_id, item, qty) values (v_me, g ->> 'ref', (g ->> 'n')::int)
    on conflict (student_id, item) do update set qty = v.qty + excluded.qty;
  elsif g ->> 'kind' = 'frame' then
    insert into public.park_student_rewards (student_id, reward) values (v_me, g ->> 'ref') on conflict do nothing;
  elsif exists (select 1 from public.park_student_furniture where student_id = v_me and item = g ->> 'ref') then
    g := g || jsonb_build_object('dup', public.park_cny_furn_refund_dup(v_me, g ->> 'ref', '戳戳樂送你'));
  else
    insert into public.park_student_furniture (student_id, item) values (v_me, g ->> 'ref') on conflict do nothing;
  end if;
  -- 新湊滿的連線 +5
  v_after := public.park_cny_lines(v_me);
  select coalesce(array_agg(x), '{}') into v_new from unnest(v_after) x where not (x = any(v_before));
  foreach k in array v_new loop perform public.park_cny_give(v_me, 'line:' || k, 'line', 5, v_today); end loop;
  -- 累積戳滿 7 次：送年節廟埕島（傢俱之後自己挑）
  if public.park_cny_gift_grant(v_me) then v_extra := v_extra || jsonb_build_object('gift7', true); end if;
  -- 30 洞全部戳完：戳戳樂大王勳章
  if (select count(*) from public.park_cny_pokes where student_id = v_me) = 30 then
    insert into public.park_student_stamps (student_id, facility, stamp) values (v_me, 'events', 'cny27-pokeking') on conflict do nothing;
    v_extra := v_extra || jsonb_build_object('king', true);
  end if;
  -- 戳到的放 got（poke 是整塊板子的狀態，不能蓋掉）
  return public.park_cny_me() || jsonb_build_object('got', g || jsonb_build_object('hole', p_hole, 'how', v_how, 'lines', to_jsonb(v_new)) || v_extra);
end;
$$;

-- 戳滿 7 次的禮物：可以挑的傢俱（戳戳樂板子上本來就有的不放）
create or replace function public.park_cny_gift_choices()
returns text[] language sql immutable as $$ select array['cny-lion', 'cny-ricecake', 'cny-ingot'] $$;
create or replace function public.park_cny_gift_state(p_student uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('need', 7,
    'poked', (select count(*) from public.park_cny_pokes where student_id = p_student),
    'got', exists (select 1 from public.park_cny_gift where student_id = p_student),
    'pick', (select pick from public.park_cny_gift where student_id = p_student),
    'choices', (select jsonb_agg(jsonb_build_object('ref', r, 'name', coalesce((select name from public.park_shop_items where cat = 'furn' and ref = r limit 1), r),
                 'own', exists (select 1 from public.park_student_furniture f where f.student_id = p_student and f.item = r)) order by o)
                from unnest(public.park_cny_gift_choices()) with ordinality t(r, o)));
$$;
revoke all on function public.park_cny_gift_state(uuid) from public, anon, authenticated;
-- 送島：已經有了（測試庫以前買過）就把買的退回去
create or replace function public.park_cny_gift_grant(p_student uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.park_cny_gift where student_id = p_student) then return false; end if;
  if (select count(*) from public.park_cny_pokes where student_id = p_student) < 7 then return false; end if;
  insert into public.park_cny_gift (student_id) values (p_student);
  if exists (select 1 from public.park_student_furniture where student_id = p_student and item = 'theme-cny') then
    insert into public.park_coin_ledger (student_id, source, amount, note, seen)
    select l.student_id, 'refund:' || l.source, -l.amount, '戳戳樂送你「年節廟埕」，之前買的時光幣退給你', true
      from public.park_coin_ledger l
     where l.student_id = p_student and l.source like 'buy:theme-cny:%' and l.amount < 0
       and not exists (select 1 from public.park_coin_ledger r where r.student_id = p_student and r.source = 'refund:' || l.source)
    on conflict (student_id, source) do nothing;
    delete from public.park_cny_ledger where student_id = p_student and source = 'buy:theme-cny' and amount < 0;
  else
    insert into public.park_student_furniture (student_id, item) values (p_student, 'theme-cny') on conflict do nothing;
  end if;
  return true;
end;
$$;
revoke all on function public.park_cny_gift_grant(uuid) from public, anon, authenticated;
-- 挑傢俱（挑一次就定了；已經有的不能挑）
create or replace function public.park_cny_gift_pick(p_ref text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_name text;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  perform pg_advisory_xact_lock(hashtext('park_cny:' || v_me::text));
  perform public.park_cny_gift_grant(v_me);
  if not exists (select 1 from public.park_cny_gift where student_id = v_me) then raise exception '戳滿 7 次才能挑禮物喔'; end if;
  if (select pick from public.park_cny_gift where student_id = v_me) is not null then raise exception '禮物已經挑過了'; end if;
  if not (p_ref = any(public.park_cny_gift_choices())) then raise exception '沒有這個傢俱'; end if;
  if exists (select 1 from public.park_student_furniture where student_id = v_me and item = p_ref) then raise exception '你已經有這個了，挑別的吧'; end if;
  insert into public.park_student_furniture (student_id, item) values (v_me, p_ref) on conflict do nothing;
  update public.park_cny_gift set pick = p_ref, picked_at = now() where student_id = v_me;
  select coalesce(max(name), p_ref) into v_name from public.park_shop_items where cat = 'furn' and ref = p_ref;
  return public.park_cny_me() || jsonb_build_object('picked', v_name);
end;
$$;

-- 第一次打開才排板子（獎品編號洗牌）
create or replace function public.park_cny_board_make(p_student uuid)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.park_cny_board (student_id, layout)
  select p_student, (select array_agg(x::smallint order by random()) from generate_series(1, 30) x)
  where p_student is not null
  on conflict (student_id) do nothing;
$$;
revoke all on function public.park_cny_board_make(uuid) from public, anon, authenticated;

-- 全站大花燈：活動期間大家「賺到」的紅包總數（換東西不扣）
create or replace function public.park_cny_lamp_total()
returns int language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount), 0)::int from public.park_cny_ledger where amount > 0;
$$;

-- 每一層的獎勵（活動期間賺過至少 1 個紅包的人都拿得到）：
--   1 燈籠頭像框  2 小花燈傢俱  3 鞭炮花傢俱  4「花燈守護者」勳章  5 元宵小幫手頭像框＋全站煙火
create table if not exists public.park_cny_lamp_got (
  student_id uuid not null references public.students(id) on delete cascade,
  tier       int  not null check (tier between 1 and 5),
  got_at     timestamptz not null default now(),
  primary key (student_id, tier)
);
alter table public.park_cny_lamp_got enable row level security;
revoke all on public.park_cny_lamp_got from public, anon, authenticated;

create or replace function public.park_cny_lamp_grant(p_student uuid)
returns int[] language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_cny_cfg; v_total int; v_new int[] := '{}'; k int; v_ref text;
begin
  if p_student is null or not exists (select 1 from public.park_cny_ledger where student_id = p_student and amount > 0) then return v_new; end if;
  select * into c from public.park_cny_cfg where id = 1;
  v_total := public.park_cny_lamp_total();
  for k in 1 .. 5 loop
    exit when v_total < c.lamp_tiers[k];
    continue when exists (select 1 from public.park_cny_lamp_got where student_id = p_student and tier = k);
    insert into public.park_cny_lamp_got (student_id, tier) values (p_student, k);
    if k = 1 then insert into public.park_student_rewards (student_id, reward) values (p_student, 'cnylamp') on conflict do nothing;
    elsif k in (2, 3) then
      v_ref := case k when 2 then 'cny-minilamp' else 'cny-firecracker' end;
      if exists (select 1 from public.park_student_furniture where student_id = p_student and item = v_ref) then
        perform public.park_cny_furn_refund_dup(p_student, v_ref, '大花燈送你');
      else
        insert into public.park_student_furniture (student_id, item) values (p_student, v_ref) on conflict do nothing;
      end if;
    elsif k = 4 then insert into public.park_student_stamps (student_id, facility, stamp) values (p_student, 'events', 'cny27-lamp') on conflict do nothing;
    else insert into public.park_student_rewards (student_id, reward) values (p_student, 'cnystar') on conflict do nothing;
    end if;
    v_new := v_new || k;
  end loop;
  return v_new;
end;
$$;

insert into public.park_rewards (code, kind, name, need_stamps, need_page, sort, need_kind, need_n, need_stamp) values
  ('cnypoke', 'frame', '戳戳樂框',     0, null, 25, 'shop', 0, null),
  ('cnylamp', 'frame', '紅燈籠框',     0, null, 26, 'shop', 0, null),
  ('cnystar', 'frame', '元宵小幫手框', 0, null, 27, 'shop', 0, null)
on conflict (code) do update set name = excluded.name, sort = excluded.sort, need_kind = excluded.need_kind;

-- 勳章：放在「樂園活動」設施
insert into public.park_facilities (code, zone, name, status, description, sort)
values ('events', 'village', '樂園活動', 'open', '雪橇峰、寵物運動會、大聖誕樹等活動的勳章（不是地圖上的遊戲，老師不用開放）。', 20)
on conflict (code) do nothing;
insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
  ('events', 'cny27-pokeking', '戳戳樂大王', '2027 過年活動把戳戳樂 30 個洞全部戳完', 'img/stamp/event-cny27-pokeking.webp', 3, 'collect', 'gold'),
  ('events', 'cny27-lamp',     '花燈守護者', '2027 過年活動期間，全站大花燈亮到第 4 層時有一起點燈（賺過紅包）', 'img/stamp/event-cny27-lamp.webp', 4, 'collect', 'gold')
on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
  sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;

-- 年獸峰活動排行榜（park_board.sql 有裝才加）
do $$ begin
  if to_regclass('public.park_boards') is not null then
    insert into public.park_boards (id, name, art, unit, low, periods, starts, ends, min_score, max_score, grp, grp_name, play, reward, sort) values
      ('nian-cny27', '年獸峰跑最遠', 'img/cny/ski/nian.webp', 'm', false, '{event}', '2027-01-21', '2027-02-20', 1, 200000,
       'cny27', '過年年獸峰', 'ski', '{"top": 3, "top_stamp": "nian27-top", "join_stamp": "nian27-join"}', 11)
    on conflict (id) do update set name = excluded.name, art = excluded.art, starts = excluded.starts, ends = excluded.ends,
      grp = excluded.grp, grp_name = excluded.grp_name, play = excluded.play, reward = excluded.reward, sort = excluded.sort;
    insert into public.park_stamps (facility, code, name, hint, art, sort, kind, rarity) values
      ('events', 'nian27-join', '年獸峰勇士', '2027 過年活動期間在年獸峰跑過一趟', 'img/stamp/event-nian27-join.webp', 5, 'clear', 'bronze'),
      ('events', 'nian27-top',  '年獸峰飛毛腿', '2027 過年活動結束時，年獸峰跑最遠在自己的同伴圈前 3 名', 'img/stamp/event-nian27-top.webp', 6, 'master', 'gold')
    on conflict (facility, code) do update set name = excluded.name, hint = excluded.hint, art = excluded.art,
      sort = excluded.sort, kind = excluded.kind, rarity = excluded.rarity;
  end if;
end $$;

-- 活動結束：剩下的紅包換時光幣（一個人一次）。Chuck 2026-12-28：1 個＝10 幣，不分段
create or replace function public.park_cny_convert(p_student uuid)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.park_cny_cfg; v_bal int; v_coins int;
begin
  select * into c from public.park_cny_cfg where id = 1;
  if public.park_today() <= c.ends then return 0; end if;
  if exists (select 1 from public.park_cny_ledger where student_id = p_student and source = 'convert:' || c.ends) then return 0; end if;
  v_bal := public.park_cny_balance(p_student);
  if v_bal <= 0 then return 0; end if;
  v_coins := v_bal * 10;
  insert into public.park_cny_ledger (student_id, source, kind, amount) values (p_student, 'convert:' || c.ends, 'convert', -v_bal);
  perform public.park_coin_grant(p_student, 'cny-convert:' || c.ends, v_coins, null, '過年活動剩下的紅包拆開變成時光幣');
  return v_coins;
end;
$$;

-- 冒險值不算：紅包換幣、戳戳樂補戳（cnypoke 是花錢，本來就不算）
create or replace function public.park_coin_counts(p_source text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select p_source !~ '^(care|sell|refund|snow-convert|cny-convert):';   -- refund：商店退貨（2026-12-02）；snow-convert：雪花換幣（2026-12-04）；cny-convert：紅包換幣（2026-12-31）
$$;

-- 狀態：{on, ended, starts, ends, balance, today, caps, run:{best,runs}, poke:{holes:[{hole,prize..}], info, lines}, lamp:{...}, gear, converted}
create or replace function public.park_cny_me()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_cny_cfg; v_today date := public.park_today(); v_new int[] := '{}';
begin
  select * into c from public.park_cny_cfg where id = 1;
  if v_me is not null then
    perform pg_advisory_xact_lock(hashtext('park_cny:' || v_me::text));
    perform public.park_cny_sync(v_me);
    perform public.park_cny_convert(v_me);
    v_new := public.park_cny_lamp_grant(v_me);
    perform public.park_cny_gift_grant(v_me);
  end if;
  return jsonb_build_object(
    'on', v_today between c.starts and c.ends, 'ended', v_today > c.ends and v_today <= c.ends + 14, 'starts', c.starts, 'ends', c.ends,
    'cny', jsonb_build_object('from', c.cny_from, 'to', c.cny_to, 'on', v_today between c.cny_from and c.cny_to, 'double', c.double_day, 'double_on', v_today = c.double_day),
    'balance', case when v_me is null then 0 else public.park_cny_balance(v_me) end,
    'today', (select coalesce(jsonb_object_agg(k, coalesce((select sum(amount) from public.park_cny_ledger
                 where student_id = v_me and kind = k and day = v_today), 0)), '{}') from unnest(array['run', 'learn', 'daily', 'pet']) k),
    'caps', jsonb_build_object('run', public.park_cny_cap('run', v_today), 'learn', 20, 'daily', 5, 'pet', 3),
    'run', coalesce((select jsonb_build_object('best', best, 'runs', runs) from public.park_cny_run where student_id = v_me), '{"best":0,"runs":0}'),
    'poke', jsonb_build_object(
      'holes', coalesce((select jsonb_agg(public.park_cny_prize(b.layout[p.hole]) || jsonb_build_object('hole', p.hole, 'how', p.how) order by p.hole)
                 from public.park_cny_pokes p join public.park_cny_board b on b.student_id = p.student_id where p.student_id = v_me), '[]'),
      'left', (select coalesce(jsonb_agg(public.park_cny_prize(x) order by x), '[]') from generate_series(1, 30) x
                where v_me is null or not exists (select 1 from public.park_cny_pokes p join public.park_cny_board b on b.student_id = p.student_id
                                                   where p.student_id = v_me and b.layout[p.hole] = x)),
      'lines', to_jsonb(case when v_me is null then '{}'::int[] else public.park_cny_lines(v_me) end),
      'info', case when v_me is null then '{}'::jsonb else public.park_cny_poke_info(v_me) end),
    'lamp', jsonb_build_object('total', public.park_cny_lamp_total(), 'tiers', to_jsonb(c.lamp_tiers), 'fresh', to_jsonb(v_new),
      'full', v_today >= c.lamp_full_from, 'full_from', c.lamp_full_from,
      'fw', jsonb_build_object('from', c.fw_from, 'to', c.fw_to, 'special', public.park_cny_lamp_total() >= c.lamp_tiers[5]),
      'got', coalesce((select jsonb_agg(tier order by tier) from public.park_cny_lamp_got where student_id = v_me), '[]'),
      'mine', coalesce((select sum(amount) from public.park_cny_ledger where student_id = v_me and amount > 0), 0),
      'mine_today', coalesce((select sum(amount) from public.park_cny_ledger where student_id = v_me and amount > 0 and day = v_today), 0)),
    'gift', case when v_me is null then null else public.park_cny_gift_state(v_me) end,
    'gear', coalesce((select jsonb_agg(item order by item) from public.park_student_furniture where student_id = v_me and item in ('acc-lion', 'acc-horns')), '[]'),
    'converted', (select jsonb_build_object('hb', -l.amount, 'coins', coalesce((select g.amount from public.park_coin_ledger g where g.student_id = v_me and g.source = 'cny-convert:' || c.ends), 0))
                    from public.park_cny_ledger l where l.student_id = v_me and l.source = 'convert:' || c.ends));
end;
$$;

-- 年獸峰一趟結束：p_hb 撿到幾個紅包（伺服器照每天 12 個上限發，初一 24）、p_dist 跑多遠（公尺）
create or replace function public.park_cny_run_done(p_hb int, p_dist int)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); c public.park_cny_cfg; v_got int := 0; v_n int; v_best int; v_amt int;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_cny_cfg where id = 1;
  perform pg_advisory_xact_lock(hashtext('park_cny:' || v_me::text));
  insert into public.park_cny_run as k (student_id, best, runs) values (v_me, greatest(coalesce(p_dist, 0), 0), 1)
  on conflict (student_id) do update set best = greatest(k.best, excluded.best), runs = k.runs + 1, updated_at = now()
  returning best, runs into v_best, v_n;
  if public.park_today() between c.starts and c.ends then
    if to_regprocedure('public.park_board_put(uuid,text,integer,jsonb)') is not null then
      perform public.park_board_put(v_me, 'nian-cny27', greatest(coalesce(p_dist, 0), 0), null);
    end if;
    v_amt := least(greatest(coalesce(p_hb, 0), 0), 40);
    if public.park_today() = c.double_day then v_amt := v_amt * 2; end if;   -- 初一紅包加倍
    v_got := public.park_cny_give(v_me, 'run:' || public.park_today() || ':' || v_n, 'run', v_amt, public.park_today());
  end if;
  return public.park_cny_me() || jsonb_build_object('got', v_got, 'best', v_best);
end;
$$;

-- 年貨大街：用紅包換商店的東西（park_shop_items／park_wear_items 的 snow_price 欄位＝活動貨幣價，過年活動期間就是紅包）
create or replace function public.park_cny_buy(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_si public.park_shop_items; c public.park_cny_cfg;
begin
  if v_me is null then raise exception '請先登入學生帳號'; end if;
  select * into c from public.park_cny_cfg where id = 1;
  if public.park_today() < c.starts then raise exception '過年活動 1/21 才開始'; end if;
  if public.park_today() > c.ends then raise exception '過年活動結束了'; end if;
  perform pg_advisory_xact_lock(hashtext('park_cny:' || v_me::text));
  -- 衣服的 snow_price 是聖誕雪花價（聖誕衣服），不能用紅包換；年貨大街只有 park_shop_items 裡 1/21～2/20 開賣的
  select * into v_si from public.park_shop_items where code = p_code and active and snow_price is not null;
  if v_si.code is null then raise exception '這個不能用紅包換'; end if;
  if v_si.sale_from is null or v_si.sale_from < c.starts or v_si.sale_from > c.ends then raise exception '這個不是年貨大街的東西'; end if;
  if public.park_today() < v_si.sale_from then raise exception '「%」還沒開賣', v_si.name; end if;
  if public.park_today() > least(c.ends, coalesce(v_si.sale_to, c.ends)) then raise exception '過年活動結束了'; end if;
  if v_si.cat in ('furn', 'theme') and exists (select 1 from public.park_student_furniture where student_id = v_me and item = v_si.ref) then
    raise exception '你已經有「%」了', v_si.name;
  end if;
  if public.park_cny_balance(v_me) < v_si.snow_price then raise exception '紅包不夠，去年獸峰或島上冒險多收集一點吧'; end if;
  insert into public.park_cny_ledger (student_id, source, kind, amount) values (v_me, 'buy:' || p_code, 'buy', -v_si.snow_price);
  if v_si.cat = 'frame' then insert into public.park_student_rewards (student_id, reward) values (v_me, v_si.ref) on conflict do nothing;
  else insert into public.park_student_furniture (student_id, item) values (v_me, v_si.ref) on conflict do nothing; end if;
  return public.park_shop() || jsonb_build_object('bought', v_si.name, 'snow', public.park_cny_balance(v_me));
end;
$$;

-- 年貨大街的商品（1/18 預告、1/21 開賣、2/20 下架；買到的一直留著）。snow_price＝紅包價
insert into public.park_shop_items (code, cat, ref, name, art, blurb, price, months, sort, sale_from, sale_to, snow_price, snow_only) values
  ('theme-cny',          'theme', 'theme-cny',      '年節廟埕',   'img/pet/land2/s-cny.webp',              '整座島變成熱鬧的過年廟埕', 400, null, 600, '2027-01-21', '2027-02-20', 40, false),
  ('furn-cny-door',      'furn',  'cny-door',       '春聯大門',   'img/pet/furniture/cny-door.webp',      '貼好春聯，好運進門',        120, null, 601, '2027-01-21', '2027-02-20', 12, false),
  ('furn-cny-lanterns',  'furn',  'cny-lanterns',   '紅燈籠串',   'img/pet/furniture/cny-lanterns.webp',  '一整排紅燈籠',              100, null, 602, '2027-01-21', '2027-02-20', 10, false),
  ('furn-cny-skylantern','furn',  'cny-skylantern', '小天燈',     'img/pet/furniture/cny-skylantern.webp','寫下新年願望',               80, null, 603, '2027-01-21', '2027-02-20',  8, false),
  ('furn-cny-lion',      'furn',  'cny-lion',       '舞獅擺飾',   'img/pet/furniture/cny-lion.webp',      '咚咚鏘！舞獅來拜年',         250, null, 604, '2027-01-21', '2027-02-20', 25, false),
  ('furn-cny-ricecake',  'furn',  'cny-ricecake',   '年糕小攤',   'img/pet/furniture/cny-ricecake.webp',  '甜甜的年糕和發糕',           180, null, 605, '2027-01-21', '2027-02-20', 18, false),
  ('furn-cny-ingot',     'furn',  'cny-ingot',      '金元寶推車', 'img/pet/furniture/cny-ingot.webp',     '紅包限定：只能用紅包換',       1, null, 606, '2027-01-21', '2027-02-20', 30, true),
  ('furn-acc-horns',     'furn',  'acc-horns',      '夥伴羊角',   'img/cny/acc-horns.webp',               '紅包限定：夥伴頭上戴一對小羊角', 1, null, 607, '2027-01-21', '2027-02-20', 25, true)
on conflict (code) do update set name = excluded.name, art = excluded.art, blurb = excluded.blurb, price = excluded.price, sort = excluded.sort,
  sale_from = excluded.sale_from, sale_to = excluded.sale_to, snow_price = excluded.snow_price, snow_only = excluded.snow_only;
-- 2027-01-01 Chuck：年節廟埕改成戳戳樂戳滿 7 次送，不在年貨大街賣
update public.park_shop_items set active = false where code = 'theme-cny';

revoke all on function public.park_cny_cap(text, date), public.park_cny_balance(uuid), public.park_cny_give(uuid, text, text, int, date),
  public.park_cny_sync(uuid), public.park_cny_poke_info(uuid), public.park_cny_lines(uuid), public.park_cny_convert(uuid),
  public.park_cny_lamp_grant(uuid) from public, anon, authenticated;
grant execute on function public.park_cny_me(), public.park_cny_run_done(int, int), public.park_cny_poke(int, boolean),
  public.park_cny_buy(text), public.park_cny_lamp_total(), public.park_cny_gift_pick(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 遊玩紀錄：年獸峰（nian）、戳戳樂（poke）算「過年活動」（park_playlog.sql 同步改）
-- -----------------------------------------------------------------------------
create or replace function public.park_play_fac(p_facility text, p_place text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case when p_facility <> 'park' then p_facility
              when p_place = 'pet' then 'pet'
              when p_place in ('ski', 'advent') then 'xmas'
              when p_place in ('nian', 'poke') then 'cny'
              else 'park' end;
$$;
create or replace function public.park_facility_name(p_code text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case when p_code = 'park' then '樂園大廳'
              when p_code = 'pet' then '寵物島'
              when p_code = 'xmas' then '聖誕活動'
              when p_code = 'cny' then '過年活動'
              else coalesce((select f.name from public.park_facilities f where f.code = p_code), p_code) end;
$$;
