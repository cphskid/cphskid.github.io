-- 分享追蹤：聖誕卡寄了幾次、誰掃卡片上的 QR code 進來、進來後有沒有註冊（2026-12-01 Chuck：要驗證聖誕卡的效果）
-- 套在 park_accounts.sql 之後。只加表、加函式，可以重複執行。
--
-- 做法：
--   1. 每個學生一組邀請碼（park_ref_codes，6 碼，看不出是誰）。卡片上的 QR 網址＝/?q=碼，分享文字的網址＝/?t=碼（src 記 q / t）。
--   2. 每寄一次聖誕卡記一筆（park_card_log：分享 / 存圖 / 不能分享改存圖、哪張卡面）。
--   3. 有人帶著碼進站記一筆（park_ref_visits：同一台裝置同一個碼一天只算一次；不用登入也能記）。
--   4. 這台裝置之後註冊（學生或老師／家長），把來源記到 park_signup_src（每個帳號只記一次，而且只收剛註冊 1 小時內的帳號）。
-- 都只有管理員從後台 SQL 看得到（表全部 revoke，函式只回自己的東西）。

create table if not exists public.park_ref_codes (
  code       text primary key,
  student_id uuid not null unique references public.students(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.park_ref_codes enable row level security;
revoke all on public.park_ref_codes from public, anon, authenticated;

create table if not exists public.park_card_log (
  id         bigint generated always as identity primary key,
  student_id uuid not null references public.students(id) on delete cascade,
  mode       text not null check (mode in ('share', 'save', 'fallback')),
  card       int,
  at         timestamptz not null default now()
);
create index if not exists park_card_log_at on public.park_card_log (at);
create index if not exists park_card_log_student on public.park_card_log (student_id, at);
alter table public.park_card_log enable row level security;
revoke all on public.park_card_log from public, anon, authenticated;

create table if not exists public.park_ref_visits (
  id         bigint generated always as identity primary key,
  code       text not null,
  src        text not null,
  visitor    text not null,
  day        date not null default (now() at time zone 'Asia/Taipei')::date,
  at         timestamptz not null default now(),
  unique (visitor, code, day)
);
create index if not exists park_ref_visits_code on public.park_ref_visits (code, at);
alter table public.park_ref_visits enable row level security;
revoke all on public.park_ref_visits from public, anon, authenticated;

create table if not exists public.park_signup_src (
  account    text primary key,                       -- 's:<學生 id>' 或 't:<老師 user_id>'
  kind       text not null check (kind in ('student', 'staff')),
  code       text not null,
  src        text not null,
  visitor    text,
  first_seen timestamptz,                            -- 這台裝置第一次帶這個碼進站的時間
  at         timestamptz not null default now()
);
create index if not exists park_signup_src_code on public.park_signup_src (code);
alter table public.park_signup_src enable row level security;
revoke all on public.park_signup_src from public, anon, authenticated;

-- 自己的邀請碼（沒有就開一組）
create or replace function public.park_ref_code_me()
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id(); v_code text; i int;
begin
  if v_me is null then return null; end if;
  select code into v_code from public.park_ref_codes where student_id = v_me;
  if v_code is not null then return v_code; end if;
  for i in 1..20 loop
    -- 不用 0 O 1 I L，孩子念給別人聽也不會搞混
    select string_agg(substr('23456789abcdefghjkmnpqrstuvwxyz', 1 + floor(random() * 31)::int, 1), '') into v_code from generate_series(1, 6);
    begin
      insert into public.park_ref_codes (code, student_id) values (v_code, v_me);
      return v_code;
    exception when unique_violation then
      select code into v_code from public.park_ref_codes where student_id = v_me;   -- 同時開了兩次
      if v_code is not null then return v_code; end if;
    end;
  end loop;
  return null;
end;
$$;

-- 寄出一張聖誕卡（每次都記；一個人一天最多記 50 筆）
create or replace function public.park_card_sent(p_mode text, p_card int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_me uuid := public.current_student_id();
begin
  if v_me is null or p_mode not in ('share', 'save', 'fallback') then return; end if;
  if (select count(*) from public.park_card_log where student_id = v_me and at > now() - interval '1 day') >= 50 then return; end if;
  insert into public.park_card_log (student_id, mode, card) values (v_me, p_mode, case when p_card between 1 and 99 then p_card end);
end;
$$;

-- 帶著邀請碼進站（不用登入）。碼不存在就不記；同一台裝置同一個碼一天一筆
create or replace function public.park_ref_visit(p_code text, p_src text, p_visitor text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text := lower(left(coalesce(p_code, ''), 12));
begin
  if p_visitor is null or length(p_visitor) not between 8 and 64 then return; end if;
  if not exists (select 1 from public.park_ref_codes where code = v_code) then return; end if;
  insert into public.park_ref_visits (code, src, visitor) values (v_code, case when p_src in ('q', 't') then p_src else 'o' end, p_visitor)
  on conflict do nothing;
end;
$$;

-- 剛註冊完記來源（學生或老師／家長；帳號建立超過 1 小時就不收，避免舊帳號亂記）
create or replace function public.park_signup_note(p_code text, p_src text, p_visitor text, p_first_seen timestamptz)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text := lower(left(coalesce(p_code, ''), 12)); v_st uuid := public.current_student_id(); v_born timestamptz; v_acc text; v_kind text;
begin
  if not exists (select 1 from public.park_ref_codes where code = v_code) then return; end if;
  if v_st is not null then
    select created_at into v_born from public.students where id = v_st;
    v_acc := 's:' || v_st; v_kind := 'student';
    -- 自己掃自己的卡不算
    if exists (select 1 from public.park_ref_codes where code = v_code and student_id = v_st) then return; end if;
  else
    select created_at into v_born from public.teachers where user_id = auth.uid();
    v_acc := 't:' || auth.uid(); v_kind := 'staff';
  end if;
  if v_born is null or v_born < now() - interval '1 hour' then return; end if;
  insert into public.park_signup_src (account, kind, code, src, visitor, first_seen)
  values (v_acc, v_kind, v_code, case when p_src in ('q', 't') then p_src else 'o' end, left(p_visitor, 64),
          case when p_first_seen between now() - interval '60 days' and now() then p_first_seen end)
  on conflict do nothing;
end;
$$;

revoke all on function public.park_ref_code_me(), public.park_card_sent(text, int), public.park_ref_visit(text, text, text),
  public.park_signup_note(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.park_ref_code_me(), public.park_card_sent(text, int), public.park_signup_note(text, text, text, timestamptz) to authenticated;
grant execute on function public.park_ref_visit(text, text, text) to anon, authenticated;

-- 管理員看成效（SQL Editor 跑）：
--   select (select count(*) from park_card_log) 寄出次數, (select count(distinct student_id) from park_card_log) 寄的人,
--          (select count(distinct visitor) from park_ref_visits) 掃碼進站裝置, (select count(*) from park_signup_src) 註冊;
