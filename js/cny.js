// 過年活動「羊年時光廟會」（2026-12-28 串「規劃過年活動提案」，Chuck 8 題全部照建議；活動 1/21～2/20）
// 資料庫在 supabase/park_cny.sql：紅包帳本（每天：年獸峰 12＋去島上冒險 20＋每日任務 5＋寵物小遊戲 3）、戳戳樂、年獸峰紀錄、全站大花燈。
// 這裡管：活動狀態、寵物島右邊的兩顆按鈕（戳戳樂、年獸峰）、戳戳樂視窗、「今天的紅包」說明、全站大花燈（地圖上的燈島、木牌下進度條、說明）、
// 夥伴頭飾（舞獅頭套、羊角；聖誕帽和星星照 js/snow.js）。年獸峰本身在 js/ski.js（跟雪橇峰同一支，換成過年的樣子）。
// 活動還沒開始、資料庫還沒裝好時什麼都不出現。
import * as auth from './auth.js';
import * as playlog from './playlog.js';
import * as snow from './snow.js';
import { sfx } from './audio.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n ?? 0).toLocaleString('zh-TW');
const md = (d) => (d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : '');

let st = null;
export const state = () => st;
export const on = () => !!st?.on;
export const HB = '<img class="snow-ic" src="img/cny/hb.webp" alt="紅包">';
export const NAME = '年獸峰';

export async function load() {
  try { st = await auth.cny.me(); } catch { st = null; }
  // 除夕～初五全站煙火（js/fireworks.js 新年款）；活動期間才改設定，免得蓋掉聖誕的 12/24～1/6
  const fw = st?.lamp?.fw;
  if (st?.on && fw) window.ParkFireworks?.configure({ from: fw.from, to: fw.to, nyFrom: fw.from, nyTo: fw.to, special: !!fw.special,
    nyText: '新年快樂 羊年行大運', nySub: fw.special ? '謝謝大家一起點亮大花燈！' : '年獸怕鞭炮，我們一起去冒險吧！' });
  showConverted();
  return st;
}
export function set(s) { if (s) st = { ...st, ...s }; dispatchEvent(new CustomEvent('park:cny', { detail: st })); }
export async function refresh() {
  if (!st) return st;
  try { const s = await auth.cny.me(); if (s) { st = s; set(); } } catch { /* 用手上的 */ }
  return st;
}

// 活動結束後第一次進來：剩下的紅包拆開變成多少時光幣（只跳一次）
let convShown = false;
function showConverted() {
  const c = st?.converted;
  if (!c || convShown) return;
  convShown = true;
  try { if (localStorage.getItem('park:cny-conv') === '1') return; localStorage.setItem('park:cny-conv', '1'); } catch { /* 存不到就每次都說 */ }
  setTimeout(() => {
    const v = document.createElement('div');
    v.className = 'veil';
    v.innerHTML = `<div class="snow-box cny" role="dialog" aria-modal="true" aria-label="紅包拆開了"><button class="x" data-close aria-label="關閉"></button>
      <div class="head"><img src="img/cny/bag.webp" alt=""><div><h2>過年活動結束囉！</h2>
      <p>你留下的 <b>${c.hb}</b> 個紅包全部拆開，變成了 <b>${c.coins}</b> 枚時光幣，已經放進你的錢包。新年快樂！</p></div></div>
      <div class="row end"><button type="button" class="btn go" data-close>太棒了</button></div></div>`;
    v.addEventListener('click', (e) => { if (e.target === v || e.target.closest('[data-close]')) v.remove(); });
    document.body.appendChild(v);
  }, 900);
}

// 寵物島右邊的按鈕（跟聖誕的 snow-dock 同一個樣子）
export function petButtons() {
  if (!on()) return '';
  return `<div class="snow-dock cny-dock">
    <button type="button" data-cny-poke aria-label="戳戳樂"><img src="img/cny/poke/board.webp" alt=""><b>戳戳樂</b>${canPokeToday() ? '<i class="dot"></i>' : ''}</button>
    <button type="button" data-cny-run aria-label="${NAME}"><img src="img/cny/ski/nian.webp" alt=""><b>年獸峰</b></button>
    <span class="snow-bal cny">${HB}<b>${st.balance}</b></span>
  </div>`;
}
export const canPokeToday = () => (st?.poke?.info?.free_left ?? 0) > 0 || giftPending();
// 戳滿 7 次的禮物：島已經送了、傢俱還沒挑
export const giftPending = () => !!(st?.gift?.got && !st.gift.pick);

// 今天的紅包：從哪裡拿、拿了幾個
export function todayHtml() {
  if (!st) return '';
  const rows = [['run', NAME, '撿紅包、到三合院拜年'], ['learn', '去島上冒險', '開拓者、守護、祕境島、實驗室、試煉島：每玩一關 3 個，過關 6 個'],
                ['daily', '每日任務', '全部做完'], ['pet', '寵物島小遊戲', '釣魚、澆果樹、烤點心']];
  const dbl = st.cny?.double_on ? '今天大年初一，年獸峰紅包加倍！' : `大年初一（${md(st.cny?.double)}）年獸峰紅包加倍。`;
  return `<div class="snow-today"><p class="lab">今天的紅包 ${HB}</p>${rows.map(([k, n, how]) => {
    const got = st.today?.[k] ?? 0, cap = st.caps?.[k] ?? 0;
    return `<div class="srow${got >= cap ? ' done' : ''}"><b>${n}</b><small>${how}</small><span>${got}/${cap}</span></div>`;
  }).join('')}<small class="tip">戳戳樂裡的紅包另外算。${dbl}${md(st.ends)} 活動結束後，沒用完的紅包會自動拆開：1 個紅包＝10 枚時光幣，一個都不浪費！</small></div>`;
}

// ---------- 戳戳樂 ----------
// ---------- 戳滿 7 次送年節廟埕島＋傢俱任選一件（2027-01-01 Chuck：不必連續，讓玩家想回來玩） ----------
const GIFT_NAME = { 'cny-lion': '舞獅擺飾', 'cny-ricecake': '年糕小攤', 'cny-ingot': '金元寶推車' };
function giftHtml() {
  const g = st?.gift;
  if (!g) return '';
  const n = Math.min(g.need ?? 7, g.poked ?? 0), need = g.need ?? 7;
  const pips = Array.from({ length: need }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('');
  if (!g.got) return `<div class="g7"><img src="img/pet/land2/s-cny.webp" alt=""><div><h3>戳滿 ${need} 次送整座「年節廟埕」島！</h3>
    <p>不用連續，哪天來戳都算。戳滿 ${need} 次就把寵物島換成過年廟埕，再送一件過年傢俱（自己挑）。還差 <b>${need - n}</b> 次！</p><div class="pips">${pips}</div></div></div>`;
  if (!g.pick) return `<div class="g7"><img src="img/pet/land2/s-cny.webp" alt=""><div><h3>🎉 戳滿 ${need} 次！「年節廟埕」島送給你了</h3>
    <p>到寵物島的「島嶼風格」就能換上。再挑一件過年傢俱帶回家：</p></div>
    <div class="pick">${(g.choices ?? []).map((c) => `<button type="button" data-gift="${esc(c.ref)}"${c.own ? ' disabled' : ''}><img src="img/pet/furniture/${esc(c.ref)}.webp" alt="">${esc(c.name ?? GIFT_NAME[c.ref] ?? '')}${c.own ? '<small>已經有了</small>' : ''}</button>`).join('')}</div></div>`;
  const nm = (g.choices ?? []).find((c) => c.ref === g.pick)?.name ?? GIFT_NAME[g.pick] ?? '';
  return `<div class="g7 done"><img src="img/pet/land2/s-cny.webp" alt=""><div><h3>年節廟埕島＋${esc(nm)} 都拿到了</h3>
    <p>島在寵物島的「島嶼風格」換，${esc(nm)}在傢俱裡。</p><div class="pips">${pips}</div></div></div>`;
}

const FOOD = { biscuit: '骨頭餅乾', candy: '彩色糖果', 'cook-honey': '蜂蜜', fish: '小魚乾', apple: '蘋果片', 'cook-cream': '鮮奶油' };
const FURN = { 'cny-door': '春聯大門', 'cny-lanterns': '紅燈籠串', 'cny-skylantern': '小天燈', 'acc-lion': '夥伴舞獅頭套', 'cny-goldsheep': '金羊花燈' };
export function prizeOf(g) {
  if (!g) return { img: 'img/cny/poke/hole.webp', text: '' };
  if (g.kind === 'hb') return { img: 'img/cny/hb.webp', text: `紅包 ×${g.n}`, short: `×${g.n}` };
  if (g.kind === 'pet') return { img: `img/pet/food/${g.ref}.webp`, text: `${FOOD[g.ref] ?? '點心'} ×${g.n}`, short: `×${g.n}` };
  if (g.kind === 'frame') return { img: 'img/cny/frame-poke.webp', text: '戳戳樂頭像框', short: '頭像框' };
  if (g.ref === 'acc-lion') return { img: 'img/cny/acc-lion.webp', text: FURN[g.ref], short: '頭套' };
  return { img: `img/pet/furniture/${g.ref}.webp`, text: g.top ? `頭獎！${FURN[g.ref]}` : FURN[g.ref] ?? '傢俱', short: g.top ? '頭獎' : '' };
}
// 板子上還剩哪些獎（同樣的放一起數）
function leftHtml(left) {
  const m = new Map();
  for (const g of left ?? []) { const p = prizeOf(g); const k = p.text; m.set(k, { ...p, g, n: (m.get(k)?.n ?? 0) + 1 }); }
  return [...m.values()].map((x) => `<span class="pz${x.g.top ? ' top' : ''}"><img src="${x.img}" alt=""><small>${esc(x.text)}${x.n > 1 ? `<em>剩 ${x.n}</em>` : ''}</small></span>`).join('');
}
let veil = null, leave = null;
function close() { leave?.(); leave = null; veil?.remove(); veil = null; }
export function openPoke({ onGift } = {}) {
  close();
  leave = playlog.visit('poke', '戳戳樂');
  veil = document.createElement('div');
  veil.className = 'snow-veil cny';
  document.body.appendChild(veil);
  let paying = 0;   // 按了「付 30 幣補戳」之後要點的洞
  paint();
  const mine = veil;
  refresh().then(() => { if (veil === mine && !veil.querySelector('.note.ok, .note.bad')) paint(); });
  function paint(msg = null, popHole = 0) {
    const p = st.poke ?? { holes: [], left: [], lines: [], info: {} };
    const i = p.info ?? {};
    const got = new Map(p.holes.map((h) => [h.hole, h]));
    const lines = new Set(p.lines ?? []);
    const inLine = (h) => lines.has(Math.floor((h - 1) / 6)) || lines.has(10 + ((h - 1) % 6));
    const can = (i.free_left ?? 0) > 0 || (i.task_left ?? 0) > 0 && (i.poked ?? 0) < (i.entitled ?? 0);
    const canPay = !can && (i.missed ?? 0) > 0 && (i.paid_left ?? 0) > 0;
    const holes = Array.from({ length: 30 }, (_, k) => {
      const h = k + 1, x = got.get(h);
      if (x) { const z = prizeOf(x); return `<div class="ph open${x.top ? ' top' : ''}${inLine(h) ? ' line' : ''}${h === popHole ? ' pop' : ''}" title="${esc(z.text)}"><img src="${z.img}" alt="${esc(z.text)}">${z.short ? `<small>${esc(z.short)}</small>` : ''}</div>`; }
      return `<button type="button" class="ph" data-hole="${h}" aria-label="第 ${h} 洞"${!can && !paying && !canPay ? ' data-no="1"' : ''}></button>`;
    }).join('');
    const status = !on() ? '過年活動還沒開始喔。'
      : (i.free_left ?? 0) > 0 ? `今天可以免費戳 <b>${i.free_left}</b> 次${st.cny?.on ? '（春節連假每天 2 次）' : ''}，挑一個洞戳下去！`
      : (i.task_left ?? 0) > 0 && (i.missed ?? 0) > 0 ? `你有 <b>${i.task_left}</b> 次補戳機會（每日任務全部做完送的），可以補戳錯過的天！`
      : (i.missed ?? 0) > 0 ? `錯過了 <b>${i.missed}</b> 天。把每日任務<b>每一項</b>都做完、領完獎勵，就能免費補戳一次；或付 <b>30</b> 時光幣補戳（今天還能補 ${i.paid_left ?? 0} 次）。`
      : (i.poked ?? 0) >= 30 ? '30 個洞全部戳完了！你是戳戳樂大王！' : '今天戳過了，明天再來戳！';
    veil.innerHTML = `<div class="snow-box cny poke" role="dialog" aria-modal="true" aria-label="戳戳樂">
      <button class="x" data-close aria-label="關閉"></button>
      <div class="head"><img src="img/cny/poke/board.webp" alt=""><div><h2>羊年戳戳樂</h2>
        <p>${md(st.starts)}～${md(st.ends)} 每天免費戳 1 個洞，洞是你自己挑的，每個洞都有獎！湊滿一整排（橫的 6 個或直的 5 個）多送 <b>5 個紅包</b>。頭獎是金羊花燈，猜猜它藏在哪？</p></div>
        <span class="snow-bal cny">${HB}<b>${st.balance}</b></span></div>
      <p class="note">${status}</p>
      ${msg ? `<p class="note ${msg[0]}">${esc(msg[1])}</p>` : ''}
      ${giftHtml()}
      ${canPay || paying ? `<div class="row end"><button type="button" class="btn small coin${paying ? ' on' : ''}" data-pay>${paying ? '好，現在點一個洞（付 30 幣）' : '付 30 時光幣補戳一次'}</button></div>` : ''}
      <div class="poke-board"><img class="pb-art" src="img/cny/poke/board.webp" alt=""><div class="pb-grid${paying ? ' paying' : ''}">${holes}</div></div>
      <p class="lab">板子上還有這些獎（戳完 30 個洞，每個人拿到的東西都一樣）</p>
      <div class="pz-left">${leftHtml(p.left)}</div>
      ${gearHtml()}
      ${todayHtml()}
    </div>`;
    $('[data-close]', veil).onclick = close;
    veil.onclick = (e) => { if (e.target === veil) close(); };
    bindGear(veil);
    veil.querySelectorAll('[data-gift]').forEach((b) => b.addEventListener('click', async () => {
      veil.querySelectorAll('[data-gift]').forEach((x) => { x.disabled = true; });
      try {
        const r = await auth.cny.giftPick(b.dataset.gift);
        set(r); sfx('SE-222');
        paint(['ok', `${r.picked ?? '傢俱'}送到寵物島的傢俱裡了！新年快樂！`]);
        onGift?.({ kind: 'furn', ref: b.dataset.gift });
      } catch (err) { paint(['bad', err.message]); }
    }));
    $('[data-pay]', veil)?.addEventListener('click', () => { paying = paying ? 0 : 1; paint(); });
    veil.querySelectorAll('[data-hole]').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.no && !paying) { paint(['bad', (i.poked ?? 0) >= (i.entitled ?? 0) ? '今天的次數用完了，明天再來戳！' : '今天的免費次數用完了，可以做完每日任務拿補戳機會，或付 30 時光幣補戳。']); return; }
        b.disabled = true;
        try {
          const r = await auth.cny.poke(+b.dataset.hole, !!paying);
          paying = 0;
          set(r);
          sfx('SE-219');
          const g = r.got ?? {}, z = prizeOf(g);
          const dup = g.dup;
          const back = dup ? [dup.coins ? `${dup.coins} 時光幣` : '', dup.hb ? `${dup.hb} 個紅包` : ''].filter(Boolean).join('和') : '';
          const where = g.kind === 'furn' ? (dup ? `你之前已經買過了，${back ? `買的 ${back}退還給你囉！` : ''}` : g.ref === 'acc-lion' ? '可以在下面選讓夥伴戴上！' : '已經放進寵物島的傢俱裡了。')
            : g.kind === 'pet' ? '放進寵物的背包了。' : g.kind === 'frame' ? '到護照換上新的頭像框吧！' : '';
          const line = g.lines?.length ? `連線了！多送 ${g.lines.length * 5} 個紅包！` : '';
          const king = (g.king ? '30 個洞全部戳完，拿到「戳戳樂大王」勳章！' : '') + (g.gift7 ? '戳滿 7 次！整座「年節廟埕」島送給你，下面再挑一件過年傢俱！' : '');
          if (g.top || g.lines?.length || g.king || g.gift7) setTimeout(() => sfx('SE-222'), 350);
          paint(['ok', `${g.top ? '哇！' : ''}戳到：${z.text}！${where}${line}${king}`], +b.dataset.hole);
          onGift?.(g);
        } catch (err) { paying = 0; paint(['bad', err.message]); }
      };
    });
  }
}

// ---------- 夥伴頭飾：舞獅頭套（戳戳樂）、羊角（年貨大街紅包換）；聖誕帽、星星照 snow.js ----------
const GEAR = { lion: ['acc-lion', '舞獅頭套', 'img/cny/acc-lion.webp'], horns: ['acc-horns', '小羊角', 'img/cny/acc-horns.webp'] };
const owns = (k) => (st?.gear ?? []).includes(GEAR[k][0]);
export function headGear() {
  let v = null;
  try { v = localStorage.getItem('park:snow-head'); } catch { /* 讀不到 */ }
  if (GEAR[v] && owns(v)) return v;
  return snow.headGear();
}
export const gearSrc = (k) => GEAR[k]?.[2] ?? null;
function gearHtml() {
  const mine = Object.keys(GEAR).filter(owns);
  if (!mine.length) return '';
  const g = headGear() ?? 'none';
  const old = snow.headGear();   // 聖誕帽或星星（拿過才有）
  const opt = (v, label) => `<label><input type="radio" name="cny-head" value="${v}" data-cny-head${g === v ? ' checked' : ''}> ${label}</label>`;
  return `<div class="xhat"><span>寵物島的夥伴頭上戴：</span>${mine.map((k) => opt(k, GEAR[k][1])).join('')}${old ? opt(old, old === 'star' ? '發光星星' : '聖誕帽') : ''}${opt('none', '不戴')}</div>`;
}
function bindGear(root) {
  root.querySelectorAll('[data-cny-head]').forEach((el) => el.addEventListener('change', (e) => {
    if (!e.target.checked) return;
    try { localStorage.setItem('park:snow-head', e.target.value); } catch { /* 存不到就算了 */ }
    set(); snow.set();
  }));
}

// ---------- 全站大花燈（取代大聖誕樹；位置用大樹小島那格 map.xtree_isle） ----------
export const TIERS = [
  ['紅燈籠頭像框', 'img/cny/frame-lamp.webp'],
  ['小花燈傢俱', 'img/pet/furniture/cny-minilamp.webp'],
  ['鞭炮花傢俱', 'img/pet/furniture/cny-firecracker.webp'],
  ['花燈守護者勳章', 'img/stamp/event-cny27-lamp.webp'],
  ['元宵小幫手框＋全站煙火', 'img/cny/frame-star.webp'],
];
const TIER_SHORT = ['燈籠頭像框', '小花燈', '鞭炮花', '守護者勳章', '全站煙火'];
const lamp = () => st?.lamp ?? null;
function lampLevel(real = false) {
  const t = lamp();
  if (!t?.tiers) return { lv: 0, pct: 0, part: 0 };
  if (!real && t.full) return { lv: 5, pct: 1, part: 1 };
  const lv = t.tiers.filter((x) => t.total >= x).length;
  const lo = t.tiers[lv - 1] ?? 0, hi = t.tiers[lv];
  const part = hi ? Math.max(0, Math.min(1, (t.total - lo) / (hi - lo))) : 1;
  return { lv, part, pct: Math.min(1, (lv + part) / t.tiers.length) };
}
function lampArt(cls = '') {
  const { lv, pct } = lampLevel();
  return `<span class="clamp ${cls}${lv >= 5 ? ' lit-all' : ''}" style="--lit:${(pct * 100).toFixed(1)}%">
    <img class="cl-dim" src="img/cny/lantern-big.webp" alt=""><img class="cl-lit" src="img/cny/lantern-big.webp" alt="">${lv >= 5 ? '<i class="fw a"></i><i class="fw b"></i><i class="fw c"></i>' : ''}</span>`;
}
let isle = null;
export function paintLampIsle(layer, cfg, { canClick = () => true } = {}) {
  const show = !!(layer && cfg && lamp()?.tiers && on());
  if (!show) { isle?.remove(); isle = null; return; }
  if (!isle || !isle.isConnected) {
    isle = document.createElement('button');
    isle.type = 'button';
    isle.className = 'isle lamp-isle';
    isle.style.cssText = `left:${cfg.left}px;top:${cfg.top}px;width:${cfg.width}px;--delay:-4s`;
    isle.addEventListener('click', () => { if (canClick()) { sfx('SE-03'); openLamp(); } });
    layer.appendChild(isle);
  }
  const { lv } = lampLevel();
  isle.setAttribute('aria-label', `全站大花燈：${lv >= 5 ? '整盞都亮了' : `第 ${lv + 1} 層點燈中`}，點了看怎麼一起點燈`);
  isle.innerHTML = `<div class="bob"><div class="lift">${lampArt('isle')}</div></div>
    <div class="plate"><b>全站大花燈</b><span>${lv >= 5 ? '整盞都亮了！' : `第 ${lv + 1} 層點燈中`}</span></div>`;
}
let barLook = null;
export function paintLampBar(sign, { onLook } = {}) {
  const t = lamp();
  const show = !!(sign && t?.tiers && on());
  let bar = document.getElementById('lamp-bar');
  if (!show) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('button');
    bar.type = 'button';
    bar.id = 'lamp-bar';
    bar.addEventListener('click', () => { sfx('SE-03'); openLamp({ onLook: barLook }); });
    sign.appendChild(bar);
  }
  barLook = onLook;
  const { lv, part } = lampLevel(true);
  const segs = t.tiers.map((_, i) => `<i class="${i < lv ? 'done' : i === lv ? 'now' : ''}"${i === lv ? ` style="--p:${(part * 100).toFixed(1)}%"` : ''}></i>`).join('');
  const txt = lv >= 5 ? '大花燈整盞都亮了！' : `第 ${lv + 1} 層：再 <em>${fmt(t.tiers[lv] - t.total)}</em> 個紅包 → ${TIER_SHORT[lv]}`;
  const short = lv >= 5 ? '全亮了！' : `再 ${fmt(t.tiers[lv] - t.total)} 個`;
  bar.setAttribute('aria-label', `全站大花燈進度：${lv >= 5 ? '整盞都亮了' : `第 ${lv + 1} 層，再 ${fmt(t.tiers[lv] - t.total)} 個紅包亮到下一層`}。點了看怎麼玩`);
  bar.innerHTML = `<img src="img/cny/lantern-big.webp" alt=""><span class="tx"><span class="segs">${segs}</span><span class="long">${txt}</span><span class="short">${short}</span></span><span class="q">?</span>`;
}
let lveil = null;
export function openLamp({ onLook } = {}) {
  const t = lamp();
  if (!t?.tiers || !on()) return;
  lveil?.remove();
  const look = onLook ?? barLook;
  const { lv } = lampLevel(true);
  const got = new Set(t.got ?? []);
  const fullNote = lv >= 5 ? '' : t.full ? '<p class="lab">元宵節到了，大花燈先整盞亮起來！還沒亮滿的那幾層，今天結束前大家繼續點燈，點到了一樣拿得到禮物。</p>'
    : `<p class="lab">${md(t.full_from)} 元宵節大花燈會整盞亮起來；不過要真的點到那一層，才拿得到那層的禮物喔。</p>`;
  lveil = document.createElement('div');
  lveil.className = 'snow-veil cny';
  lveil.innerHTML = `<div class="snow-box cny xtree-help" role="dialog" aria-modal="true" aria-label="一起點亮大花燈">
    <button class="x" data-close aria-label="關閉"></button>
    <div class="head"><img src="img/cny/lantern-big.webp" alt=""><div><h2>一起點亮大花燈</h2>
      <p>全樂園的小朋友一起點燈！你每賺到 <b>1 個紅包</b>，大花燈就多亮一點。拿紅包去換東西，燈也不會熄。</p></div></div>
    <p class="lab">怎麼賺紅包</p>
    <div class="xhow"><div><img src="img/l-03.webp" alt=""><b>去島上冒險</b><small>玩一關 3 個，過關 6 個</small></div>
      <div><img src="img/cny/ski/nian.webp" alt=""><b>${NAME}</b><small>撿紅包、到三合院拜年</small></div>
      <div><img src="img/cny/poke/hole.webp" alt=""><b>戳戳樂</b><small>每天戳一個洞</small></div>
      <div><img src="img/ui/task.webp" alt=""><b>每日任務</b><small>全部做完</small></div></div>
    <p class="lab">每亮滿一層，賺過 1 個紅包的人都拿到那層的禮物</p>
    <ol class="xlv">${TIERS.map(([n, img], i) => `<li class="${i < lv ? 'done' : i === lv ? 'now' : ''}"><img src="${img}" alt=""><b>第 ${i + 1} 層</b><span>${n}</span><em>${got.has(i + 1) ? '✓ 已拿到' : i < lv ? '✓ 已亮' : i === lv ? `${fmt(t.total)} / ${fmt(t.tiers[i])}` : `${fmt(t.tiers[i])} 個`}</em></li>`).join('')}</ol>
    ${fullNote}<p class="mine">你一共點了 <b>${fmt(t.mine)}</b> 個，今天 <b>${fmt(t.mine_today)}</b> 個。${t.mine > 0 ? '' : '賺到 1 個紅包就算參加！'}</p>
    <div class="row end">${look ? '<button type="button" class="btn go" data-look>去看大花燈</button>' : '<button type="button" class="btn go" data-close>知道了</button>'}</div>
  </div>`;
  document.body.appendChild(lveil);
  const shut = () => { lveil?.remove(); lveil = null; };
  lveil.addEventListener('click', (e) => { if (e.target === lveil || e.target.closest('[data-close]')) shut(); });
  lveil.querySelector('[data-look]')?.addEventListener('click', () => { shut(); look?.(); });
}
// 村莊卡片裡的大花燈說明卡
export function lampHtml() {
  const t = lamp();
  if (!t?.tiers || !on()) return '';
  const { lv } = lampLevel(true);
  const next = t.tiers[lv];
  const got = new Set(t.got ?? []);
  return `<div class="fac xtree-card cny"><h3>全站大花燈</h3>
    <div class="row">${lampArt('big')}
      <div><p>大家賺到的每一個紅包都會點亮大花燈（拿去換東西也不會扣）。已經點了 <b>${fmt(t.total)}</b> 個${next ? `，再 <b>${fmt(next - t.total)}</b> 個亮到第 ${lv + 1} 層` : '，整盞都亮了！'}。</p>
      <p>你一共點了 <b>${fmt(t.mine)}</b> 個，今天 <b>${fmt(t.mine_today)}</b> 個。</p></div></div>
    <ol class="xtiers">${TIERS.map(([n, img], i) => `<li class="${lv > i ? 'on' : ''}${got.has(i + 1) ? ' got' : ''}"><img src="${img}" alt=""><b>第 ${i + 1} 層</b><small>${n}</small><em>${got.has(i + 1) ? '已拿到' : lv > i ? '賺 1 個紅包就拿到' : fmt(t.tiers[i]) + ' 個'}</em></li>`).join('')}</ol>
    ${gearHtml()}
  </div>`;
}
export function bindLamp(root) { bindGear(root); }
export function freshText() {
  const f = lamp()?.fresh ?? [];
  if (!f.length) return '';
  return `大花燈亮到第 ${f[f.length - 1]} 層了！你拿到：${f.map((k) => TIERS[k - 1][0]).join('、')}。`;
}
