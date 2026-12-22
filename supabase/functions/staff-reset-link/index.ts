// 老師／家長「設定新密碼」連結（supabase/park_staff_reset.sql）。部署：verify_jwt=false。
//   GET  ?t=<token>          信裡的連結：檢查還能用（不算次數）→ 302 到 teacher.html?setpw=<token>
//   POST {t, password}       teacher.html 送出新密碼：作廢連結、在伺服器直接改密碼 → {ok, email}
// 不靠瀏覽器先登入（iPhone 上 recovery 登入常常沒接住，出現 Auth session missing）。
const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SITE = 'https://timepark.ciyulab.com/' + (URL_.includes('dshggoumgqzpmzrpedyl') ? 'dev/' : '');
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8' } });
// Supabase 預設網域會把 text/html 改成純文字，所以錯誤一律轉回樂園的「忘記密碼」頁，由那邊說明
const bad = () => new Response(null, { status: 302, headers: { Location: `${SITE}teacher.html?forgot=1&expired=1`, 'Cache-Control': 'no-store' } });
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) });
  return r.ok ? await r.json() : null;
};
const okTok = (t: unknown): t is string => typeof t === 'string' && /^[0-9a-f]{48}$/.test(t);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method === 'POST') {
    let b: { t?: unknown; password?: unknown } = {};
    try { b = await req.json(); } catch { /* 空的 */ }
    const pw = typeof b.password === 'string' ? b.password : '';
    if (!okTok(b.t)) return json({ error: '這個連結不完整，請從信裡再按一次' }, 400);
    if (pw.length < 8 || pw.length > 72) return json({ error: '密碼要 8 到 72 個字' }, 400);
    const who = await rpc('park_staff_link_take', { p_token: b.t });
    if (!who?.user_id) return json({ error: '這個連結已經過期或用過了，請到登入頁按「忘記密碼？」再寄一封' }, 400);
    const u = await fetch(`${URL_}/auth/v1/admin/users/${who.user_id}`, { method: 'PUT', headers: H, body: JSON.stringify({ password: pw }) });
    if (!u.ok) return json({ error: '密碼沒有改成功，請到登入頁按「忘記密碼？」再寄一封，或寫信到 timepark@ciyulab.com' }, 500);
    return json({ ok: true, email: who.email });
  }
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (!okTok(t)) return bad();
  if (!(await rpc('park_staff_link_check', { p_token: t }))) return bad();
  return new Response(null, { status: 302, headers: { Location: `${SITE}teacher.html?setpw=${t}`, 'Cache-Control': 'no-store' } });
});
