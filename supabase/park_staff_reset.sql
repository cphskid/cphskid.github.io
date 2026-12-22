-- 老師／家長（大人）忘記密碼：寄一條「設定新密碼」連結
--
-- 為什麼不用 Supabase 內建的重設信：
--   1. 專案沒設自訂 SMTP，內建信只寄得到 Supabase 專案成員；
--   2. 內建連結有效時間全站共用（mailer_otp_exp，1 小時），不能單獨拉長。
-- 做法：我們自己發一個隨機 token（只存 sha256），信走 park_mail_send（Resend）。
-- 點信裡的連結 → Edge Function staff-reset-link 檢查 token → 302 到 teacher.html?setpw=<token>（還沒登入），
-- 畫面只有「設定新密碼」；送出時 POST 給同一支 Edge Function，在伺服器改密碼，再請他用新密碼登入（見檔尾 2026-12-22 改版）。
--
-- 三個入口：
--   park_staff_forgot(email)                自己按「忘記密碼」（anon 可叫；1 天有效；限次數；不透露帳號存不存在）
--   park_admin_staff_reset(user_id, days)   管理員在「開班帳號」表按「寄重設連結」（預設 7 天）
--   park_staff_reset_issue(...)             底層，只給上面兩個與 SQL Editor 用
--
-- 依賴：park_mail.sql（park_mail_send、park_mail_html、park_mail_esc、park_mail_config.fn_url）
-- 部署 Edge Function：supabase/functions/staff-reset-link（verify_jwt=false）
-- 可重跑。

create table if not exists public.park_staff_reset_links (
  id bigserial primary key,
  token_hash text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  max_uses int not null default 3,
  uses int not null default 0,
  created_at timestamptz not null default now(),
  created_by text,               -- 'self'＝自己按忘記密碼；'admin:<名字>'＝管理員寄的
  last_used_at timestamptz
);
create index if not exists park_staff_reset_links_user on public.park_staff_reset_links (user_id, created_at desc);
alter table public.park_staff_reset_links enable row level security;
revoke all on public.park_staff_reset_links from anon, authenticated;

-- Edge Function 用：檢查連結、記一次使用，回傳帳號 email（無效回 null）
create or replace function public.park_staff_link_use(p_token text)
returns text language plpgsql security definer set search_path = public, auth as $$
declare v public.park_staff_reset_links; v_mail text;
begin
  select * into v from public.park_staff_reset_links
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if v.id is null or v.expires_at < now() or v.uses >= v.max_uses then return null; end if;
  select u.email into v_mail from auth.users u where u.id = v.user_id;
  if v_mail is null then return null; end if;
  update public.park_staff_reset_links set uses = uses + 1, last_used_at = now() where id = v.id;
  return v_mail;
end $$;
revoke all on function public.park_staff_link_use(text) from public, anon, authenticated;
grant execute on function public.park_staff_link_use(text) to service_role;

-- Edge Function 的網址：跟 send-mail 同一個專案
create or replace function public.park_staff_reset_fn()
returns text language sql stable security definer set search_path = public as $$
  select regexp_replace(fn_url, '/send-mail/?$', '/staff-reset-link') from public.park_mail_config where id = 1
$$;
revoke all on function public.park_staff_reset_fn() from public, anon, authenticated;

-- 底層：開一條連結並寄信。p_fn_base 給 null 就用 park_staff_reset_fn()。
-- 舊版是 4 個參數（12/20 先上正式寄給一位家長），先拿掉再建。
drop function if exists public.park_staff_reset_issue(text, int, text, text);
create or replace function public.park_staff_reset_issue(p_email text, p_days int, p_fn_base text default null, p_by text default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid; v_name text; v_tok text; v_url text; v_days int := greatest(1, least(coalesce(p_days, 1), 14)); v_why text;
begin
  select u.id into v_uid from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_uid is null then raise exception '找不到這個 email 的帳號'; end if;
  select t.display_name into v_name from public.teachers t where t.user_id = v_uid;
  if not found then raise exception '這個 email 不是老師／家長帳號'; end if;
  v_tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.park_staff_reset_links (token_hash, user_id, expires_at, created_by)
  values (encode(extensions.digest(v_tok, 'sha256'), 'hex'), v_uid, now() + make_interval(days => v_days), p_by);
  v_url := coalesce(p_fn_base, public.park_staff_reset_fn()) || '?t=' || v_tok;
  v_why := case when p_by = 'self' then '收到您在樂園按「忘記密碼」的通知' else '收到您忘記樂園後台密碼的通知' end;
  perform public.park_mail_send(lower(btrim(p_email)), '時空冒險樂園：設定新的登入密碼',
    public.park_mail_html('設定新的登入密碼',
      '<p>' || coalesce(public.park_mail_esc(v_name), '您') || ' 您好，' || v_why || '。請按下面的按鈕，會打開「設定新密碼」的畫面。</p>'
      || '<p>設一組新密碼（至少 8 個字）後，再用 email 加新密碼重新登入一次就好。</p>'
      || '<p>這個連結 ' || v_days || ' 天內有效，最多可以用 3 次。如果不是您要求的，不用理這封信，原本的密碼不會改。</p>',
      '設定新密碼', v_url), 'login_link');
  return jsonb_build_object('ok', true, 'expires_days', v_days);
end $$;
revoke all on function public.park_staff_reset_issue(text, int, text, text) from public, anon, authenticated;

-- 自己按「忘記密碼」：一律回 {ok:true}，不說帳號存不存在
--   同一個帳號 5 分鐘內只寄一次、一天最多 3 次；全站一小時最多 30 封
create or replace function public.park_staff_forgot(p_email text)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare v_mail text := lower(btrim(coalesce(p_email, ''))); v_uid uuid;
begin
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'email 看起來不太對，再檢查一下'; end if;
  if (select count(*) from public.park_staff_reset_links where created_by = 'self' and created_at > now() - interval '1 hour') >= 30 then
    raise exception '現在要求的人太多了，請過一小時再試，或寫信到 timepark@ciyulab.com';
  end if;
  select u.id into v_uid from auth.users u join public.teachers t on t.user_id = u.id
   where lower(u.email) = v_mail and t.active;
  if v_uid is null then return jsonb_build_object('ok', true); end if;
  if exists (select 1 from public.park_staff_reset_links where user_id = v_uid and created_by = 'self' and created_at > now() - interval '5 minutes') then
    return jsonb_build_object('ok', true);   -- 剛寄過，不再寄，也不說
  end if;
  if (select count(*) from public.park_staff_reset_links where user_id = v_uid and created_by = 'self' and created_at > now() - interval '1 day') >= 3 then
    return jsonb_build_object('ok', true);
  end if;
  perform public.park_staff_reset_issue(v_mail, 1, null, 'self');
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.park_staff_forgot(text) from public;
grant execute on function public.park_staff_forgot(text) to anon, authenticated;

-- 管理員幫忙寄（開班帳號表的「寄重設連結」）
create or replace function public.park_admin_staff_reset(p_user uuid, p_days int default 7)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare v_mail text; v_me text; r jsonb;
begin
  if not public.is_admin() then raise exception '只有管理員可以寄'; end if;
  select u.email into v_mail from auth.users u where u.id = p_user;
  if v_mail is null then raise exception '這個帳號沒有 email'; end if;
  select display_name into v_me from public.teachers where user_id = auth.uid();
  r := public.park_staff_reset_issue(v_mail, coalesce(p_days, 7), null, 'admin:' || coalesce(v_me, ''));
  return r || jsonb_build_object('email', v_mail);
end $$;
revoke all on function public.park_admin_staff_reset(uuid, int) from public, anon;
grant execute on function public.park_admin_staff_reset(uuid, int) to authenticated;

-- 新密碼設好了：這個人手上還沒用完的連結全部作廢（teacher.html 設好密碼、登出前叫）
create or replace function public.park_staff_links_done()
returns void language sql security definer set search_path = public as $$
  update public.park_staff_reset_links set uses = max_uses where user_id = auth.uid() and uses < max_uses and expires_at > now()
$$;
revoke all on function public.park_staff_links_done() from public, anon;
grant execute on function public.park_staff_links_done() to authenticated;

-- 2026-12-22 改版：不再靠「點連結先登入、瀏覽器再改密碼」（iPhone 上會遇到 Auth session missing）。
-- 現在點連結只檢查、帶到 teacher.html?setpw=<token>；按「設定新密碼」時由 Edge Function 直接在伺服器改密碼。
-- 只檢查連結還能不能用（不算次數）
create or replace function public.park_staff_link_check(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.park_staff_reset_links
    where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and expires_at > now() and uses < max_uses)
$$;
revoke all on function public.park_staff_link_check(text) from public, anon, authenticated;
grant execute on function public.park_staff_link_check(text) to service_role;

-- 真的要改密碼了：連結有效就回 {user_id, email}，並把這個人所有還沒用完的連結作廢（無效回 null）
create or replace function public.park_staff_link_take(p_token text)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare v public.park_staff_reset_links; v_mail text;
begin
  select * into v from public.park_staff_reset_links
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') for update;
  if v.id is null or v.expires_at < now() or v.uses >= v.max_uses then return null; end if;
  select u.email into v_mail from auth.users u where u.id = v.user_id;
  if v_mail is null then return null; end if;
  update public.park_staff_reset_links set uses = max_uses, last_used_at = now()
   where user_id = v.user_id and uses < max_uses and expires_at > now();
  return jsonb_build_object('user_id', v.user_id, 'email', v_mail);
end $$;
revoke all on function public.park_staff_link_take(text) from public, anon, authenticated;
grant execute on function public.park_staff_link_take(text) to service_role;
