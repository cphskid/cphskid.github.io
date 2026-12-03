// 寵物運動會（2026-12-02 Chuck：派對遊戲風的盃賽。選一隻自己的夥伴，一盃連比 4 張圖，照名次給分拿金銀銅盃）
// 第一版：草原盃＝衝刺跨欄 2 張（草原跑道、小溪邊）＋跳高 2 張（花園跳台、風車山丘）。提案 doc https://claude.ai/artifact/5qwCLCjXZXB4DuRSzD7nZT
//   衝刺跨欄：點畫面讓夥伴跑，速度條保持在綠色最快；點太快衝進紅色會絆倒。欄架靠近時往上滑（或按「跳」）跳過去；小溪邊多了水窪，要跑夠快再跳才跳得過。
//   跳高：按住蓄力、在綠區放開，共 3 跳，橫桿每次升高，取跳過的最高那一下；風車山丘有陣風，綠區會上下晃。
//   成績＝夥伴能力（擅長的項目比較強、長越大越強）＋當場操作。對手是同學（真的班＋這週同伴圈）同一張圖最好那次的「影子紀錄」，不夠用樂園選手補。
// 伺服器：supabase/park_sports.sql（park_sports_me / park_sports_ghosts / park_sports_done）。
import * as auth from './auth.js';
import * as playlog from './playlog.js';
import { sfx } from './audio.js';
import * as boards from './boards.js';
// 共用活動排行榜（park_board.sql）：每張圖一個週榜，id＝'sports-'＋地圖 id
const boardOf = (mapId) => `sports-${mapId}`;

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = (a, b) => a + Math.random() * (b - a);

// 每種夥伴擅長的項目（提案 doc「四個項目」表；游泳、尋寶之後的盃才有）
const GOOD = { run: ['puppy', 'deer', 'leopard-cat'], jump: ['kitten', 'magpie', 'dragon'], swim: ['bear', 'unicorn'], sniff: ['hamster', 'pangolin', 'leaf-butterfly', 'ant-princess'] };
const SPECIES = { puppy: '小狗', kitten: '小貓', hamster: '黃金鼠', bear: '黑熊', magpie: '藍鵲', deer: '梅花鹿', pangolin: '穿山甲',
  'leopard-cat': '石虎', dragon: '小火龍', unicorn: '獨角獸', 'leaf-butterfly': '枯葉蝶', 'ant-princess': '小蟻公主' };
const EV_NAME = { run: '衝刺跨欄', jump: '跳高' };
// 能力 0.55～0.95：擅長 +0.2、每長大一階 +0.1
export const ability = (species, stage, ev) => Math.min(0.95, (GOOD[ev]?.includes(species) ? 0.75 : 0.55) + 0.1 * ((stage || 1) - 1));
const stars = (ab) => Math.max(1, Math.min(5, Math.round(ab * 5)));
const starHtml = (n) => `<span class="sp-stars" aria-label="${n} 顆星">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;

// 盃與地圖（id 要和 park_sports.sql 的 park_sports_map_ok 一致）
export const CUPS = {
  meadow: { name: '草原盃', maps: [
    { id: 'meadow-run', ev: 'run', name: '草原跑道', len: 60, items: [9, 16, 23, 30, 37, 44, 51].map((x) => ({ k: 'h', x })),
      goal: '點畫面讓牠跑，速度條保持在綠色', tip: '欄架來了就往上滑，或按「跳」' },
    { id: 'garden-jump', ev: 'jump', name: '花園跳台', goal: '按住蓄力，指針到綠色時放開', tip: '跳過橫桿就破紀錄，橫桿會越來越高' },
    { id: 'brook-run', ev: 'run', name: '小溪邊', len: 64,
      items: [{ k: 'h', x: 9 }, { k: 'p', x: 15, w: 2.6 }, { k: 'h', x: 21 }, { k: 'h', x: 26 }, { k: 'p', x: 32, w: 3.2 },
              { k: 'h', x: 39 }, { k: 'p', x: 45, w: 3.6 }, { k: 'h', x: 52 }, { k: 'h', x: 57 }],
      goal: '水窪要先跑快一點再跳，才跳得過', tip: '欄架之間變近了，節奏要穩' },
    { id: 'windmill-jump', ev: 'jump', name: '風車山丘', wind: true, goal: '有風！綠區會上下晃，看準了再放開', tip: '看右上角的風向袋，風小的時候比較好抓' },
  ] },
};
const POINTS = [10, 8, 6, 4, 2];
const low = (ev) => ev === 'run';     // 分數越小越好

let veil = null, raf = 0, cvNow = null, leave = null, keyOff = null;
function dropCanvas() { if (cvNow) { cvNow.width = 0; cvNow.height = 0; cvNow = null; } }   // iPhone canvas 記憶體要歸零才會放掉
function load(src) { return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }
const imgCache = new Map();
const img = (src) => { if (!imgCache.has(src)) imgCache.set(src, load(src)); return imgCache.get(src); };
async function petArt(species, stage) {
  const poses = ['idle', 'walk1', 'walk2', 'jump', 'land', 'cheer'];
  const got = await Promise.all(poses.map((p) => img(`img/pet/${species}/${stage}-${p}.webp`)));
  const o = {}; poses.forEach((p, i) => { o[p] = got[i]; });
  o.walk1 ??= o.idle; o.walk2 ??= o.walk1; o.jump ??= o.idle; o.land ??= o.idle; o.cheer ??= o.idle;
  return o;
}

export function close() {
  boards.closeModal();
  cancelAnimationFrame(raf); raf = 0;
  keyOff?.(); keyOff = null;
  dropCanvas();
  veil?.remove(); veil = null;
  document.body.classList.remove('sports-on');
  leave?.(); leave = null;
}

// pets：孩子所有的夥伴（pet.js allPets）；selected：預設選哪隻
export async function openSports({ pets = [], selected = null, onClose } = {}) {
  close();
  leave = playlog.visit('sports', '寵物運動會');
  veil = document.createElement('div');
  veil.className = 'sp-veil';
  for (const ev of ['contextmenu', 'selectstart', 'dragstart']) veil.addEventListener(ev, (e) => e.preventDefault());
  document.body.appendChild(veil);
  document.body.classList.add('sports-on');
  const cup = 'meadow', C = CUPS[cup];
  let me = null;
  auth.sports.me().then((m) => { me = m; paintPick(); }).catch(() => {});
  let pick = pets.find((p) => p.id === selected) ?? pets[0] ?? null;
  const done = () => { close(); onClose?.(); };

  function paintPick() {
    if (!veil || !$('.sp-pick', veil)) return;
    const m = me?.cups?.[cup];
    const has = $('.sp-cupstate', veil);
    if (has) has.innerHTML = m?.medal ? `我的最好：<img src="img/sports/cup-${m.medal}.webp" alt="">${['', '銅盃', '銀盃', '金盃'][m.medal]}・比過 ${m.plays} 次` : '還沒拿過獎盃，衝啊！';
  }

  function intro() {
    if (!pets.length) {
      veil.innerHTML = `<div class="sp-box" role="dialog" aria-modal="true"><button class="x" data-close aria-label="關閉"></button>
        <h2>寵物運動會</h2><p>先孵出一隻夥伴，就能帶牠來比賽！</p><div class="row end"><button class="btn" data-close>好</button></div></div>`;
      veil.querySelectorAll('[data-close]').forEach((b) => { b.onclick = done; });
      return;
    }
    veil.innerHTML = `<div class="sp-box sp-pick" role="dialog" aria-modal="true" aria-label="寵物運動會">
      <button class="x" data-close aria-label="關閉"></button>
      <div class="head"><img src="img/sports/gate.webp" alt=""><div><h2>寵物運動會・${esc(C.name)}</h2>
        <p>選一隻夥伴上場，連比 4 場，照名次拿分數，總分前三名拿獎盃！</p><p class="sp-cupstate"></p>
        <p><button type="button" class="ghost small" data-bd-open>🏆 這週排行</button></p></div></div>
      <ol class="sp-maps">${C.maps.map((m) => `<li><b>${esc(m.name)}</b><span>${EV_NAME[m.ev]}</span></li>`).join('')}</ol>
      <h3>誰要上場？</h3>
      <div class="sp-pets">${pets.map((p) => `<button type="button" class="sp-pet${p.id === pick?.id ? ' on' : ''}" data-pet="${p.id}">
          <img src="img/pet/${esc(p.species)}/${p.stage || 1}-idle.webp" alt=""><b>${esc(p.name || SPECIES[p.species] || '夥伴')}</b>
          <small>跑 ${starHtml(stars(ability(p.species, p.stage, 'run')))}</small><small>跳 ${starHtml(stars(ability(p.species, p.stage, 'jump')))}</small></button>`).join('')}</div>
      <p class="sp-note">星星越多越擅長；夥伴長越大越厲害。對手是同學們最好那一次的影子紀錄。</p>
      <div class="row end"><button type="button" class="btn" data-go>出發比賽！</button></div>
    </div>`;
    paintPick();
    $('[data-close]', veil).onclick = done;
    veil.querySelectorAll('[data-pet]').forEach((b) => { b.onclick = () => {
      pick = pets.find((p) => String(p.id) === b.dataset.pet); sfx('SE-01');
      veil.querySelectorAll('.sp-pet').forEach((x) => x.classList.toggle('on', x === b));
    }; });
    $('[data-go]', veil).onclick = () => { sfx('SE-01'); startCup(); };
    openBoardBtn();
  }
  // 「這週排行」：4 張圖各一個榜；按某人旁邊的「挑戰」→ 帶他的影子比一盃
  function openBoardBtn() {
    veil.querySelectorAll('[data-bd-open]').forEach((b) => {
      b.onclick = () => boards.openModal(boardOf(C.maps[0].id), {
        onChallenge: pets.length ? (id, nick) => { sfx('SE-01'); startCup({ id, nick }); } : null,
      });
    });
  }

  // vs：{id, nick} 從排行榜按「挑戰」指定的對手
  async function startCup(vs = null) {
    veil.innerHTML = `<div class="sp-loading"><img src="img/sports/gate.webp" alt=""><p>${vs ? `${esc(vs.nick)} 的影子進場中…` : '選手進場中…'}</p></div>`;
    const ids = C.maps.map((m) => m.id);
    const [ghosts, art, foe] = await Promise.all([auth.sports.ghosts(ids).catch(() => ({})), petArt(pick.species, pick.stage || 1),
      vs ? auth.sports.rival(vs.id, ids).catch(() => ({})) : null]);
    // 對手：先挑同學（紀錄越多張圖越先），不夠用樂園選手補到 4 位；指定挑戰的那位一定排第一個
    const byNick = new Map();
    const add = (id, g) => {
      const o = byNick.get(g.nick) ?? { nick: g.nick, species: g.species, stage: g.stage, name: g.name, runs: {} };
      o.runs[id] = g; byNick.set(g.nick, o);
    };
    for (const id of ids) for (const g of foe?.[id] ?? []) add(id, g);
    for (const id of ids) for (const g of ghosts?.[id] ?? []) if (!byNick.has(g.nick) || byNick.get(g.nick).runs[id] == null) add(id, g);
    const foeNick = foe && Object.values(foe)[0]?.[0]?.nick;
    const rivals = [...byNick.values()].sort((a, b) => (b.nick === foeNick) - (a.nick === foeNick) || Object.keys(b.runs).length - Object.keys(a.runs).length).slice(0, 4)
      .map((o) => ({ ...o, label: `${o.nick} 的${o.name || SPECIES[o.species] || '夥伴'}`, friend: true }));
    const bots = Object.keys(SPECIES).filter((s) => s !== pick.species).sort(() => Math.random() - 0.5);
    while (rivals.length < 4) {
      const sp = bots.pop();
      rivals.push({ nick: null, species: sp, stage: 1 + Math.floor(Math.random() * 3), name: null, runs: {}, label: `${SPECIES[sp]}選手`, friend: false });
    }
    await Promise.all(rivals.map(async (r) => { r.art = await petArt(r.species, r.stage); }));
    const players = [{ me: true, label: pick.name || SPECIES[pick.species], species: pick.species, stage: pick.stage || 1, art, pts: 0 },
      ...rivals.map((r) => ({ ...r, pts: 0 }))];
    const results = [];
    let i = 0;
    const next = () => {
      if (i >= C.maps.length) return finish(players, results);
      const map = C.maps[i++];
      mapCard(map, i, () => play(map, players, (myScore, trace, row) => { results.push({ map: map.id, score: myScore, trace }); mapResult(map, row, players, next); }));
    };
    next();
  }

  function mapCard(map, n, go) {
    dropCanvas();
    veil.innerHTML = `<div class="sp-box sp-card" role="dialog" aria-modal="true">
      <p class="sp-n">第 ${n} 場 / 共 ${C.maps.length} 場</p>
      <div class="sp-mapimg" style="background-image:url(img/sports/${map.id}.webp)"><b>${esc(map.name)}</b><span>${EV_NAME[map.ev]}</span></div>
      <p class="sp-goal">${esc(map.goal)}</p><p class="sp-tip">${esc(map.tip)}</p>
      ${innerHeight > innerWidth ? '<p class="sp-tip">手機橫著拿，看得比較遠喔！</p>' : ''}
      <div class="row end"><button type="button" class="btn" data-go>開始！</button></div></div>`;
    $('[data-go]', veil).onclick = () => { sfx('SE-01'); go(); };
  }

  // 每場結束：名次、加分、目前總分
  function mapResult(map, row, players, next) {
    dropCanvas();
    const fmt = (s) => (s == null ? '沒跳過' : low(map.ev) ? `${(s / 100).toFixed(2)} 秒` : `${s} 公分`);
    const total = [...players].sort((a, b) => b.pts - a.pts);
    veil.innerHTML = `<div class="sp-box sp-res" role="dialog" aria-modal="true">
      <h2>${esc(map.name)} 成績</h2>
      <ol class="sp-rank">${row.map((r, k) => `<li class="${r.p.me ? 'me' : ''}"><i>${k + 1}</i><img src="img/pet/${esc(r.p.species)}/${r.p.stage}-${k === 0 ? 'cheer' : 'idle'}.webp" alt="">
        <b>${esc(r.p.label)}</b><span>${fmt(r.score)}</span><em>+${POINTS[k] ?? 0}</em></li>`).join('')}</ol>
      <h3>目前總分</h3>
      <ol class="sp-total">${total.map((p) => `<li class="${p.me ? 'me' : ''}"><b>${esc(p.label)}</b><span>${p.pts} 分</span></li>`).join('')}</ol>
      <div class="row end"><button type="button" class="btn" data-go>下一場</button></div></div>`;
    $('[data-go]', veil).onclick = () => { sfx('SE-01'); next(); };
  }

  async function finish(players, results) {
    dropCanvas();
    const total = [...players].sort((a, b) => b.pts - a.pts);
    const place = total.findIndex((p) => p.me);
    const medal = [3, 2, 1][place] ?? 0;
    const mine = players[0];
    if (medal) sfx('SE-20');
    veil.innerHTML = `<div class="sp-box sp-final" role="dialog" aria-modal="true">
      <h2>${esc(C.name)} 結果</h2>
      <div class="sp-trophy">${medal ? `<img src="img/sports/cup-${medal}.webp" alt=""><b>第 ${place + 1} 名・${['', '銅盃', '銀盃', '金盃'][medal]}！</b>`
        : `<img src="img/pet/${esc(mine.species)}/${mine.stage}-idle.webp" alt=""><b>第 ${place + 1} 名，再練練看！</b>`}</div>
      <ol class="sp-total">${total.map((p, k) => `<li class="${p.me ? 'me' : ''}"><i>${k + 1}</i><b>${esc(p.label)}</b><span>${p.pts} 分</span></li>`).join('')}</ol>
      <p class="sp-save">存紀錄中…</p>
      <div class="row end"><button type="button" class="btn ghost" data-home>回寵物島</button><button type="button" class="btn" data-again>再比一次</button></div></div>`;
    $('[data-home]', veil).onclick = done;
    $('[data-again]', veil).onclick = () => { sfx('SE-01'); intro(); };
    const runs = results.filter((r) => r.score > 0).map((r) => ({ ...r, species: pick.species, stage: pick.stage || 1, name: pick.name || '' }));
    try {
      me = await auth.sports.done(cup, runs, mine.pts, medal);
      const s = $('.sp-save', veil);
      if (s) s.textContent = me?.newMedal ? '新的獎盃！你的最好成績和影子紀錄都存好了，同學比賽時會看到你的夥伴。' : '紀錄存好了！破紀錄的那幾場，同學比賽時會看到你的影子。';
      showRanks();
    } catch (e) {
      const s = $('.sp-save', veil); if (s) s.textContent = `紀錄沒存到：${e.message}`;
    }
  }

  // 比完：這週每張圖在同伴圈第幾名（2026-12-03 共用活動排行榜）
  async function showRanks() {
    C.maps.forEach((m) => boards.forget(boardOf(m.id)));
    const got = await Promise.all(C.maps.map((m) => boards.get(boardOf(m.id)).catch(() => null)));
    const box = $('.sp-final', veil);
    if (!box || got.every((b) => !b)) return;
    const where = got.find((b) => b)?.circle ? '同伴圈' : got.find((b) => b)?.name || '班上';
    const items = C.maps.map((m, i) => got[i]?.me ? `<li><b>${esc(m.name)}</b><span>第 ${got[i].me.rank} 名・${boards.fmt(got[i].board.unit, got[i].me.score)}</span></li>` : '').join('');
    if (!items) return;
    $('.sp-save', box)?.insertAdjacentHTML('afterend', `<div class="bd-top"><h4>🏆 這週在${esc(where)}的名次</h4><ol class="sp-wk">${items}</ol>
      <button type="button" class="ghost small" data-bd-open>看排行</button></div>`);
    openBoardBtn();
  }

  intro();
}

// ---------- 一場比賽（canvas） ----------
// onEnd(myScore, trace, row)：row＝這場名次 [{p, score}]，也會順便把分數加進 players[].pts
function play(map, players, onEnd) {
  veil.innerHTML = `<canvas class="sp-cv"></canvas>
    <div class="sp-hud"><b data-title>${esc(map.name)}</b><span data-t></span></div>
    <p class="sp-goalbar" data-goal>${esc(map.goal)}</p>
    ${map.ev === 'run' ? '<button type="button" class="sp-jumpbtn" data-jump aria-label="跳">跳</button>' : ''}
    <button class="x" data-quit aria-label="離開比賽"></button>`;
  dropCanvas();
  const cv = $('canvas', veil), ctx = cv.getContext('2d');
  cvNow = cv;
  let W = 0, H = 0, dpr = 1;
  const fit = () => { dpr = Math.min(2, devicePixelRatio || 1); W = veil.clientWidth || innerWidth; H = veil.clientHeight || innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  fit();
  addEventListener('resize', fit);
  const bgP = img(`img/sports/${map.id}.webp`);
  let bg = null; bgP.then((b) => { bg = b; });
  $('[data-quit]', veil).onclick = () => { removeEventListener('resize', fit); close(); };
  const end = (myScore, trace, row) => {
    removeEventListener('resize', fit); cancelAnimationFrame(raf); keyOff?.(); keyOff = null;
    row.forEach((r, k) => { r.p.pts += POINTS[k] ?? 0; });
    onEnd(myScore, trace, row);
  };
  const setGoal = (t) => { const g = $('[data-goal]', veil); if (g && g.textContent !== t) { g.textContent = t; g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash'); } };
  if (map.ev === 'run') runRace(); else jumpEvent();

  // 背景：照高度鋪滿，左右鏡像接起來就不會有接縫
  function drawBg(scroll = 0) {
    ctx.fillStyle = '#9ad7f5'; ctx.fillRect(0, 0, W, H);
    if (!bg) return;
    const bh = H, bw = bh * bg.width / bg.height;
    let x0 = -((scroll % (bw * 2)) + bw * 2) % (bw * 2);
    for (let x = x0, k = 0; x < W; x += bw, k++) {
      const flip = Math.round((x - x0) / bw) % 2 === 1;
      if (flip) { ctx.save(); ctx.translate(x + bw, 0); ctx.scale(-1, 1); ctx.drawImage(bg, 0, 0, bw, bh); ctx.restore(); }
      else ctx.drawImage(bg, x, 0, bw, bh);
    }
  }
  function drawPet(art, pose, x, footY, h, alpha = 1, label = null, me = false) {
    const im = art?.[pose] ?? art?.idle; if (!im) return;
    const w = h * im.width / im.height;
    ctx.globalAlpha = alpha;
    ctx.drawImage(im, x - w / 2, footY - h, w, h);
    ctx.globalAlpha = 1;
    if (label) {
      ctx.font = `900 ${Math.max(11, h * 0.16)}px system-ui, sans-serif`; ctx.textAlign = 'center';
      const tw = ctx.measureText(label).width + 12, ty = footY - h - 6;
      ctx.fillStyle = me ? '#ffb43c' : 'rgba(255,255,255,.85)'; roundRect(x - tw / 2, ty - 18, tw, 20, 10); ctx.fill();
      ctx.fillStyle = '#5a3a1e'; ctx.fillText(label, x, ty - 3);
    }
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function bigText(t, y, size = 54, color = '#fff') {
    ctx.font = `900 ${size}px system-ui, sans-serif`; ctx.textAlign = 'center';
    ctx.lineWidth = size / 6; ctx.strokeStyle = '#5a3a1e'; ctx.strokeText(t, W / 2, y); ctx.fillStyle = color; ctx.fillText(t, W / 2, y);
  }

  // ===== 衝刺跨欄 =====
  function runRace() {
    const me = players[0];
    const L = map.len, items = map.items.map((o) => ({ ...o, down: [] }));
    const ab = ability(me.species, me.stage, 'run');
    const vmax = 5.5 + 3 * ab;                 // 公尺/秒
    const P = { x: 0, v: 0, y: 0, vy: 0, g: 0, red: 0, stun: 0, splash: 0, t: 0, done: null, trace: [], tr: 0, step: 0, firstHurdle: true };
    // 對手：同學有紀錄就照影子重播，沒有就照他的夥伴能力模擬一條
    const rivals = players.slice(1).map((p) => {
      const g = p.runs?.[map.id];
      if (g?.trace?.length) return { p, trace: g.trace, time: g.score / 100 };
      const a = ability(p.species, p.stage, 'run'), v = (5.5 + 3 * a) * rnd(0.8, 0.95);
      const time = 1.2 + L / v + (Math.random() < 0.4 ? 0.8 : 0) + (items.some((o) => o.k === 'p') ? rnd(0.2, 0.8) : 0);
      const tr = []; for (let t = 0; t < time + 0.2; t += 0.2) tr.push(Math.round(Math.min(L, L * Math.max(0, t - 0.6) / (time - 0.6)) * 10));
      return { p, trace: tr, time };
    });
    let count = 3.2, last = performance.now(), started = false, endT = 0;
    const tap = () => {
      if (count > 0 || P.done) return;
      if (P.stun > 0) return;
      P.g = Math.min(1.25, P.g + 0.18); P.step++;
    };
    const jump = () => {
      if (count > 0 || P.done || P.stun > 0 || P.y > 0) return;
      P.vy = 6.3; P.y = 0.001; sfx('SE-02');
    };
    let sy = null, jumped = false;
    cv.addEventListener('pointerdown', (e) => { sy = e.clientY; jumped = false; tap(); });
    cv.addEventListener('pointermove', (e) => { if (sy != null && !jumped && sy - e.clientY > 30) { jumped = true; jump(); } });
    const onUp = () => { sy = null; };
    addEventListener('pointerup', onUp);
    const jb = $('[data-jump]', veil);
    jb.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); jump(); });
    const onKey = (e) => {
      if (e.repeat) return;
      if (['ArrowUp', 'KeyW'].includes(e.code)) { e.preventDefault(); jump(); }
      else if (['Space', 'ArrowRight', 'KeyD', 'Enter', 'KeyJ', 'KeyF'].includes(e.code)) { e.preventDefault(); tap(); }
    };
    addEventListener('keydown', onKey); keyOff = () => { removeEventListener('keydown', onKey); removeEventListener('pointerup', onUp); };
    const near = () => items.some((o) => o.x - P.x > 0 && o.x - P.x < 2.4);

    function step(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (count > 0) { count -= dt; if (count <= 0) { started = true; sfx('SE-20'); } }
      else if (!P.done) {
        P.t += dt;
        // 速度條：每點一下 +0.18，不點就慢慢掉（一秒點 3 下左右會停在綠色）；超過 1 是紅色，停在紅色太久會絆倒
        P.g = Math.max(0, P.g - 0.42 * dt);
        if (P.g > 1.02) { P.red += dt; if (P.red > 0.35) trip('點太快了，絆倒！'); } else P.red = 0;
        P.stun = Math.max(0, P.stun - dt); P.splash = Math.max(0, P.splash - dt);
        const target = P.stun > 0 ? 0.6 : vmax * Math.min(1, P.g) * (P.splash > 0 ? 0.45 : 1);
        P.v += (target - P.v) * Math.min(1, dt * 3.2);
        if (P.y > 0) { P.vy -= 18 * dt; P.y += P.vy * dt; if (P.y <= 0) { P.y = 0; P.vy = 0; } }
        P.x += P.v * dt;
        for (const o of items) {
          if (o.k === 'h' && !o.down.includes(0) && Math.abs(o.x - P.x) < 0.3 && P.y < 0.5) { o.down.push(0); trip('撞到欄架了！'); }
          if (o.k === 'p' && P.y <= 0 && P.x > o.x && P.x < o.x + o.w && !o.wet) { o.wet = true; P.splash = 0.8; sfx('SE-02'); setGoal('噗通！跑快一點再跳，才跳得過水窪'); }
        }
        P.tr += dt; if (P.tr >= 0.2) { P.tr -= 0.2; P.trace.push(Math.round(Math.min(L, P.x) * 10)); }
        if (P.x >= L) { P.done = P.t; P.trace.push(L * 10); sfx('SE-20'); endT = 0; }
        // 目標說明跟著狀況換（進場引導：左下一句話告訴孩子現在要做什麼）
        if (!P.done && P.stun <= 0 && P.splash <= 0) {
          const ahead = items.find((o) => o.x - P.x > 0 && o.x - P.x < 3.2);
          if (ahead) setGoal(ahead.k === 'h' ? '欄架！往上滑或按「跳」' : '水窪！要跑快才跳得過，快到邊邊時跳'); else if (P.g > 1) setGoal('太快了！慢一點，回到綠色'); else if (P.g < 0.6) setGoal('多點幾下，讓速度條到綠色'); else setGoal('保持節奏，綠色最快！');
        }
        jb.classList.toggle('hot', near() && P.y <= 0);
      } else { endT += dt; }
      draw();
      if (P.done && endT > 1.6) {
        const row = [{ p: players[0], score: Math.round(P.done * 100) }, ...rivals.map((r) => ({ p: r.p, score: Math.round(r.time * 100) }))].sort((a, b) => a.score - b.score);
        return end(Math.round(P.done * 100), P.trace, row);
      }
      raf = requestAnimationFrame(step);
    }
    function trip(msg) { if (P.stun > 0) return; P.stun = 0.75; P.g = 0.35; P.red = 0; P.v *= 0.35; sfx('SE-02'); setGoal(msg); }

    function draw() {
      // 直拿畫面窄：一公尺放大一點，夥伴和欄架才看得清楚；橫拿矮螢幕：跑道往上收，別被下面的說明和跳鈕蓋住
      const ppm = Math.min(W / (H > W ? 7.5 : 10), H * 0.11), laneH = Math.max(14, Math.min((H * 0.25) / players.length, ppm * 0.5));
      const groundY = Math.min(H * 0.72, H - (H <= 480 ? 86 : H > W ? 132 : 0) - players.length * laneH);
      const cam = P.x - (W * 0.32) / ppm;
      drawBg(cam * ppm * 0.35);
      // 跑道
      const lanes = players.length;
      for (let k = 0; k < lanes; k++) {
        const y = groundY + k * laneH;
        ctx.fillStyle = k % 2 ? '#d9764a' : '#e08455'; ctx.fillRect(0, y, W, laneH);
        ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(0, y, W, 2);
      }
      ctx.fillStyle = '#7cc35a'; ctx.fillRect(0, groundY + lanes * laneH, W, H);
      const sx = (x) => (x - cam) * ppm;
      // 起點、終點線
      for (const [x, c] of [[0, '#fff'], [L, null]]) {
        const X = sx(x); if (X < -20 || X > W + 20) continue;
        if (c) { ctx.fillStyle = c; ctx.fillRect(X - 3, groundY, 6, lanes * laneH); }
        else for (let k = 0; k < lanes * 2; k++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (k + j) % 2 ? '#222' : '#fff'; ctx.fillRect(X + j * 8, groundY + k * laneH / 2, 8, laneH / 2); }
      }
      // 距離刻度
      ctx.font = `900 ${Math.max(11, laneH * 0.5)}px system-ui`; ctx.textAlign = 'center';
      for (let m = 10; m < L; m += 10) { const X = sx(m); if (X > -20 && X < W + 20) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText(`${m}m`, X, groundY - 6); } }
      // 障礙（每條跑道都有）＋選手：從後面的跑道畫到前面
      const rx = rivals.map((r) => traceAt(r.trace, P.t, L));
      for (let k = lanes - 1; k >= 0; k--) {
        const foot = groundY + (lanes - 1 - k) * laneH + laneH * 0.85;
        for (const o of items) {
          const X = sx(o.x); if (X < -80 || X > W + 80) continue;
          if (o.k === 'p') { ctx.fillStyle = 'rgba(70,160,230,.85)'; ctx.beginPath(); ctx.ellipse(X + o.w * ppm / 2, foot - laneH * 0.3, o.w * ppm / 2, laneH * 0.42, 0, 0, 7); ctx.fill(); }
          else hurdle(X, foot, ppm, k === 0 && o.down.includes(0));
        }
        if (k === 0) {
          const pose = P.stun > 0 ? 'land' : P.y > 0 ? 'jump' : P.done ? 'cheer' : P.v > 0.5 ? (Math.floor(P.x * 2.2) % 2 ? 'walk1' : 'walk2') : 'idle';
          drawPet(players[0].art, pose, sx(P.x), foot - P.y * ppm, ppm * 1.25, 1, players[0].label, true);
        } else {
          const r = rivals[k - 1], x = rx[k - 1];
          const moving = P.t > 0 && x < L;
          const yJ = moving && items.some((o) => o.k === 'h' && Math.abs(o.x - x) < 0.6) ? 0.45 * ppm : 0;
          drawPet(r.p.art, x >= L ? 'cheer' : yJ ? 'jump' : moving ? (Math.floor(x * 2.2) % 2 ? 'walk1' : 'walk2') : 'idle', sx(x), foot - yJ, ppm * 1.0, 0.62, r.p.label);
        }
      }
      // 速度條（上方中間）
      const bw = Math.min(W * 0.5, 340), bx = (W - bw) / 2, by = 58, bh = 18;
      ctx.fillStyle = 'rgba(255,255,255,.9)'; roundRect(bx - 4, by - 4, bw + 8, bh + 8, 12); ctx.fill();
      const zone = (a, b, c) => { ctx.fillStyle = c; ctx.fillRect(bx + bw * a / 1.25, by, bw * (b - a) / 1.25, bh); };
      zone(0, 0.7, '#f3d36b'); zone(0.7, 1.0, '#58c46b'); zone(1.0, 1.25, '#e8574a');
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(bx + bw * Math.min(1.25, P.g) / 1.25 - 3, by - 6, 6, bh + 12);
      // 進度條（每位選手跑到哪）
      const px = bx, pw = bw, py = by + bh + 16;
      ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.fillRect(px, py - 3, pw, 6);
      rx.forEach((x) => { ctx.fillStyle = '#8a8a8a'; ctx.beginPath(); ctx.arc(px + pw * Math.min(1, x / L), py, 5, 0, 7); ctx.fill(); });
      ctx.fillStyle = '#ff9a1f'; ctx.beginPath(); ctx.arc(px + pw * Math.min(1, P.x / L), py, 7, 0, 7); ctx.fill();
      const tEl = $('[data-t]', veil); if (tEl) tEl.textContent = `${P.t.toFixed(1)} 秒`;
      if (count > 0) bigText(count > 0.2 ? String(Math.ceil(count - 0.2)) : '跑！', H * 0.4, 90);
      else if (P.t < 0.8 && started) bigText('跑！', H * 0.4, 90);
      if (P.done) bigText(`終點！${P.done.toFixed(2)} 秒`, H * 0.38, 46, '#ffe066');
    }
    function hurdle(X, foot, ppm, down) {
      const h = 0.5 * ppm, w = 0.5 * ppm;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 2;
      if (down) { ctx.save(); ctx.translate(X, foot); ctx.rotate(-1.2); ctx.fillStyle = '#e8574a'; ctx.fillRect(-w / 2, -h, w, h * 0.22); ctx.restore(); return; }
      ctx.fillRect(X - w / 2, foot - h, 4, h); ctx.fillRect(X + w / 2 - 4, foot - h, 4, h);
      for (let j = 0; j < 4; j++) { ctx.fillStyle = j % 2 ? '#fff' : '#e8574a'; ctx.fillRect(X - w / 2 + j * w / 4, foot - h, w / 4, h * 0.22); }
      ctx.strokeRect(X - w / 2, foot - h, w, h * 0.22);
    }
    raf = requestAnimationFrame((t) => { last = t; step(t); });
  }

  // ===== 跳高 =====
  function jumpEvent() {
    const me = players[0];
    const ab = ability(me.species, me.stage, 'jump');
    const maxH = 0.6 + 0.9 * ab;              // 公尺：完美時機能跳到的高度
    const rivals = players.slice(1).map((p) => {
      const g = p.runs?.[map.id];
      if (g?.score) return { p, score: g.score };
      const a = ability(p.species, p.stage, 'jump');
      return { p, score: Math.round((0.6 + 0.9 * a) * (0.45 + 0.55 * rnd(0.65, 0.96)) * 100) };
    });
    const J = { n: 0, bar: 60, best: 0, heights: [], phase: 'ready', m: 0, dir: 1, t: 0, hold: false, h: 0, cleared: false, anim: 0, msg: '' };
    let last = performance.now(), T = 0;
    const zoneC = () => (map.wind ? 0.82 + 0.11 * Math.sin(T * 1.7) + 0.04 * Math.sin(T * 4.3) : 0.84);
    const ZW = 0.07;
    const down = () => { if (J.phase === 'ready') { J.phase = 'charge'; J.m = 0; J.dir = 1; } else if (J.phase === 'shown') nextJump(); };
    const up = () => {
      if (J.phase !== 'charge') return;
      const acc = 1 - Math.min(1, Math.abs(J.m - zoneC()) / 0.45);
      J.h = maxH * (0.45 + 0.55 * acc);
      J.cleared = J.h * 100 >= J.bar;
      J.acc = acc; J.phase = 'fly'; J.anim = 0; sfx('SE-02');
    };
    cv.addEventListener('pointerdown', down);
    addEventListener('pointerup', up);
    const onKey = (e) => { if (['Space', 'ArrowUp', 'Enter'].includes(e.code)) { e.preventDefault(); if (e.type === 'keydown' && !e.repeat) down(); if (e.type === 'keyup') up(); } };
    addEventListener('keydown', onKey); addEventListener('keyup', onKey);
    keyOff = () => { removeEventListener('keydown', onKey); removeEventListener('keyup', onKey); removeEventListener('pointerup', up); };
    function nextJump() {
      J.n++;
      if (J.n >= 3) {
        const myScore = J.best || 0;
        const row = [{ p: players[0], score: myScore || null }, ...rivals.map((r) => ({ p: r.p, score: r.score }))]
          .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        return end(myScore, J.heights, row);
      }
      J.phase = 'ready';
      setGoal(map.wind ? '再一次！看準綠區再放開' : '按住蓄力，指針到綠色時放開');
    }
    function step(now) {
      const dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt;
      if (J.phase === 'charge') {
        J.m += J.dir * dt / 0.75;
        if (J.m >= 1) { J.m = 1; J.dir = -1; } if (J.m <= 0) { J.m = 0; J.dir = 1; }
      } else if (J.phase === 'fly') {
        J.anim += dt;
        if (J.anim > 2.1) {
          J.heights.push(Math.round(J.h * 100));
          if (J.cleared) { J.best = Math.max(J.best, Math.round(J.h * 100)); J.msg = `過了！跳了 ${Math.round(J.h * 100)} 公分`; sfx('SE-20'); J.bar = Math.max(J.bar, Math.round(J.h * 100)) + 10; }
          else J.msg = J.acc > 0.8 ? '差一點點！' : J.m > zoneC() ? '太晚放開了，早一點' : '太早放開了，晚一點';
          J.phase = 'shown';
          setGoal(J.n >= 2 ? '點一下看這場成績' : '點一下跳下一跳');
        }
      }
      draw();
      raf = requestAnimationFrame(step);
    }
    function draw() {
      drawBg(0);
      const groundY = H * 0.8, ppm = Math.min(H * 0.32, W * (H > W ? 0.28 : 0.22));   // 1 公尺幾 px（直拿畫面窄，放大一點）
      const barX = W * 0.58;
      const tEl = $('[data-t]', veil); if (tEl) tEl.textContent = `第 ${Math.min(3, J.n + 1)} 跳 / 3・最好 ${J.best ? J.best + ' 公分' : '—'}`;
      // 墊子
      ctx.fillStyle = '#3b7bd8'; roundRect(barX + 10, groundY - 26, ppm * 0.9, 30, 10); ctx.fill();
      // 橫桿與架子
      const barY = groundY - J.bar / 100 * ppm;
      const knocked = J.phase !== 'ready' && J.phase !== 'charge' && !J.cleared && J.anim > 1.0;
      ctx.fillStyle = '#fff'; ctx.fillRect(barX - 4, groundY - 1.9 * ppm, 8, 1.9 * ppm); ctx.fillRect(barX + 40, groundY - 1.9 * ppm, 8, 1.9 * ppm);
      if (knocked) { ctx.save(); ctx.translate(barX, groundY - 8); ctx.rotate(0.15); ctx.fillStyle = '#e8574a'; ctx.fillRect(0, 0, 70, 7); ctx.restore(); }
      else for (let j = 0; j < 6; j++) { ctx.fillStyle = j % 2 ? '#fff' : '#e8574a'; ctx.fillRect(barX - 6 + j * 10, barY - 4, 10, 7); }
      // 高度尺（左邊）＋同學的旗子
      const sx = 14;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; roundRect(sx - 6, groundY - 1.9 * ppm - 12, 70, 1.9 * ppm + 24, 10); ctx.fill();
      ctx.font = '900 12px system-ui'; ctx.textAlign = 'left';
      for (let c = 40; c <= 180; c += 20) { const y = groundY - c / 100 * ppm; ctx.fillStyle = '#5a3a1e'; ctx.fillRect(sx, y, 10, 2); ctx.fillText(`${c}`, sx + 13, y + 4); }
      rivals.forEach((r) => { const y = groundY - r.score / 100 * ppm; const im = r.p.art?.idle; ctx.fillStyle = '#8a8a8a'; ctx.fillRect(sx + 40, y - 1, 18, 3); if (im) ctx.drawImage(im, sx + 44, y - 16, 14, 14 * im.height / im.width); });
      if (J.best) { const y = groundY - J.best / 100 * ppm; ctx.fillStyle = '#ff9a1f'; ctx.fillRect(sx, y - 2, 58, 4); }
      // 風向袋
      if (map.wind) {
        const wx = W - 44, wy = Math.max(70, H * 0.5 - Math.min(H * 0.5, 260) / 2 - 50), a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(T * 1.7));
        ctx.fillStyle = '#fff'; ctx.fillRect(wx, wy, 4, 34);
        ctx.save(); ctx.translate(wx + 2, wy + 4); ctx.rotate(Math.PI - a * 1.4);
        for (let j = 0; j < 4; j++) { ctx.fillStyle = j % 2 ? '#fff' : '#e8574a'; ctx.fillRect(0, -9 + j, 12, 18 - j * 2); ctx.translate(12, 0); }
        ctx.restore();
      }
      // 夥伴
      const startX = Math.max(W * 0.18, 112), takeoff = barX - 0.55 * ppm, landX = barX + 0.55 * ppm;
      let x = startX, y = groundY, pose = 'idle';
      if (J.phase === 'fly') {
        const a = J.anim;
        if (a < 0.7) { x = startX + (takeoff - startX) * (a / 0.7); pose = Math.floor(a * 10) % 2 ? 'walk1' : 'walk2'; }
        else if (a < 1.6) { const u = (a - 0.7) / 0.9; x = takeoff + (landX - takeoff) * u; y = groundY - (J.h * ppm) * 4 * u * (1 - u) * 1.0; pose = 'jump'; }
        else { x = landX; pose = J.cleared ? 'cheer' : 'land'; }
      } else if (J.phase === 'shown') { x = landX; pose = J.cleared ? 'cheer' : 'land'; }
      else if (J.phase === 'charge') pose = 'land';
      drawPet(me.art, pose, x, y, Math.min(ppm * 0.62, H * 0.2), 1, me.label, true);
      // 蓄力條（右邊）
      if (J.phase === 'ready' || J.phase === 'charge') {
        const mh = Math.min(H * 0.5, 260), mx = W - 54, my = H * 0.5 - mh / 2 + 30;
        ctx.fillStyle = 'rgba(255,255,255,.92)'; roundRect(mx - 8, my - 8, 40, mh + 16, 14); ctx.fill();
        ctx.fillStyle = '#f3d36b'; ctx.fillRect(mx, my, 24, mh);
        const c = zoneC();
        ctx.fillStyle = '#58c46b'; ctx.fillRect(mx, my + mh * (1 - c - ZW), 24, mh * ZW * 2);
        ctx.fillStyle = '#e8574a'; ctx.fillRect(mx, my, 24, mh * 0.05);
        ctx.fillStyle = '#5a3a1e'; ctx.fillRect(mx - 6, my + mh * (1 - J.m) - 3, 36, 6);
        if (J.phase === 'ready') bigText('按住蓄力', H * 0.3, 40);
      }
      if (J.phase === 'shown') bigText(J.msg, H * 0.3, 38, J.cleared ? '#ffe066' : '#fff');
    }
    raf = requestAnimationFrame((t) => { last = t; step(t); });
  }
}

// 影子重播：trace 是每 0.2 秒的位置（公尺×10）
function traceAt(trace, t, L) {
  if (!trace?.length) return 0;
  const i = t / 0.2, a = Math.floor(i);
  if (a >= trace.length - 1) return Math.min(L, trace[trace.length - 1] / 10);
  return (trace[a] + (trace[a + 1] - trace[a]) * (i - a)) / 10;
}
