// 共用活動排行榜（2026-12-03 Chuck 定案，討論 doc https://claude.ai/artifact/UBWygFHgvUxLHHCSYZff8a ）
// 伺服器 supabase/park_board.sql：park_board(榜, 範圍, 期間)、park_boards_live()。成績由各活動自己的「比完了」函式寫進去，前端不能直接寫。
// 這裡放大家共用的：分數怎麼顯示、名單怎麼畫、活動開始畫面的「前 3 名」小卡、結果畫面的「你第幾名」、遊戲裡自己的榜視窗。
// 班級排行（shop.js）的「活動」分頁也用這裡畫名單。
import * as auth from './auth.js';
import * as passport from './passport.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PODIUM = ['🥇', '🥈', '🥉'];

// 分數顯示：m 公尺、cm 公分、cs 秒×100、pt 分
export function fmt(unit, n) {
  if (n == null) return '—';
  if (unit === 'm') return `${n} 公尺`;
  if (unit === 'cm') return `${n} 公分`;
  if (unit === 'cs') return `${(n / 100).toFixed(2)} 秒`;
  return `${n} 分`;
}
// 差多少：「12 公尺」「0.35 秒」
const gap = (unit, a, b) => fmt(unit, Math.abs(a - b));
const periodName = (p) => ({ week: '這週', event: '活動期間', day: '今天' }[p] ?? '');
const scopeName = (b) => (b.site ? '全樂園' : b.circle ? '同伴圈' : b.name || '班上');

// 看榜的範圍分頁（班級代碼、'~' 同伴圈、'*' 全樂園）：shop.js 開樂園時把班級排行用的同一份給進來
let scopes = () => [{ code: '~', name: '同伴圈' }];
export function setScopes(fn) { scopes = fn; }
const scopeList = () => { const l = scopes(); return l.length ? l : [{ code: '~', name: '同伴圈' }]; };
// 預設看同伴圈（2026-12-03 Chuck：範圍預設同伴圈）；沒有同伴圈就看第一個班
const firstScope = () => (scopeList().find((c) => c.code === '~') ?? scopeList()[0]).code;

// 現在開著的榜（活動結束後再留 7 天）。留 1 分鐘
let liveAt = 0, liveList = null;
export async function live(force = false) {
  if (!force && liveList && Date.now() - liveAt < 60_000) return liveList;
  try { liveList = (await auth.boards.live()) ?? []; } catch { liveList = []; }
  liveAt = Date.now();
  return liveList;
}
export const liveNow = () => liveList;
const cache = new Map();   // 'board|code' → { b, at }
export async function get(board, code = firstScope(), fresh = false) {
  const k = `${board}|${code}`;
  const hit = cache.get(k);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.b;
  const b = await auth.boards.get(board, code);
  cache.set(k, { b, at: Date.now() });
  return b;
}
// 比完一場就把那個榜的快取丟掉（下次看榜是新的）
export function forget(board) { for (const k of [...cache.keys()]) if (k.startsWith(board + '|')) cache.delete(k); liveAt = 0; }

// 一句話說自己的名次：「這週你在同伴圈第 4 名，再 12 公尺就超過小美！」
export function rankLine(b) {
  const u = b.board.unit, where = scopeName(b), when = periodName(b.period);
  if (!b.me) return `${when}還沒有你的紀錄，比一次就上榜！`;
  if (b.me.rank === 1) return `${when}你是${where}第 1 名！`;
  const a = b.me.above;
  return `${when}你在${where}第 ${b.me.rank} 名${a ? `，再 ${gap(u, a.score, b.me.score)}就超過 ${esc(a.nickname)}` : ''}！`;
}

// 名單（班級排行同一個樣子）。opts.card：可以點開名片（班級排行用）；opts.challenge：每個人旁邊放「挑戰」鈕（運動會）
export function bodyHtml(b, { card = false, challenge = false } = {}) {
  const u = b.board.unit;
  const canCard = (r) => card && (r.me || !b.site || r.card);
  const rows = b.rows.map((r) => `<li class="${r.me ? 'me' : ''}${canCard(r) ? '' : ' nocard'}" ${canCard(r) ? `data-card="${esc(r.id)}"` : ''}>
      <span class="rk">${PODIUM[r.rank - 1] ?? r.rank}</span>
      ${passport.avatarHtml(r.look, r.frame, '', r.medal)}
      <b>${esc(r.nickname)}${r.me ? '<small>（你）</small>' : ''}</b>
      <small class="md">${r.medal ? esc(r.medal.name) : ''}</small>
      <span class="pt">${fmt(u, r.score)}${challenge && !r.me ? `<button type="button" class="ghost small bd-vs" data-vs="${esc(r.id)}" data-nick="${esc(r.nickname)}">挑戰</button>` : ''}</span></li>`).join('');
  const about = b.site ? '全樂園前 50 名' : b.circle ? `這週的同伴圈（${b.total} 人上榜，每週一重新分）` : esc(b.name || b.code);
  const when = b.board.periods?.length && b.period === 'event'
    ? `活動到 ${b.board.ends?.slice(5).replace('-', '/')}${b.board.open ? '' : '（已經結束，這是最後結果）'}`
    : '每週一重新比';
  const prize = b.board.reward ? '活動結束時，同伴圈前 3 名拿冠軍勳章，有參加的都拿參加勳章。' : '';
  const last = b.last?.length ? `<p class="bd-last">上週冠軍：${b.last.map((x) => `${PODIUM[x.rank - 1] ?? x.rank}${esc(x.nickname)}`).join('、')}</p>` : '';
  const mine = b.rows.length && !b.rows.some((r) => r.me) ? `<p class="note">${rankLine(b)}</p>` : '';
  return `<p class="tip">${about}・${b.board.low ? '越快越好' : '越多越好'}・${when}。${prize}</p>${last}
    ${rows ? `<ol class="rank">${rows}</ol>` : '<p class="tip">還沒有人上榜，第一個就是你！</p>'}
    ${mine}`;
}

// 活動開始畫面的小卡：同伴圈前 3 名＋「看排行」鈕。回傳 html（沒有榜回空字串）；按鈕要呼叫的人自己綁 [data-bd-open]
export async function topHtml(board) {
  let b;
  try { b = await get(board); } catch { return ''; }
  if (!b) return '';
  const top = b.rows.slice(0, 3).map((r) => `<li class="${r.me ? 'me' : ''}"><i>${PODIUM[r.rank - 1] ?? r.rank}</i><b>${esc(r.nickname)}</b><span>${fmt(b.board.unit, r.score)}</span></li>`).join('');
  return `<div class="bd-top"><h4>🏆 ${scopeName(b)}排行・${periodName(b.period)}</h4>
    ${top ? `<ol>${top}</ol>` : '<p>還沒有人上榜，第一個就是你！</p>'}
    <p class="bd-me">${rankLine(b)}</p>
    <button type="button" class="ghost small" data-bd-open>看排行</button></div>`;
}

// 遊戲裡自己的榜視窗（疊在滑雪、運動會畫面上面）。同一組的榜排成分頁（運動會 4 張圖）。
// onChallenge(id, nickname)：有給就在每個人旁邊放「挑戰」鈕
let veil = null;
export function closeModal() { veil?.remove(); veil = null; }
export async function openModal(board, { onChallenge = null } = {}) {
  closeModal();
  const list = await live();
  const def = list.find((x) => x.id === board);
  const group = def?.grp ? list.filter((x) => x.grp === def.grp) : def ? [def] : [{ id: board, name: '排行榜' }];
  let cur = board, code = firstScope();
  veil = document.createElement('div');
  veil.className = 'bd-veil';
  for (const ev of ['contextmenu', 'selectstart', 'dragstart']) veil.addEventListener(ev, (e) => e.preventDefault());
  const sc = scopeList();
  veil.innerHTML = `<div class="sp-box board bd-box" role="dialog" aria-modal="true" aria-label="排行榜">
    <button class="x" data-close aria-label="關閉"></button>
    <h2>🏆 ${esc(def?.grp_name || def?.name || '排行榜')}</h2>
    ${group.length > 1 ? `<nav class="tabs kinds" aria-label="哪一個">${group.map((g) => `<button type="button" class="tab" data-bd="${esc(g.id)}">${esc(g.name)}</button>`).join('')}</nav>` : ''}
    ${sc.length > 1 ? `<nav class="tabs cls" aria-label="範圍">${sc.map((c) => `<button type="button" class="tab" data-sc="${esc(c.code)}">${esc(c.name)}</button>`).join('')}</nav>` : ''}
    <div class="bbody"><p class="tip">排行載入中…</p></div></div>`;
  document.body.appendChild(veil);
  veil.querySelector('[data-close]').onclick = closeModal;
  veil.onclick = (e) => { if (e.target === veil) closeModal(); };
  veil.querySelectorAll('[data-bd]').forEach((t) => { t.onclick = () => { cur = t.dataset.bd; paint(); }; });
  veil.querySelectorAll('[data-sc]').forEach((t) => { t.onclick = () => { code = t.dataset.sc; paint(); }; });
  async function paint() {
    if (!veil) return;
    veil.querySelectorAll('[data-bd]').forEach((t) => t.classList.toggle('on', t.dataset.bd === cur));
    veil.querySelectorAll('[data-sc]').forEach((t) => t.classList.toggle('on', t.dataset.sc === code));
    const body = $('.bbody', veil);
    body.classList.add('busy');
    const want = `${cur}|${code}`;
    let b;
    try { b = await get(cur, code); } catch (err) {
      if (!veil || want !== `${cur}|${code}`) return;
      body.classList.remove('busy');
      body.innerHTML = `<p class="note bad">${esc(err.message)}</p>`;
      return;
    }
    if (!veil || want !== `${cur}|${code}`) return;
    body.classList.remove('busy');
    body.innerHTML = bodyHtml(b, { challenge: !!onChallenge });
    body.querySelectorAll('[data-vs]').forEach((btn) => { btn.onclick = (e) => { e.stopPropagation(); closeModal(); onChallenge(btn.dataset.vs, btn.dataset.nick); }; });
  }
  paint();
}
