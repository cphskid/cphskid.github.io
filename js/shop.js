// 時光幣、每日任務、商店（資料庫在 supabase/park_coins.sql）。
//
// 地圖右上角「時光幣」、底部功能列「每日任務」：點了看餘額、本週冒險值、今天的每日任務（做到了自動入帳，打開樂園或照顧完寵物時跳通知；還沒入帳的也能按「領」；週末多一個，一週 5 天全做完有週獎勵）。
// 左下角護照上面一個「商店」：主角（換裝間的衣服）、寵物（點心）、傢俱（寵物島）、本月限定。
// 進樂園時，各遊戲新賺到的時光幣跳一次通知（「在島嶼開拓者賺了 130 時光幣！」）。
// 錢都是伺服器算的，這裡只負責顯示和按按鈕；資料庫還沒裝這份 SQL 時整個藏起來。
import * as auth from './auth.js';
import { wrapWallet } from './wallet-scroll.js';
import * as traveller from './traveller.js';
import * as passport from './passport.js';
import { sfx } from './audio.js';
import * as snow from './snow.js';
import * as cny from './cny.js';
// 商店「活動」分頁用哪種活動貨幣：聖誕活動開著用雪花；之後過年活動（js/cny.js）有資料就換成紅包「年貨大街」
const EV = () => (cny.state() && !snow.on()
  ? { cny: true, st: cny, IC: cny.HB, on: cny.on(), buy: auth.cny.buy, name: '紅包', sfx: 'SE-222' }
  : { cny: false, st: snow, IC: snow.SNOW, on: snow.on(), buy: auth.snow.buy, name: '雪花結晶', sfx: 'SE-20' });
const CNY_TAB = { id: 'event', name: '🧧 年貨大街', tip: '過年活動 1/21～2/20：可以用時光幣買，也可以用紅包換（金元寶推車、夥伴羊角只能用紅包換）。還沒開賣的可以先看，島的風格去寵物島按「裝扮」試套；買到的會一直留著' };
import * as boards from './boards.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COIN = '<img class="c" src="img/ui/coin.webp" alt="時光幣">';

const layer = $('#shop');
const chip = $('#coin-chip');
const btn = $('#shop-btn');
const taskBtn = $('#task-btn');
let hooks = { me: () => ({ kind: 'guest' }), toast: () => {}, go: () => {} };
let st = null;       // park_coins_me 的結果；不是學生、沒裝 SQL 是 null

export function init(h) { hooks = { ...hooks, ...h }; }

export async function load(w = hooks.me()) {
  st = null;
  auth.lounge.state = null;
  if (w.kind === 'student') {
    [st] = await Promise.all([auth.coins.me().catch(() => null), auth.lounge.me()]);   // 交誼廳這週第一次來就分同伴圈
  }
  paintHud();
  if (st?.fresh?.length) announce(st.fresh, st.auto);
  else autoDone(st?.auto);
  return st;
}

// 新手期（js/starter.js）每日任務先收起來
const starterOn = () => document.body.dataset.starter === 'on';
function canClaim() { return (st?.daily?.tasks ?? []).filter((t) => t.done && !t.claimed).length; }

function paintHud() {
  const on = !!st;
  chip.hidden = !on;
  btn.hidden = !on;
  if (!on) { taskBtn.hidden = true; return; }
  const n = canClaim();
  chip.innerHTML = `${COIN}<b>${st.balance}</b>`;
  chip.setAttribute('aria-label', `時光幣 ${st.balance}`);
  paintTasks(n);
}

// 底部功能列的「每日任務」：可以領＝紅色「領」跳動；還沒做完＝橘色剩幾個；全部領完＝綠色勾
function paintTasks(n = canClaim()) {
  const tasks = st?.daily?.tasks ?? [];
  taskBtn.hidden = !tasks.length;
  if (!tasks.length) return;
  const left = tasks.filter((t) => !t.done).length;
  const badge = $('.badge', taskBtn);
  const state = n ? 'claim' : left ? 'left' : 'all';
  taskBtn.dataset.state = state;
  badge.hidden = false;
  badge.textContent = n ? `${n}領` : left ? `剩${left}` : '✓';
  taskBtn.setAttribute('aria-label', n ? `每日任務：有 ${n} 個可以領時光幣` : left ? `每日任務：還有 ${left} 個沒完成` : '每日任務：今天都完成了');
}
taskBtn?.addEventListener('click', () => openWallet());

// 進樂園時跳一次「在哪裡賺了多少」
function announce(list, auto = null) {
  const total = list.reduce((n, x) => n + x.amount, 0);
  const where = list.map((x) => x.name ?? '樂園').join('、');
  hooks.toast(`🪙 你在${where}賺了 ${total} 時光幣！${auto?.amount ? `每日任務也自動拿到 ${auto.amount}！` : ''}`);
  if (auto?.amount) snowAfterDaily();
  boing();
  auth.coins.seen().catch(() => {});
}
function boing() {
  chip.classList.add('boing');
  setTimeout(() => chip.classList.remove('boing'), 1200);
}
// 每日任務全部做完：雪花 +5、月曆多一次補開機會都在伺服器算（park_snow_sync／park_snow_makeups），
// 這裡重讀雪花狀態，月曆的「補開」和雪花數字馬上變；有沒開到的格子就提醒一句（2026-12-04 Chuck 回報做完沒看到補開）
function snowAfterDaily() {
  // 過年活動：每日任務全做完紅包 +5、戳戳樂多一次補戳（park_cny_sync／park_cny_poke_info）
  if (cny.on() && (st?.daily?.tasks ?? []).every((t) => t.claimed)) {
    cny.refresh().then((s) => { if ((s?.poke?.info?.task_left ?? 0) > 0) setTimeout(() => hooks.toast('🧧 每日任務全部完成！紅包 +5，戳戳樂可以免費補戳 1 個洞'), 2600); });
  }
  if (!snow.on() || !(st?.daily?.tasks ?? []).every((t) => t.claimed)) return;
  snow.refresh().then((s) => {
    const a = s?.advent;
    if (a?.makeups > 0 && a.today > (a.opened?.filter((x) => x.day < a.today).length ?? 0) + 1) {
      setTimeout(() => hooks.toast(`🎄 每日任務全部完成！雪花 +5，降臨月曆可以補開 ${a.makeups} 格沒開到的`), 2600);
    }
  });
}
// 每日任務做到了伺服器自動入帳（park_daily_auto）：跳一句「完成了，拿到幾枚」，不用再按「領」
function autoDone(auto) {
  if (!auto?.amount) return;
  snowAfterDaily();
  const names = (auto.tasks ?? []).map((t) => `「${String(t).replace(/：.*$/, '')}」`).join('');
  hooks.toast(`✅ 每日任務${names}完成！自動拿到 ${auto.amount} 時光幣`);
  sfx('SE-20');
  boing();
}

function show(html) {
  layer.innerHTML = html;
  wrapWallet(layer);
  layer.hidden = false;
  layer.onclick = (e) => { if (e.target === layer) close(); };
  layer.querySelectorAll('[data-close]').forEach((b) => { b.onclick = close; });
}
export function close() { layer.hidden = true; layer.innerHTML = ''; }
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !layer.hidden) close(); });

// 換裝間買了衣服：餘額跟著變
addEventListener('park:coins', (e) => {
  if (st && e.detail?.balance != null) { st = { ...st, balance: e.detail.balance }; paintHud(); }
});

// 在樂園裡就做得到的任務（換裝、照顧寵物）做完馬上重讀，不用重新整理頁面才變「領」
let rechecking = null;
function recheck() {
  if (!st) return Promise.resolve(null);
  return rechecking ??= auth.coins.me()
    .then((s) => { if (s) { st = s; paintHud(); autoDone(s.auto); } return st; })
    .catch(() => st)
    .finally(() => { rechecking = null; });
}
addEventListener('park:traveller', () => { recheck(); });
addEventListener('park:pet-care', () => { recheck(); });

// ---------- 我的時光幣：餘額、本週冒險值、每日任務 ----------
export function openWallet(msg = null) {
  if (!st) return;
  paintWallet(msg);
  // 先畫手上的，再跟伺服器對一次（萬一在別的分頁或遊戲裡剛做完）
  if (!msg) recheck().then(() => { if (!layer.hidden && $('.wallet', layer)) paintWallet(); });
}
function paintWallet(msg = null) {
  const d = st.daily;
  const pct = Math.min(100, Math.round(st.week / st.goal * 100));
  const rows = d.tasks.map((t) => `<li class="${t.claimed ? 'got' : t.done ? 'ready' : ''}">
      <span class="tk">${t.claimed ? '✓' : ''}</span><b>${esc(t.name)}</b>
      ${t.claimed ? `<small>領過了</small>`
        : t.done ? `<button type="button" class="btn small coin" data-claim="${esc(t.code)}">${COIN}領 ${d.each}</button>`
        : t.go ? `<button type="button" class="ghost small" data-go="${esc(t.go)}">去</button>`
        : `<small>還沒做到</small>`}</li>`).join('');
  const w = d.week;
  const wk = w ? `<p class="wkdays">本週全勤 <span>${Array.from({ length: w.need }, (_, i) => `<i class="${i < w.days ? 'on' : ''}"></i>`).join('')}</span>
      ${w.got ? `<b>週獎勵 ${w.reward} 領到了！</b>` : `<small>${Math.min(w.days, w.need)} / ${w.need} 天，滿 ${w.need} 天再拿 ${w.reward}</small>`}</p>` : '';
  show(`<div class="wallet" role="dialog" aria-modal="true" aria-label="我的時光幣">
    <button class="x" data-close aria-label="關閉"></button>
    <h2>我的時光幣</h2>
    <div class="bal">${COIN}<b>${st.balance}</b></div>
    <h3>本週冒險值 <small>這週新賺到的時光幣，週一重新算</small></h3>
    <div class="wk"><div class="bar"><i style="width:${pct}%"></i></div><b>${st.week} / ${st.goal}</b>
      ${myClasses().length ? '<button type="button" class="ghost small" data-board>🏆 班級排行</button>' : ''}</div>
    ${starterOn() ? '<h3>新手手冊 <small>新手期間先照手冊走，翻完七頁就換成每日任務</small></h3><p class="tip"><button type="button" class="ghost small" data-guide>📖 打開新手手冊</button></p>'
      : `<h3>今天的任務 <small>每個 ${d.each}，全部完成再加 ${d.bonus}${d.weekend ? '；週末多一個加碼' : ''}；做到了自動拿</small></h3>
    <ul class="daily">${rows}</ul>
    ${wk}
    ${d.all ? '<p class="note ok">今天的任務都完成了，明天再來！</p>' : ''}`}
    ${msg ? `<p class="note ${msg[0]}">${esc(msg[1])}</p>` : ''}
    <p class="tip">去各座島過關、拿星星就會賺時光幣；重玩一整章也有，但一次比一次少。在寵物島照顧夥伴、釣魚，或把釣到的魚、收成的果子、烤好的點心賣給食材攤，也能賺一點。</p>
    <div class="row end"><button type="button" class="ghost" data-close>關閉</button>
      <button type="button" class="btn go" data-shop><img src="img/ui/shop.webp" alt="">去商店</button></div>
  </div>`);
  $('[data-shop]', layer).onclick = () => openShop();
  const gd = $('[data-guide]', layer);
  if (gd) gd.onclick = () => { close(); $('#guide-btn').click(); };
  layer.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { close(); hooks.go(b.dataset.go); }; });
  const bb = $('[data-board]', layer);
  if (bb) bb.onclick = () => openBoard();
  layer.querySelectorAll('[data-claim]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await auth.coins.claim(b.dataset.claim);
        st = { ...st, ...r };
        sfx('SE-20');
        paintHud();
        snowAfterDaily();
        const week = r.daily?.week?.got && !d.week?.got;
        paintWallet(['ok', week ? `領到 ${r.got} 時光幣，這週全勤拿到週獎勵！` : r.got > d.each ? `領到 ${r.got} 時光幣，今天全部完成！` : `領到 ${r.got} 時光幣！`]);
      } catch (err) {
        paintWallet(['bad', err.message]);
      }
    };
  });
}

// ---------- 班級排行：本週冒險值、進步之星、勳章牆 ----------
// 只列前 10 名（0 分的不列），自己不在前 10 就在最下面說「你是第幾名」。點一個人看他的名片。
const myClasses = () => hooks.me()?.classes ?? [];
let boardCode = null;
let boardKind = 'week';
const PODIUM = ['🥇', '🥈', '🥉'];
const KINDS = [
  { id: 'week', name: '本週冒險值', tip: '這週新賺到的時光幣，每週一重新比。', unit: (n) => `${COIN}${n}`,
    mine: (r) => `你這週 ${r.score} 冒險值，全班第 ${r.rank} 名，加油！`, none: '你這週還沒有冒險值，去島上玩一關就上榜了！' },
  { id: 'up', name: '進步之星', tip: '這週比上週多賺了多少，跟自己比。', unit: (n) => `<em class="up">+${n}</em>`,
    mine: (r) => `你這週比上週多了 ${r.score}，全班第 ${r.rank} 名！`, none: '這週再多玩一點，比上週多就上榜了！' },
  { id: 'medals', name: '勳章牆', tip: '樂園護照上總共拿到幾枚勳章。', unit: (n) => `<em class="md-n">🏅${n}</em>`,
    mine: (r) => `你有 ${r.score} 枚勳章，全班第 ${r.rank} 名！`, none: '還沒有勳章，去島上過一關就能拿到第一枚！' },
];
// 同伴圈（supabase/park_lounge.sql）：加入同伴圈的孩子多兩格「同伴圈」（這週同年級的夥伴，代碼 ~）和「全樂園」前 50 名（代碼 *）。
// 公共交誼廳（TRYIT）本身不列，交誼廳的孩子比的就是同伴圈
const LOUNGE = 'TRYIT';
function boardTabs() {
  const list = myClasses().filter((c) => c.code !== LOUNGE).map((c) => ({ code: c.code, name: c.name || c.code, primary: c.primary }));
  if (auth.lounge.state?.lounge) list.push({ code: '~', name: '同伴圈' }, { code: '*', name: '全樂園' });
  return list;
}
boards.setScopes(boardTabs);   // 活動排行榜（js/boards.js）用同一份範圍分頁
// 「活動」分頁（2026-12-03 共用活動排行榜）：有活動開著才出現；裡面再選哪個榜（雪橇峰、運動會各圖）
const EVENT_KIND = { id: 'event', name: '活動' };
let boardEvent = null;
// 切分頁不重建對話框（2026-11-06 Chuck：每點一下都像關掉再打開）：外框只在第一次打開時彈出來，
// 之後只換分頁的亮暗和下面的名單；載入時舊名單留著變淡。看過的分頁留 1 分鐘，切回去馬上出來。
const boardCache = new Map();   // 'code|kind' → { b, at }
const BOARD_TTL = 60_000;
const boardOpen = () => !layer.hidden && !!layer.querySelector(':scope > .wallet.board');
export async function openBoard(code = boardCode ?? boardTabs().find((c) => c.primary)?.code ?? boardTabs()[0]?.code, kind = boardKind) {
  if (!code) return;
  boardCode = code;
  boardKind = kind;
  const tabs = boardTabs();
  const evs = boardOpen() ? (boards.liveNow() ?? []) : await boards.live();
  const kindList = evs.length ? [...KINDS, EVENT_KIND] : KINDS;
  const k = kindList.find((x) => x.id === kind) ?? KINDS[0];
  if (!boardOpen()) {
    const cls = tabs.length > 1 ? `<nav class="tabs cls" aria-label="班級">${tabs.map((c) => `<button type="button" class="tab" data-cls="${esc(c.code)}">${esc(c.name)}</button>`).join('')}</nav>` : '';
    const kinds = `<nav class="tabs kinds" role="tablist" aria-label="比什麼">${kindList.map((x) => `<button type="button" role="tab" class="tab" data-kind="${x.id}">${x.name}</button>`).join('')}</nav>`;
    show(`<div class="wallet board" role="dialog" aria-modal="true" aria-label="班級排行"><button class="x" data-close aria-label="關閉"></button><h2>🏆 班級排行</h2>${cls}${kinds}<div class="evs"></div><div class="bbody"><p class="tip">排行載入中…</p></div></div>`);
    bindBoard();
  }
  layer.querySelectorAll('[data-cls]').forEach((t) => t.classList.toggle('on', t.dataset.cls === code));
  layer.querySelectorAll('[data-kind]').forEach((t) => { const on = t.dataset.kind === k.id; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
  if (k.id === 'event') return paintEventBoard(code, evs);
  const evBox = layer.querySelector('.evs');
  if (evBox) evBox.innerHTML = '';
  const body = layer.querySelector('.bbody');
  const key = `${code}|${k.id}`;
  const hit = boardCache.get(key);
  let b = hit && Date.now() - hit.at < BOARD_TTL ? hit.b : null;
  if (!b) {
    body.classList.add('busy');
    try { b = await auth.coins.board(code, k.id); } catch (err) {
      if (boardCode !== code || boardKind !== kind || !boardOpen()) return;
      body.classList.remove('busy');
      body.innerHTML = `<p class="note bad">${esc(err.message)}</p>`;
      return;
    }
    boardCache.set(key, { b, at: Date.now() });
    if (boardCode !== code || boardKind !== kind || !boardOpen()) return;   // 等的時候又切到別的分頁或關掉了
  }
  body.classList.remove('busy');
  // 全樂園榜：兩邊都有加入同伴圈的才點得開名片（伺服器給 card；舊伺服器沒給就都不能點）；名次的「全班」換成這個榜的名字
  const where = b.site ? '全樂園' : b.circle ? '同伴圈' : '全班';
  const canCard = (r) => r.me || !b.site || r.card;
  const rows = b.rows.map((r) => `<li class="${r.me ? 'me' : ''}${canCard(r) ? '' : ' nocard'}" ${canCard(r) ? `data-card="${esc(r.id)}"` : ''}>
      <span class="rk">${PODIUM[r.rank - 1] ?? r.rank}</span>
      ${passport.avatarHtml(r.look, r.frame, '', r.medal)}
      <b>${esc(r.nickname)}${r.me ? '<small>（你）</small>' : ''}</b>
      <small class="md">${r.medal ? esc(r.medal.name) : ''}</small>
      <span class="pt">${k.unit(r.score)}</span></li>`).join('');
  const mine = b.me && !b.rows.some((r) => r.me) ? `<p class="note">${b.me.rank ? k.mine(b.me).replace('全班', where) : k.none}</p>` : '';
  const about = b.site ? '全樂園前 50 名・' : b.circle ? `這週的同伴圈（${b.total} 人，每週一重新分）・` : `${esc(b.name || b.code)}・`;
  body.innerHTML = `<p class="tip">${about}${k.tip}頭像旁邊是每個人的代表勳章，點一下看名片。</p>
    ${rows ? `<ol class="rank">${rows}</ol>` : '<p class="tip">還沒有人上榜，第一個就是你！</p>'}
    ${mine}`;
  body.querySelectorAll('[data-card]').forEach((li) => { li.onclick = () => { close(); passport.openCard(li.dataset.card); }; });
}
// 活動分頁：上面一排選哪個榜，下面名單（js/boards.js 畫，跟班級排行同一個樣子）
async function paintEventBoard(code, evs) {
  if (!evs.some((e) => e.id === boardEvent)) boardEvent = evs[0]?.id;
  const evBox = layer.querySelector('.evs');
  if (evBox) {
    // 第一排：哪個活動（同一組算一個）；第二排：同一組裡有好幾個榜（運動會 4 張圖）才出現
    const grpOf = (e) => e.grp || e.id;
    const cur = evs.find((e) => e.id === boardEvent);
    const groups = evs.filter((e, i) => evs.findIndex((x) => grpOf(x) === grpOf(e)) === i);   // 每組拿第一個榜
    const sub = evs.filter((e) => grpOf(e) === grpOf(cur));
    evBox.innerHTML = `<nav class="tabs evtabs" aria-label="哪個活動">${groups.map((e) => `<button type="button" class="tab${grpOf(e) === grpOf(cur) ? ' on' : ''}" data-ev="${esc(e.id)}">${e.art ? `<img src="${esc(e.art)}" alt="">` : ''}${esc(e.grp_name || e.name)}</button>`).join('')}</nav>
      ${sub.length > 1 ? `<nav class="tabs evsub" aria-label="哪一個">${sub.map((e) => `<button type="button" class="tab${e.id === boardEvent ? ' on' : ''}" data-ev="${esc(e.id)}">${esc(e.name)}</button>`).join('')}</nav>` : ''}`;
    evBox.querySelectorAll('[data-ev]').forEach((t) => { t.onclick = () => { boardEvent = t.dataset.ev; openBoard(boardCode, 'event'); }; });
  }
  const body = layer.querySelector('.bbody');
  const want = boardEvent;
  body.classList.add('busy');
  let b;
  try { b = await boards.get(want, code); } catch (err) {
    if (boardCode !== code || boardKind !== 'event' || boardEvent !== want || !boardOpen()) return;
    body.classList.remove('busy');
    body.innerHTML = `<p class="note bad">${esc(err.message)}</p>`;
    return;
  }
  if (boardCode !== code || boardKind !== 'event' || boardEvent !== want || !boardOpen()) return;
  body.classList.remove('busy');
  body.innerHTML = `${boards.bodyHtml(b, { card: true })}<p class="tip">頭像旁邊是每個人的代表勳章，點一下看名片。</p>`;
  body.querySelectorAll('[data-card]').forEach((li) => { li.onclick = () => { close(); passport.openCard(li.dataset.card); }; });
}
function bindBoard() {
  layer.querySelectorAll('[data-cls]').forEach((t) => { t.onclick = () => openBoard(t.dataset.cls, boardKind); });
  layer.querySelectorAll('[data-kind]').forEach((t) => { t.onclick = () => openBoard(boardCode, t.dataset.kind); });
}

// ---------- 商店 ----------
const TABS = [
  { id: 'wear', name: '主角', tip: '時空旅人的衣服配件，買了在換裝間穿上' },
  { id: 'pet', name: '寵物', tip: '點心放進寵物的背包，餵了長得快' },
  { id: 'cook', name: '食材攤', tip: '寵物島烤點心、釣魚、澆果樹用的材料：配料讓點心效果變 4 小時、魚餌釣大魚、肥料讓果樹長快' },
  { id: 'furn', name: '傢俱', tip: '買了擺在寵物島上，寵物會去玩' },
  { id: 'theme', name: '島的風格', tip: '把整座寵物島換個樣子，買了在寵物島按「裝扮」換上' },
  { id: 'month', name: '本月限定', tip: '這個月才買得到，下個月就下架；買到的會一直留著' },
  // 活動商品（park_shop_items 有 sale_from 的）：開賣前先預告，風格可以去寵物島試套；有活動商品才出現這個分頁
  // 退貨（2026-12-02 問題回報 #115）：最近 24 小時有買東西才出現這個分頁
  { id: 'refund', name: '↩️ 退貨', tip: '買錯了嗎？買後 24 小時內、還沒在用的東西可以退，時光幣全部退回來。每天最多退 1 次，要想清楚喔！' },
  { id: 'event', name: '🎄 聖誕', tip: '聖誕活動 11/25～12/31：可以用時光幣買，也可以用雪花結晶換（麋鹿雪橇、麋鹿角髮箍只能用雪花換）。旅人的聖誕衣服點一下可以先看穿起來的樣子。還沒開賣的可以先看，島的風格去寵物島按「裝扮」試套；買到的會一直留著' },
];
let tab = 'wear';
// 主角分頁再分一層（Chuck 2026-12-04：帽子衣服全部混在一起不好找）：全部（照位置分段）／套裝（一套一段）／各位置
const WEAR_KINDS = [
  { id: 'all', name: '全部' },
  { id: 'set', name: '套裝' },
  { id: 'hat', name: '帽子頭飾' },
  { id: 'mask', name: '臉飾' },
  { id: 'top', name: '上衣' },
  { id: 'bottom', name: '褲子和鞋' },
  { id: 'hand', name: '手持' },
  { id: 'back', name: '背後' },
];
let wearKind = 'all';
let hideOwned = false;
let shop = null;
let refunds = null;  // park_shop_refunds：{ used_today, items:[{source,name,art,price,until,why,cat,ref}] }；舊伺服器沒有就是 null
const loadRefunds = () => (auth.coins.refunds ? auth.coins.refunds().then((r) => { refunds = r; }, () => { refunds = null; }) : Promise.resolve());
// 主角試穿：每個位置可以各試一件（slot → code），一次看整套搭起來的樣子；換分頁也留著，關掉商店才清掉
let tryOn = {};
let pick = null;     // 最後點的那件（「試穿整套」看它是哪一套）
const wearOn = (x) => { tryOn = { ...tryOn, [x.slot]: x.code }; pick = x.code; };

// 換小分類後：衣服已經被往上滑到分類列底下了，就捲回來讓第一件剛好接在分類列下面（沒滑下去就不動）
function scrollToGrid() {
  const f = $('.shop .wfilter', layer), g = $('.shop .wfilter ~ .grid', layer);
  if (!f || !g) return;
  const delta = g.getBoundingClientRect().top - f.getBoundingClientRect().bottom - 20;
  if (delta >= 0) return;
  const el = [$('.shop .body', layer), $('.shop', layer), layer].find((e) => e && e.scrollTop > 0);
  if (el) el.scrollTop = Math.max(0, el.scrollTop + delta);
}

export async function openShop(msg = null, startTab = null) {
  if (!st) return;
  if (startTab) tab = startTab;
  tryOn = {}; pick = null;
  show('<div class="shop loading" role="dialog" aria-modal="true" aria-label="商店"><p>商店開門中…</p></div>');
  try { [shop] = await Promise.all([auth.coins.shop(), snow.load(), cny.load(), loadRefunds()]); } catch (err) { show(`<div class="shop"><button class="x" data-close aria-label="關閉"></button><p class="note bad">${esc(err.message)}</p></div>`); return; }
  paintShop(msg);
}

function paintShop(msg = null) {
  // 食材攤：資料庫裡跟寵物點心一樣是 cat pet（ref cook-…），畫面另開一個分頁
  // 過年：聖誕衣服（衣服的 snow_price 一直在）回到「主角」分頁，活動分頁只放年貨大街的東西
  const ev = EV();
  const catOf = (x) => (x.cat === 'pet' && String(x.ref ?? x.code).startsWith('cook-') ? 'cook' : ev.cny && x.cat === 'event' && x.kind === 'wear' ? 'wear' : x.cat);
  const evItem = (x) => !ev.cny || (x.kind !== 'wear' && /cny|acc-horns/.test(x.code));   // 紅包只換年貨大街的（聖誕的 12/31 前還在架上）
  if (tab === 'refund' && !refunds?.items?.length) tab = 'wear';
  const tabItems = tab === 'refund' ? [] : shop.items.filter((x) => catOf(x) === tab);
  // 主角分頁：上面一排小分類，下面照分類分段
  const wearTab = tab === 'wear' && tabItems.some((x) => x.kind === 'wear');
  const kinds = wearTab ? WEAR_KINDS.map((k) => ({ ...k, list: tabItems.filter((x) => x.kind === 'wear' && (k.id === 'all' || (k.id === 'set' ? x.set : x.slot === k.id))) })).filter((k) => k.list.length) : [];
  if (wearTab && !kinds.some((k) => k.id === wearKind)) wearKind = 'all';
  const shown = (list) => (hideOwned ? list.filter((x) => !x.owned) : list);
  const items = wearTab ? shown(kinds.find((k) => k.id === wearKind).list) : tabItems;
  const t = tab === 'event' && ev.cny ? CNY_TAB : TABS.find((x) => x.id === tab);
  const look = traveller.state()?.look ?? null;
  const wearing = Object.values(tryOn).map((c) => shop.items.find((x) => x.kind === 'wear' && x.code === c)).filter(Boolean);
  const last = pick && shop.items.find((x) => x.kind === 'wear' && x.code === pick);
  const setItems = last?.set ? shop.items.filter((x) => x.kind === 'wear' && x.set === last.set) : [];
  const setAll = setItems.length > 1 && !setItems.every((x) => tryOn[x.slot] === x.code);
  const unpaid = wearing.filter((x) => !x.owned && !x.snow_only).reduce((n, x) => n + (x.price ?? 0), 0);
  const doll = items.some((x) => x.kind === 'wear') && look ? `<div class="try">${traveller.dollHtml({ ...look, ...tryOn }, 'big')}
      <div class="tryinfo"><small>${wearing.length ? `試穿中：${wearing.map((x) => esc(x.name)).join('、')}${unpaid ? `（還沒買的共 ${unpaid} 幣）` : ''}` : '點衣服就能試穿，可以一次穿好幾件，再點一次脫掉'}</small>
      ${setAll || wearing.length ? `<span class="trybtns">${setAll ? `<button type="button" class="chipbtn" data-tryset>試穿整套「${esc(last.blurb || '這套')}」</button>` : ''}${wearing.length ? '<button type="button" class="chipbtn ghosty" data-tryoff>全部脫掉</button>' : ''}</span>` : ''}</div></div>` : '';
  // 長得很像的兩種雪地風格（#139：買了雪夜木屋，以為聖誕分頁的雪花聖誕村是同一個還能再買）：說清楚是不同的
  const LOOKALIKE = { 'theme-snow': '（跟聖誕分頁的「雪花聖誕村」是不同的風格）', 'theme-xmas': '（跟「雪夜木屋」是不同的風格，這個有聖誕樹和拐杖糖）' };
  const card = (x) => {
    const own = x.owned && x.kind !== 'pet';
    if (LOOKALIKE[x.code] && !String(x.blurb).includes('不同')) x = { ...x, blurb: `${x.blurb ?? ''}${LOOKALIKE[x.code]}` };
    const art = x.kind === 'frame' ? passport.avatarHtml(look ?? undefined, x.ref, 'art')
      : `<img class="art" src="${esc(x.art)}" alt="" loading="lazy">`;
    return `<div class="sitem${own ? ' own' : ''}${x.kind === 'wear' && tryOn[x.slot] === x.code ? ' on' : ''}" ${x.kind === 'wear' ? `data-look="${esc(x.code)}"` : ''}>
      ${art}
      <b>${esc(x.name)}</b><small>${esc(x.blurb)}${x.qty ? `・背包裡有 ${x.qty} 個` : ''}</small>
      ${own ? '<span class="have">已經有了</span>'
        : x.soon ? `<button type="button" class="btn small coin" disabled title="${esc(x.soon)} 才開賣">${x.snow_only ? `${ev.IC}${x.snow}` : `${COIN}${x.price}`}・${esc(x.soon)} 開賣</button>`
        : `${x.snow_only ? '' : `<button type="button" class="btn small coin" data-buy="${esc(x.code)}" ${st.balance < x.price ? 'disabled' : ''}>${COIN}${x.price}</button>`}${x.snow && evItem(x)
            ? `<button type="button" class="btn small coin snowbuy${ev.cny ? ' cny' : ''}" data-snowbuy="${esc(x.code)}" ${(ev.st.state()?.balance ?? 0) < x.snow || !ev.on ? 'disabled' : ''}>${ev.IC}<span>${x.snow}</span></button>` : ''}`}
    </div>`;
  };
  const left = (x) => { const h = Math.max(0, (new Date(x.until) - Date.now()) / 3600000); return h >= 1 ? `還可以退 ${Math.floor(h)} 小時` : `再 ${Math.max(1, Math.ceil(h * 60))} 分鐘就不能退`; };
  const rcard = (x) => `<div class="sitem refund${x.why ? ' cant' : ''}">
      ${x.cat === 'frame' ? passport.avatarHtml(look ?? undefined, x.ref, 'art') : `<img class="art" src="${esc(x.art ?? '')}" alt="" loading="lazy">`}
      <b>${esc(x.name)}</b><small>花了 ${x.price} 幣・${left(x)}</small>
      ${x.why ? `<span class="have">${esc(x.why)}</span>`
        : `<button type="button" class="btn small coin" data-refund="${esc(x.source)}" ${refunds.used_today ? 'disabled' : ''}>退回 ${x.price} 幣</button>`}
    </div>`;
  const refundBody = tab === 'refund' ? `${refunds.used_today ? '<p class="note">今天已經退過 1 次了，明天再來退。</p>' : ''}<div class="grid">${refunds.items.map(rcard).join('')}</div>` : '';
  // 小分類列：每顆放一件代表衣服的小圖＋件數（不用 emoji）
  const thumbOf = (k) => (k.id === 'all' || k.id === 'set' ? null : k.list[0]?.art);
  const filterBar = wearTab ? `<div class="wfilter"><nav class="wkinds" aria-label="主角衣服分類">${kinds.map((k) => `<button type="button" class="wkind${k.id === wearKind ? ' on' : ''}" aria-pressed="${k.id === wearKind}" data-wkind="${k.id}">${thumbOf(k) ? `<img src="${esc(thumbOf(k))}" alt="">` : ''}<span>${k.name}</span><em>${shown(k.list).length}</em></button>`).join('')}<button type="button" class="wown${hideOwned ? ' on' : ''}" aria-pressed="${hideOwned}" data-wown><i></i>只看還沒有的</button></nav></div>` : '';
  // 全部＝照位置一段一段；套裝＝一套一段（段頭可以直接試穿整套）；單一位置＝不分段
  const wearGrid = () => {
    if (wearKind === 'all') return WEAR_KINDS.filter((k) => !['all', 'set'].includes(k.id)).map((k) => { const l = items.filter((x) => x.slot === k.id); return l.length ? `<h3 class="ghead">${k.name}<small>${l.length} 件</small></h3>${l.map(card).join('')}` : ''; }).join('');
    if (wearKind === 'set') {
      const sets = [...new Set(items.map((x) => x.set))];
      return sets.map((sc) => {
        const all = tabItems.filter((x) => x.kind === 'wear' && x.set === sc);
        const l = items.filter((x) => x.set === sc);
        const left = all.filter((x) => !x.owned).reduce((n, x) => n + (x.price ?? 0), 0);
        const on = all.every((x) => tryOn[x.slot] === x.code);
        return `<h3 class="ghead set">${esc(all[0].blurb || '套裝')}<small>${all.length} 件${left ? `・還沒買的共 ${left} 幣` : '・整套都有了'}</small>${look ? `<button type="button" class="chipbtn${on ? ' ghosty' : ''}" data-tryset2="${esc(sc)}">${on ? '脫掉這套' : '試穿整套'}</button>` : ''}</h3>${l.map(card).join('')}`;
      }).join('');
    }
    return items.map(card).join('');
  };
  const empty = tab === 'month' ? '這個月沒有限定商品，下個月再來看看。' : '還沒有東西。';
  // 買完、點衣服重畫時留在原本捲到的地方（回報 #95：每次買完跳回最上面要再往下滑）；換分頁才回最上面
  const keep = layer.querySelector('.shop')?.dataset.cur === tab
    ? ['.shop', '.shop .body'].map((q) => [q, layer.querySelector(q)?.scrollTop ?? 0]).concat([['', layer.scrollTop]]) : null;
  show(`<div class="shop" role="dialog" aria-modal="true" aria-label="商店">
    <button class="x" data-close aria-label="關閉商店"></button>
    <div class="head"><h2><img src="img/ui/shop.webp" alt="">時空商店</h2>
      <button type="button" class="bal" data-wallet aria-label="我的時光幣">${COIN}<b>${st.balance}</b></button>${tab === 'event' && ev.st.state() ? `<span class="snow-bal${ev.cny ? ' cny' : ''}">${ev.IC}<b>${ev.st.state().balance}</b></span>` : ''}</div>
    <nav class="tabs" role="tablist" aria-label="商品分類">${TABS.map((x) => (x.id === 'event' && ev.cny ? CNY_TAB : x)).filter((x) => (x.id !== 'event' || shop.items.some((i) => catOf(i) === 'event')) && (x.id !== 'refund' || refunds?.items?.length)).map((x) => `<button type="button" role="tab" class="tab${x.id === tab ? ' on' : ''}" aria-selected="${x.id === tab}" data-tab="${x.id}">${x.name}${['month', 'event'].includes(x.id) && shop.items.some((i) => catOf(i) === x.id) ? '<i class="new">新</i>' : ''}</button>`).join('')}</nav>
    <p class="lead">${esc(t.tip)}</p>
    ${msg ? `<p class="note ${msg[0]}">${esc(msg[1])}</p>` : ''}
    <div class="body${doll ? ' with-doll' : ''}">${tab === 'refund' ? refundBody : `${doll}${wearTab ? filterBar : ''}<div class="grid">${items.length ? (wearTab ? wearGrid() : items.map(card).join('')) : `<p class="tip">${wearTab && hideOwned ? '這一類都買齊了！把「只看還沒有的」關掉就看得到。' : empty}</p>`}</div>`}</div>
    ${doll ? '<div class="row end"><button type="button" class="ghost" data-ward>去換裝間</button></div>' : ''}
  </div>`);
  layer.querySelector('.shop').dataset.cur = tab;   // 不能叫 data-tab：下面會把所有 [data-tab] 當分頁鈕綁 onclick
  // 手機：試穿旅人黏在最上面，分類列要黏在它下面
  const tryEl = $('.shop .try', layer), wf = $('.shop .wfilter', layer);
  if (tryEl && wf) { const fit = () => wf.style.setProperty('--tryh', getComputedStyle(tryEl).position === 'sticky' && wf.offsetTop > tryEl.offsetTop ? `${tryEl.offsetHeight}px` : '0px'); fit(); new ResizeObserver(fit).observe(tryEl); }
  if (keep) keep.forEach(([q, y]) => { const el = q ? layer.querySelector(q) : layer; if (el && y) el.scrollTop = y; });
  layer.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; paintShop(); }; });
  layer.querySelectorAll('[data-look]').forEach((c) => { c.onclick = (e) => { if (e.target.closest('[data-buy],[data-snowbuy]')) return;
    const x = shop.items.find((i) => i.kind === 'wear' && i.code === c.dataset.look);
    if (tryOn[x.slot] === x.code) { const { [x.slot]: _, ...rest } = tryOn; tryOn = rest; } else wearOn(x);
    paintShop(); }; });
  layer.querySelectorAll('[data-wkind]').forEach((b) => { b.onclick = () => { wearKind = b.dataset.wkind; paintShop(); scrollToGrid(); }; });
  const wo = $('[data-wown]', layer);
  if (wo) wo.onclick = () => { hideOwned = !hideOwned; paintShop(); };
  layer.querySelectorAll('[data-tryset2]').forEach((b) => { b.onclick = () => {
    const l = shop.items.filter((x) => x.kind === 'wear' && x.set === b.dataset.tryset2);
    if (l.every((x) => tryOn[x.slot] === x.code)) { tryOn = Object.fromEntries(Object.entries(tryOn).filter(([k, v]) => !l.some((x) => x.slot === k && x.code === v))); pick = null; }
    else { for (const x of l) tryOn = { ...tryOn, [x.slot]: x.code }; pick = l[0].code; }
    paintShop(); }; });
  const ts = $('[data-tryset]', layer);
  if (ts) ts.onclick = () => { const l = shop.items.find((x) => x.kind === 'wear' && x.code === pick); for (const x of shop.items) if (x.kind === 'wear' && x.set === l.set) tryOn = { ...tryOn, [x.slot]: x.code }; paintShop(); };
  const tf = $('[data-tryoff]', layer);
  if (tf) tf.onclick = () => { tryOn = {}; pick = null; paintShop(); };
  $('[data-wallet]', layer).onclick = () => openWallet();
  const ward = $('[data-ward]', layer);
  if (ward) ward.onclick = () => { close(); traveller.open(); };
  // 聖誕活動：用雪花結晶換（park_snow_buy）
  layer.querySelectorAll('[data-snowbuy]').forEach((b) => {
    b.onclick = async () => {
      const x = shop.items.find((i) => i.code === b.dataset.snowbuy);
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.lastChild.textContent = `${x.snow} 確定換？`; return; }
      b.disabled = true;
      try {
        const e2 = EV();
        shop = await e2.buy(x.code);
        e2.st.set({ balance: shop.snow });
        sfx(e2.sfx);
        if (x.kind === 'wear') { traveller.gotItem(x.code); wearOn(x); }
        dispatchEvent(new CustomEvent('park:shop', { detail: { kind: x.kind ?? x.cat, code: x.code } }));
        paintShop(['ok', x.kind === 'wear' ? `換好了！去換裝間把「${x.name}」穿上吧。`
          : x.kind === 'theme' ? `換好了！去寵物島按「裝扮」，就能換成「${x.name}」。` : `換好了！「${x.name}」已經放進寵物島的傢俱裡。`]);
      } catch (err) { paintShop(['bad', err.message]); }
    };
  });
  layer.querySelectorAll('[data-refund]').forEach((b) => {
    b.onclick = async () => {
      const x = refunds.items.find((i) => i.source === b.dataset.refund);
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `確定退「${x.name}」？`; return; }
      b.disabled = true;
      try {
        shop = await auth.coins.refund(x.source);
        refunds = shop.refunds ?? null;
        st = { ...st, balance: shop.balance };
        if (shop.refund_kind === 'wear') traveller.lostItem(shop.refund_ref);
        if (shop.refund_kind === 'frame') passport.gotFrame?.();
        sfx('SE-20');
        paintHud();
        dispatchEvent(new CustomEvent('park:shop', { detail: { kind: shop.refund_kind, code: shop.refund_ref, refund: true } }));
        paintShop(['ok', `退好了！${x.price} 枚時光幣已經回到你的錢包。${x.cat === 'furn' ? '寵物島上的那件也收走了。' : ''}`]);
      } catch (err) { await loadRefunds(); paintShop(['bad', err.message]); }
    };
  });
  layer.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = async () => {
      const x = shop.items.find((i) => i.code === b.dataset.buy);
      if (x.kind === 'wear') wearOn(x);
      if (!b.dataset.sure) {
        layer.querySelectorAll('[data-sure]').forEach((o) => { delete o.dataset.sure; const i = shop.items.find((i) => i.code === (o.dataset.buy ?? o.dataset.snowbuy)); if (i) o.lastChild.textContent = o.dataset.buy ? i.price : i.snow; });
        b.dataset.sure = '1';
        b.lastChild.textContent = `${x.price} 確定買？`;
        return;
      }
      b.disabled = true;
      try {
        shop = await auth.coins.buy(x.kind === 'wear' ? 'wear' : 'shop', x.code);
        st = { ...st, balance: shop.balance };
        await loadRefunds();   // 剛買的出現在「退貨」分頁
        if (x.kind === 'wear') traveller.gotItem(x.code);
        sfx('SE-20');
        paintHud();
        dispatchEvent(new CustomEvent('park:shop', { detail: { kind: x.kind ?? x.cat, code: x.code } }));
        if (x.kind === 'frame') passport.gotFrame?.(x.ref);
        paintShop(['ok', x.kind === 'wear' ? `買好了！去換裝間把「${x.name}」穿上吧。`
          : x.kind === 'furn' ? `買好了！「${x.name}」已經擺到寵物島上。`
          : x.kind === 'theme' ? `買好了！去寵物島按「裝扮」，就能換成「${x.name}」。`
          : x.kind === 'frame' ? `買好了！打開護照點頭像，就能換上「${x.name}」。` : `買好了！「${x.name}」放進寵物的背包了。`]);
      } catch (err) {
        paintShop(['bad', err.message]);
      }
    };
  });
}

chip.addEventListener('click', async () => {
  try { st = await auth.coins.me(); paintHud(); if (st?.fresh?.length) announce(st.fresh); } catch { /* 用手上的 */ }
  openWallet();
});
btn.addEventListener('click', () => openShop());
