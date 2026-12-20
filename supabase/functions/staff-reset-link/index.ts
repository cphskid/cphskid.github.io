// 大人重設密碼連結：檢查 park_staff_reset_links（自訂天數），有效就當場產一條 Supabase 重設連結並轉過去，登入後台
const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE = 'https://timepark.ciyulab.com/';
const page = (msg: string) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>時空冒險樂園</title>
<body style="font-family:sans-serif;max-width:480px;margin:40px auto;padding:0 16px;line-height:1.7"><h2>時空冒險樂園</h2><p>${msg}</p>
<p><a href="${SITE}teacher.html">到老師／家長後台</a>｜有問題請寫信到 timepark@ciyulab.com</p></body>`,
  { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } });
Deno.serve(async (req) => {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[0-9a-f]{48}$/.test(t)) return page('這個連結不完整，請從信裡再按一次。');
  const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  const r = await fetch(`${URL_}/rest/v1/rpc/park_staff_link_use`, { method: 'POST', headers: h, body: JSON.stringify({ p_token: t }) });
  const email = r.ok ? await r.json() : null;
  if (!email) return page('這個連結已經過期或用完了。請寫信到 timepark@ciyulab.com，我們再寄一次給您。');
  const g = await fetch(`${URL_}/auth/v1/admin/generate_link`, { method: 'POST', headers: h,
    body: JSON.stringify({ type: 'recovery', email, redirect_to: `${SITE}${URL_.includes('dshggoumgqzpmzrpedyl') ? 'dev/' : ''}teacher.html?pwreset=1` }) });
  const j = g.ok ? await g.json() : null;
  const link = j?.action_link ?? j?.properties?.action_link;
  if (!link) return page('系統暫時出了點問題，請稍後再按一次信裡的連結。');
  return new Response(null, { status: 302, headers: { Location: link, 'Cache-Control': 'no-store' } });
});
