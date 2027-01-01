// 聖誕活動：雪山滑雪橇（2026-11-19 Chuck：玩法像 Ski Safari 那種無盡下坡，提案頁第二版 A）
// 自己的夥伴坐雪橇往下衝，沒有終點，後面雪崩越滾越快，被追上才結束；地形一段一段隨機接（緩坡、陡坡、小山丘、平地、跳台、斷崖、大波浪）。
//   點一下＝跳；在空中按住＝後空翻，平穩落地加速（翻越多圈加速越久）；落地歪掉會摔一下變慢。
//   2026-11-19 Chuck 要像 Ski Safari 的飛行：重力變輕、跳台斷崖加大、飛到最高點會停一下；
//   大冠鷲會把夥伴抓起來飛一段（按住往上拉、放開順著重力慢慢滑下來，角度跟著速度）；後空翻圈數決定加速的火焰（1 圈橘火、2 圈藍火、3 圈以上彩虹火，火燒著撞得碎石頭）。
//   同天晚上 Chuck：坐騎都要有速度加成、會跑；拿掉點兩下俯衝（照物理的加速度和角度）；撞石頭要有打擊感（頓一下、震動、碎片、被撞飛）。
//   坐騎：麋鹿（空中多跳一次）、小北極熊（撞開石頭）、大雪球（滾過一切，6 秒後散掉）。從坐騎摔下來不算輸，回到雪橇。
//   撿雪花、禮物；經過山腳小屋時禮物丟進煙囪，一個禮物多 1 片雪花。
//   夥伴本事：獨角獸、藍鵲多跳一次；小火龍撞石頭不會摔；小貓、石虎吸雪花範圍大。
// 一趟結束把撿到的雪花和距離送到 park_snow_ski_done（每天最多 12 片，伺服器算）。
import * as auth from './auth.js';
import * as playlog from './playlog.js';
let leave = null;
import * as snow from './snow.js';
import * as cny from './cny.js';
import * as boards from './boards.js';
// 2026-12-31 過年活動：同一支程式換成「年獸峰」（js/cny.js、supabase/park_cny.sql）。物理、地形、後空翻、打擊感全部一樣，換的是：
//   雪崩→年獸（越跑越快，撿到鞭炮會被嚇退一段）、雪花→小紅包、禮物→紅包袋（經過三合院拜年才收下，一袋 2 個）、
//   麋鹿→舞獅（空中多跳一次）、小北極熊→小羊（撞開石頭）、大雪球→金元寶、大冠鷲→天燈（按住往上飄、放開慢慢降）、雪山→春天山路
const THEMES = {
  xmas: { st: snow, board: 'ski-xmas26', base: 'img/xmas/ski-', mu: 'MU-58', title: '雪山滑雪橇', icon: 'img/xmas/sled.webp', coin: () => snow.SNOW, cur: '雪花', unit: '片',
    log: ['ski', '雪橇峰'], done: (n, d) => auth.snow.ski(n, d), best: (s) => s?.ski?.best, today: (s) => s?.today?.ski, cap: (s) => s?.caps?.ski ?? 12,
    sprites: { deer: 'deer', bear: 'bear', ball: 'ball', rock: 'rock', gift: 'gift', house: 'house', pine: 'pine', wave: 'wave', sled: 'sled', eagle: 'eagle' },
    pick: 'img/xmas/snow.webp', giftN: 1, sky: ['#22346b', '#8fb4e6'], far: '#c9dbf3', mid: '#b3cbec', tree: '#93b2dc', slope: ['#ffffff', '#cfe2f7'], edge: '#a9c8ec', wall: '#ffffff', ink: '#1d3d7a',
    mounts: { deer: '騎上麋鹿！', bear: '騎上北極熊！', ball: '大雪球！' }, flyer: '大冠鷲！按住往上飛', delivered: (n) => `禮物送到了！雪花 +${n}`,
    lead: (name) => `${name}坐上雪橇往山下衝，別被後面的雪崩追上！`, tip: '點一下跳，空中按住翻滾',
    how: ['<li>坐騎都跑得比雪橇快；看到<b>大冠鷲</b>就跳起來抓住牠：<b>按住</b>往上飛，<b>放開</b>慢慢滑下來，順著下坡落地會更快</li>',
          '<li>跳上<b>麋鹿</b>可以在空中多跳一次、<b>小北極熊</b>撞得開石頭、<b>大雪球</b>什麼都滾得過</li>',
          '<li>撿<b>雪花</b>和<b>禮物</b>；經過山腳小屋時禮物會丟進煙囪，多拿雪花</li>'] },
  cny: { st: cny, board: 'nian-cny27', base: 'img/cny/ski/', mu: 'MU-60', title: cny.NAME, icon: 'img/cny/ski/nian.webp', coin: () => cny.HB, cur: '紅包', unit: '個',
    log: ['nian', cny.NAME], done: (n, d) => auth.cny.run(n, d), best: (s) => s?.run?.best, today: (s) => s?.today?.run, cap: (s) => s?.caps?.run ?? 12,
    sprites: { deer: 'lion', bear: 'goat', ball: 'ingot', rock: 'rock', gift: 'bag', house: 'house', pine: 'plum', wave: 'nian', eagle: 'lantern', cracker: 'cracker', scared: 'nian-scared',
      bgFar: 'bg-far', bgMid: 'bg-mid', bgGrass: 'bg-grass', bgGround: 'bg-ground' },
    foot: true,   // 2027-01-01 Chuck「怎麼還是雪橇啦」：夥伴自己用腳跑，不坐雪橇
    midFill: '#38602a',
    pick: 'img/cny/hb.webp', giftN: 2, sky: ['#ff9a6b', '#ffe2b8'], far: '#f6c9a0', mid: '#e7b48a', tree: '#d79b78', slope: ['#bfe39a', '#86c46a'], edge: '#5f9e4a', wall: '#fff1dc', ink: '#8a1f14',
    mounts: { deer: '騎上舞獅！', bear: '騎上小羊！', ball: '金元寶！' }, flyer: '天燈！按住往上飄', delivered: (n) => `新年快樂！紅包 +${n}`,
    lead: (name) => `${name}沿著春天的山路往下跑，別被後面的年獸追上！`, tip: '點一下跳，空中按住翻滾；撿鞭炮嚇年獸',
    how: ['<li>撿<b>紅包</b>和<b>紅包袋</b>；經過三合院時會進去拜年，一袋換 2 個紅包</li>'],
    // 路上會遇到的東西（2027-01-01 Chuck 問「白色的是羊嗎？又變成祥獸？」：那是隨機出現的坐騎，開場就用圖說清楚）
    legend: [['wave', '年獸', '在後面追你！'], ['cracker', '鞭炮', '撿到了年獸被嚇退'], ['deer', '舞獅', '騎上去，空中多跳一次'],
             ['bear', '小羊', '騎上去，撞得開石頭'], ['ball', '金元寶', '滾過一切，6 秒'], ['eagle', '天燈', '抓住後按住往上飄']] },
};
let T = THEMES.xmas, BOARD = T.board;
import { sfx, music, nowMusic } from './audio.js';
import * as FX from './fx.js';   // 畫面特效強度＋安全上限（齒輪「畫面特效」）

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ABILITY = {
  unicorn: ['air', '獨角獸：空中可以多跳一次'], magpie: ['air', '藍鵲：空中可以多跳一次'], 'flying-squirrel': ['air', '白面鼯鼠：空中可以多跳一次'],
  dragon: ['rock', '小火龍：撞到石頭也不會摔'], kitten: ['magnet', '小貓：吸雪花的範圍比較大'], 'leopard-cat': ['magnet', '石虎：吸雪花的範圍比較大'],
};

let veil = null, raf = 0, imgs = {}, cvNow = null, unbind = null;
// iPhone 的 canvas 記憶體要把寬高設 0 才會馬上放掉（只拿掉元素不會），滑幾次再進寵物島就超過上限閃退（2026-11-25）
function dropCanvas() { if (cvNow) { cvNow.width = 0; cvNow.height = 0; cvNow = null; } }
const EAGLE_TEST = /[?&]eagle=1/.test(location.search);   // 測試用：老鷹常常出現（tools/test/pet-preview.html?snow=1&eagle=1）
function load(src) { return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }

export async function openSki({ pet, onClose, theme = 'xmas' } = {}) {
  close();
  T = THEMES[theme] ?? THEMES.xmas; BOARD = T.board;
  const ST = T.st;
  leave = playlog.visit(...T.log);    // 遊玩紀錄：滑雪橇另外記一筆（管理員統計的「聖誕活動」／過年活動）
  veil = document.createElement('div');
  veil.className = `snow-veil ski${theme === 'cny' ? ' cny' : ''}`;
  // iPhone 長按會跳出「拷貝／查詢／翻譯」：整個滑雪畫面不讓選字、不跳選單
  for (const ev of ['contextmenu', 'selectstart', 'dragstart']) veil.addEventListener(ev, (e) => e.preventDefault());
  document.body.appendChild(veil);
  document.body.classList.add('ski-on');     // 後面的大地圖／寵物島先不畫
  // 滑雪放自己的歌（MU-58 雪橇鈴鐺），關掉再換回原本那首
  const prevMu = nowMusic();
  music(T.mu);
  const species = pet?.species ?? 'kitten', stage = pet?.stage ?? 1;
  const ab = ABILITY[species] ?? null;
  const SPRITES = Object.keys(T.sprites);
  const list = await Promise.all([...SPRITES.map((k) => load(`${T.base}${T.sprites[k]}.webp`)), load(`img/pet/${species}/${stage}-sit.webp`), load(`img/pet/${species}/${stage}-jump.webp`), load(T.pick),
    ...(T.foot ? [load(`img/pet/${species}/${stage}-walk1.webp`), load(`img/pet/${species}/${stage}-walk2.webp`)] : [])]);
  SPRITES.forEach((k, i) => { imgs[k] = list[i]; });
  imgs.pet = list[SPRITES.length]; imgs.petJump = list[SPRITES.length + 1] ?? imgs.pet; imgs.snow = list[SPRITES.length + 2];
  if (T.foot) imgs.walk = [list[SPRITES.length + 3] ?? imgs.pet, list[SPRITES.length + 4] ?? imgs.pet];
  intro();

  function intro(msg = null) {
    const s = ST.state();
    veil.innerHTML = `<div class="snow-box ski-intro${theme === 'cny' ? ' cny' : ''}" role="dialog" aria-modal="true" aria-label="${T.title}">
      <button class="x" data-close aria-label="關閉"></button>
      <div class="head"><img src="${T.icon}" alt=""><div><h2>${T.title}</h2><p>${T.foot ? `<img class="ski-me" src="img/pet/${esc(species)}/${stage}-idle.webp" alt="">` : ''}${esc(T.lead(pet?.name ?? '夥伴'))}</p></div>
        <span class="snow-bal${theme === 'cny' ? ' cny' : ''}">${T.coin()}<b>${s?.balance ?? 0}</b></span></div>
      ${msg ?? ''}
      <ul class="how">
        <li><b>點一下</b>跳起來；在空中<b>按住</b>會後空翻，平穩落地就加速：翻 1 圈橘色火焰、2 圈藍色火焰、3 圈彩虹火焰，火燒著撞得碎石頭</li>
        ${T.how.join('')}
        ${ab ? `<li class="ab">✨ ${esc(ab[1])}</li>` : ''}
      </ul>
      ${T.legend ? `<div class="ski-legend">${T.legend.map(([k, n, d]) => `<span><img src="${T.base}${T.sprites[k]}.webp" alt=""><b>${n}</b><small>${d}</small></span>`).join('')}</div>` : ''}
      <p class="best">我的最遠紀錄：<b>${T.best(s) ?? 0}</b> 公尺・今天${theme === 'cny' ? '年獸峰紅包' : '滑雪雪花'} ${T.today(s) ?? 0}/${T.cap(s)}${theme === 'cny' && s?.cny?.double_on ? '（大年初一加倍！）' : ''}</p>
      <div data-bd-slot></div>
      <div class="row end"><button type="button" class="btn" data-go>${theme === 'cny' ? '開始跑！' : '開始滑！'}</button></div>
    </div>`;
    $('[data-close]', veil).onclick = () => { close(); music(prevMu); onClose?.(); };
    $('[data-go]', veil).onclick = play;
    // 同伴圈前 3 名＋我第幾名（2026-12-03 共用活動排行榜）；榜沒裝或活動結束就不顯示
    const slot = $('[data-bd-slot]', veil);
    boards.topHtml(BOARD).then((h) => {
      if (!h || !slot.isConnected) return;
      slot.innerHTML = h;
      const b = $('[data-bd-open]', slot);
      if (b) b.onclick = () => boards.openModal(BOARD);
    });
  }

  function play() {
    veil.innerHTML = `<canvas class="ski-cv"></canvas>
      <div class="ski-hud"><span>${T.coin()}<b data-n>0</b></span><span class="gift"><img src="${T.base}${T.sprites.gift}.webp" alt=""><b data-g>0</b></span><span><b data-d>0</b> 公尺</span></div>
      <p class="ski-tip">${T.tip}</p>
      <button class="x" data-quit aria-label="結束"></button>`;
    dropCanvas();
    const cv = $('canvas', veil), ctx = cv.getContext('2d');
    cvNow = cv;
    let W = 0, H = 0;
    const fit = () => { const d = Math.min(2, devicePixelRatio || 1); W = veil.clientWidth; H = veil.clientHeight; cv.width = W * d; cv.height = H * d; cv.style.width = W + 'px'; cv.style.height = H + 'px'; ctx.setTransform(d, 0, 0, d, 0, 0); };
    fit();
    addEventListener('resize', fit);
    // 地形：越往右越低（y 往下變大），加幾個波浪和跳台
    // 地形：一段一段接下去，沒有終點。種類：緩坡、陡坡、小山丘連續起伏、平地、跳台、斷崖、大波浪；越滑越遠，陡坡和斷崖越多
    const STEP = 40, pts = [0];
    let segLeft = 0, seg = 'gentle', segN = 0, phase = 0;
    const TYPES = ['gentle', 'steep', 'moguls', 'flat', 'ramp', 'cliff', 'wave'];
    function pickSeg(x) {
      const far = Math.min(1, x / 40000);                 // 2 公里後最難
      const w = { gentle: 3 - far * 1.5, steep: 1 + far * 2, moguls: 1.5, flat: .8, ramp: 1.4, cliff: .3 + far * 1.5, wave: 1.2 };
      let r = Math.random() * TYPES.reduce((a, k) => a + w[k], 0);
      for (const k of TYPES) { r -= w[k]; if (r <= 0) return k; }
      return 'gentle';
    }
    function grow(upto) {
      while ((pts.length - 1) * STEP < upto) {
        const i = pts.length, x = i * STEP;
        if (segLeft <= 0) {
          seg = x < 800 ? 'gentle' : pickSeg(x);
          segN = { gentle: 14, steep: 10, moguls: 16, flat: 6, ramp: 8, cliff: 3, wave: 18 }[seg] + Math.floor(Math.random() * 6);
          segLeft = segN; phase = 0;
        }
        const k = segN - segLeft;                           // 這一段的第幾格
        let dy;
        if (seg === 'gentle') dy = .3;
        else if (seg === 'steep') dy = .75;
        else if (seg === 'flat') dy = .06;
        else if (seg === 'moguls') dy = .3 + Math.sin(k * STEP / 90 * Math.PI) * .55;
        else if (seg === 'wave') dy = .4 + Math.sin(k * STEP / 300 * Math.PI) * .7;
        else if (seg === 'ramp') dy = k < segN - 2 ? .1 - (k / segN) * 1.5 : 1.8;   // 往上翹，最後掉下去
        else dy = k === 1 ? 7 + Math.random() * 4 : .4;      // 斷崖：中間一格直直掉
        pts.push(pts[i - 1] + dy * STEP);
        segLeft -= 1;
      }
    }
    // 點和點之間用 Catmull-Rom 曲線接，坡度是連續的（以前用 cos 接，每 40px 坡度歸零一次，夥伴會一直抖）
    const hill = (x) => {
      if (x < 0) return x * .3;
      grow(x + STEP * 3);
      const i = Math.floor(x / STEP), t = x / STEP - i;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
      const t2 = t * t, t3 = t2 * t;
      return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    };
    const slope = (x) => (hill(x + 2) - hill(x - 2)) / 4;
    const lean = (x) => Math.atan((hill(x + 24) - hill(x - 24)) / 48);   // 雪橇有長度：前後兩點連線的角度，比單點穩
    const P = { x: 0, y: hill(0), vx: 420, vy: 0, a: 0, ground: true, air: 0, spin: 0, mount: null, mountT: 0, stun: 0, boost: 0, fire: 0, hang: 0, dive: false, eagle: 0 };
    const S = { t: 0, snow: 0, gifts: 0, ax: -1200, things: [], next: 500, over: false, holding: false, holdT: 0, tapAt: -9, deliver: [] };
    const G = 1100;
    const MOUNT_SPEED = { deer: 1.22, bear: 1.12, ball: 1.35 };   // 坐騎都比雪橇快：麋鹿跑最快、大雪球滾更快、北極熊慢一點但撞得開石頭                                    // 重力（輕一點，飛得久，才翻得了好幾圈）
    const extraJumps = () => (P.mount === 'deer' ? 1 : 0) + (ab?.[0] === 'air' ? 1 : 0);
    // 路上的東西：石頭、坐騎、雪花（一串弧線）、禮物、小屋（裝飾＋送禮）
    function spawn(x) {
      const r = Math.random();
      if (r < .3) S.things.push({ k: 'rock', x, r: 26 });
      else if (r < .4) S.things.push({ k: ['deer', 'bear', 'ball'][Math.floor(Math.random() * 3)], x, r: 34 });
      else if (r < .75) { for (let i = 0; i < 5; i++) S.things.push({ k: 'snow', x: x + i * 46, lift: 60 + Math.sin(i / 4 * Math.PI) * 70, r: 18 }); }
      else S.things.push({ k: 'gift', x, lift: 40 + Math.random() * 80, r: 22 });
      if (x > (EAGLE_TEST ? 600 : 2500) && Math.random() < (EAGLE_TEST ? .7 : .09)) S.things.push({ k: 'eagle', x: x + 120, lift: 230 + Math.random() * 90, r: 60 });   // 大冠鷲：要跳起來才抓得到
      if (Math.random() < .22) S.things.push({ k: 'house', x: x + 260, r: 0 });
      if (T.sprites.cracker && x > 1500 && Math.random() < .12) S.things.push({ k: 'cracker', x: x + 160, lift: 30 + Math.random() * 60, r: 26 });   // 鞭炮：嚇退年獸
      if (Math.random() < .5) S.things.push({ k: 'pine', x: x + 120 + Math.random() * 200, r: 0, bg: true });
    }
    function press(down) {
      if (S.over) return;
      S.holding = down;
      if (!down) return;
      S.holdT = 0;
      if (P.eagle > 0 || P.knock) return;             // 老鷹上：按住就是往上拉（在 update 裡算）
      if (P.ground) { P.vy = -700 - (P.mount === 'deer' ? 90 : 0); P.ground = false; P.air = extraJumps(); P.spin = 0; sfx('SE-02'); return; }
      if (P.air > 0) { P.air -= 1; P.vy = -620; }
    }
    function release() { P.eagle = 0; P.air = extraJumps(); P.spin = 0; }
    const down = (e) => { if (e.target.closest('[data-quit]')) return; e.preventDefault(); press(true); };
    const up = () => press(false);
    cv.addEventListener('pointerdown', down);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('blur', up);                    // 切到別的視窗：當作放開，不會一直翻
    // 手機長按：pointerdown 的 preventDefault 擋不住 iOS 的長按選取／放大鏡／整塊反白，要在 touchstart 擋（不能是 passive）
    const touch = (e) => { if (!e.target.closest('[data-quit]')) e.preventDefault(); };
    veil.addEventListener('touchstart', touch, { passive: false });
    const unsel = () => { const sel = getSelection(); if (sel && !sel.isCollapsed) sel.removeAllRanges(); };
    document.addEventListener('selectionchange', unsel);
    // 電腦空白鍵按住：系統會一直重送 keydown（重複鍵），以前每一下都當成「重新按」把按住時間歸零，翻一下就停（2026-11-27 Chuck）
    // 重複的 keydown 不理，空白鍵和↑兩個鍵都放開才算放開
    const keys = new Set();
    const key = (e) => {
      if (e.code !== 'Space' && e.code !== 'ArrowUp') return;
      e.preventDefault();
      if (e.type === 'keydown') { if (e.repeat || keys.has(e.code)) return; keys.add(e.code); if (keys.size === 1) press(true); }
      else { keys.delete(e.code); if (!keys.size) press(false); }
    };
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    unbind = () => {
      removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('blur', up);
      removeEventListener('keydown', key); removeEventListener('keyup', key); removeEventListener('resize', fit);
      document.removeEventListener('selectionchange', unsel); veil?.removeEventListener('touchstart', touch);
      unbind = null;
    };
    $('[data-quit]', veil).onclick = () => end();
    // 固定步長 1/120 秒算物理，畫面用前後兩步插值：不管手機每秒幾格，動起來都一樣順
    const FIX = 1 / 120;
    let last = performance.now(), acc = 0, prev = { x: P.x, y: P.y, a: P.a };
    const C = { x: P.x, y: P.y, z: 1 };                 // 鏡頭：平滑跟著，速度越快拉越遠
    const fx = [];                                      // 雪花粒子、速度線
    const tick = FX.meter();                           // 開場太卡就自動切輕柔
    raf = requestAnimationFrame(step);

    function step(now) {
      const real = Math.min(.1, (now - last) / 1000); last = now;
      tick(real); acc += real;
      while (acc >= FIX) {
        if (S.freeze > 0) { S.freeze -= FIX; acc -= FIX; continue; }   // 撞到的瞬間頓一下（打擊感）
        prev = { x: P.x, y: P.y, a: P.a }; if (!S.over) update(FIX); acc -= FIX;
      }
      const k = acc / FIX;
      draw({ x: prev.x + (P.x - prev.x) * k, y: prev.y + (P.y - prev.y) * k, a: prev.a + (P.a - prev.a) * k }, Math.min(.1, FIX + acc));
      if (veil) raf = requestAnimationFrame(step);
    }
    function update(dt) {
      S.t += dt;
      const base = 420 + Math.min(S.t, 120) * 5.4;         // 自己也越滑越快，但兩分鐘後就不會再快（雪崩會）
      if (P.stun > 0) P.stun -= dt;
      if (P.boost > 0 && (P.boost -= dt) <= 0) P.fire = 0;
      if (S.holding) S.holdT += dt;
      if (P.mount === 'ball' && (P.mountT -= dt) <= 0) P.mount = null;
      const want = (P.stun > 0 ? base * .45 : base) * (P.boost > 0 ? [1.4, 1.45, 1.62, 1.85][P.fire] : 1) * (P.eagle > 0 ? 1.45 : MOUNT_SPEED[P.mount] ?? 1);
      P.vx += (want - P.vx) * Math.min(1, dt * 2.2);
      P.x += P.vx * dt;
      if (P.eagle > 0) {
        // 被大冠鷲抓著：飛到坡上方 300 左右，沿路撿高空雪花；時間到放手
        // 按住：老鷹用力拍翅往上拉；放開：順著重力慢慢滑下來（角度跟著速度，越往下越快）
        P.eagle -= dt;
        if (S.holding) P.vy -= 1900 * dt; else P.vy += 520 * dt;
        P.vy = Math.max(-520, Math.min(700, P.vy));
        if (hill(P.x) - P.y > 480 && P.vy < 0) P.vy *= .9;          // 不會飛出天際
        P.y += P.vy * dt;
        P.vx += Math.max(0, P.vy) * .25 * dt;                         // 往下滑會加速
        P.a += (Math.atan2(P.vy, P.vx) * .8 - P.a) * Math.min(1, dt * 6);
        if (P.y >= hill(P.x)) { release(); land(); }
        else if (P.eagle <= 0) release();
      } else if (P.ground) {
        P.y = hill(P.x);
        P.a += (lean(P.x) - P.a) * Math.min(1, dt * 14);   // 角度慢慢轉過去，不會一格一格跳
        // 跳台頂端會飛起來
        const s1 = slope(P.x), s0 = slope(P.x - P.vx * dt);
        if (s0 < -.2 && s1 > .1) { P.ground = false; P.vy = -P.vx * .75; P.air = extraJumps(); P.spin = 0; }
        else if (slope(P.x + 20) > 2.2) { P.ground = false; P.vy = 0; P.air = extraJumps(); P.spin = 0; }   // 斷崖：直接飛出去
        else {
          // 衝過坡頂太快會自然飛起來（重力拉不住），不會硬貼著地面一頓一頓
          const curv = (slope(P.x + 6) - slope(P.x - 6)) / 12;
          if (curv > 0 && P.vx * P.vx * curv > G * 1.15) { P.ground = false; P.vy = P.vx * s1; P.air = extraJumps(); P.spin = 0; }
        }
      } else {
        // 飛到最高點停一下（夠高才停）
        const was = P.vy;
        if (P.hang > 0) P.hang -= dt;
        P.vy += G * dt * (P.hang > 0 ? .15 : 1);
        if (was < 0 && P.vy >= 0 && !P.knock && hill(P.x) - P.y > 140) P.hang = .3;
        P.y += P.vy * dt;
        if (P.knock) P.a += 13 * dt;                                       // 被石頭撞飛：往前翻滾
        else if (S.holding && S.holdT > .1) { P.a -= 7 * dt; P.spin += 7 * dt; }
        else {
          // 放開：停在當下的角度（不會反方向轉回去）；只有快要正的時候才輕輕扶正，落地角度要自己抓
          let d = (lean(P.x) - P.a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
          if (Math.abs(d) < .6) P.a += d * Math.min(1, dt * 3);
        }
        if (P.y >= hill(P.x)) land();
      }
      // 雪崩：比基本速度慢一點，摔倒就會被追上
      S.ax += (285 + S.t * 9.4) * dt;                     // 雪崩越滾越快，總有一天追上來；後空翻加速、騎坐騎才甩得開
      if (S.ax < P.x - 1200) S.ax = P.x - 1200;
      if (S.ax + 120 >= P.x) { end(); return; }
      if (S.scared > 0) S.scared -= dt;
      if (theme === 'cny' && P.x - S.ax < 420 && S.t - (S.roarAt ?? -9) > 4) { S.roarAt = S.t; sfx('SE-221', .7); }
      // 加速火焰：拖在雪橇後面
      if (P.boost > 0 && P.fire) for (let i = 0; i < 2; i++) fx.push({ k: 'fire', lv: P.fire, x: P.x - 34 + (Math.random() - .5) * 10, y: P.y - 20 + (Math.random() - .5) * 26, vx: -90 - Math.random() * 120, vy: -30 - Math.random() * 60, t: .45 + Math.random() * .2, t0: .65, r: 9 + Math.random() * 8, h: Math.random() * 360 });
      // 雪橇噴雪：越快噴越多
      if (P.ground && Math.random() < Math.min(1, P.vx / 500)) fx.push({ k: 'puff', x: P.x - 30, y: P.y - 4, vx: -60 - Math.random() * 80, vy: -80 - Math.random() * 120, t: .5 + Math.random() * .3, r: 3 + Math.random() * 4 });
      while (S.next < P.x + W * 2.2) { spawn(S.next); S.next += 260 + Math.random() * 260; }
      const mag = ab?.[0] === 'magnet' ? 70 : 40;
      for (const o of S.things) {
        if (o.gone || o.bg || o.k === 'house') {
          if (o.k === 'house' && !o.done && P.x > o.x) { o.done = true; if (S.gifts) { const n = S.gifts * T.giftN; S.snow += n; S.deliver.push({ x: o.x, y: hill(o.x) - 120, n, t: 1.4 }); S.gifts = 0; sfx(theme === 'cny' ? 'SE-222' : 'SE-20'); } }
          continue;
        }
        const oy = hill(o.x) - (o.lift ?? 0) - (o.k === 'rock' ? 10 : o.r);
        const d = Math.hypot(o.x - P.x, oy - (P.y - 30));
        if (o.k === 'snow' && d < mag) { o.gone = true; S.snow += 1; sfx('SE-01'); }
        else if (o.k === 'gift' && d < 46) { o.gone = true; S.gifts += 1; sfx('SE-01'); }
        else if (o.k === 'cracker' && d < 52) {
          // 鞭炮：劈哩啪啦，年獸嚇得往後跳一大段（最多退到畫面外）
          o.gone = true; sfx('SE-220'); S.scared = 1.2; S.ax = Math.max(S.ax - 700, P.x - 1400); S.shake = FX.shakeSec(.2);
          for (let i = 0; i < FX.parts(14); i++) fx.push({ k: 'puff', c: ['#ff4a3a', '#ffd23f', '#fff1a8'][i % 3], x: P.x + (Math.random() - .5) * 40, y: P.y - 40, vx: (Math.random() - .5) * 420, vy: -120 - Math.random() * 300, t: .6, r: 3 + Math.random() * 4 });
          S.deliver.push({ x: P.x, y: P.y - 130, n: 0, t: 1.1, text: '劈哩啪啦！年獸嚇跑了！', big: true });
        }
        else if (o.k === 'eagle' && d < 70 && !P.ground && P.eagle <= 0) { o.gone = true; P.eagle = 4; P.eagle = 5; P.mount = null; P.hang = 0; P.vy = Math.min(P.vy, -200); sfx('SE-20');
          for (let i = 0; i < 12; i++) S.things.push({ k: 'snow', x: P.x + 300 + i * 70, lift: 300 + Math.sin(i / 3) * 40, r: 18 });
          S.deliver.push({ x: P.x, y: P.y - 140, n: 0, t: 1.6, text: T.flyer }); }
        else if (['deer', 'bear', 'ball'].includes(o.k) && d < 50 && P.eagle <= 0) { o.gone = true; P.mount = o.k; P.mountT = 6; sfx('SE-20'); S.deliver.push({ x: P.x, y: P.y - 130, n: 0, t: 1, text: T.mounts[o.k] }); }
        else if (o.k === 'rock' && d < 38 && P.y > oy - 30) {
          o.gone = true;
          const smash = P.mount === 'bear' || P.mount === 'ball' || ab?.[0] === 'rock' || (P.boost > 0 && P.fire);
          shards(o.x, oy, smash ? 14 : 9);
          if (smash) { sfx('SE-02'); S.freeze = FX.stop(.05); S.shake = FX.shakeSec(.25); S.deliver.push({ x: o.x, y: oy - 60, n: 0, t: .7, text: '碎！', big: true }); }
          else knock(o.x, oy);
        }
      }
      S.things = S.things.filter((o) => o.x > S.ax - 300);
      S.deliver.forEach((d) => { d.t -= dt; d.y -= 30 * dt; });
      S.deliver = S.deliver.filter((d) => d.t > 0);
      if ((S.hud = (S.hud ?? 0) + 1) % 6 === 0) {
        $('[data-n]', veil).textContent = S.snow;
        $('[data-g]', veil).textContent = S.gifts;
        $('[data-d]', veil).textContent = dist();
      }
    }
    function land() {
      const landVy = P.vy;
      P.y = hill(P.x); P.ground = true; P.vy = 0;
      const sa = Math.atan(slope(P.x));
      let diff = (P.a - sa) % (Math.PI * 2); if (diff > Math.PI) diff -= Math.PI * 2; if (diff < -Math.PI) diff += Math.PI * 2;
      const flips = Math.floor((P.spin + .6) / (Math.PI * 2));
      P.a = lean(P.x);
      fx.push(...Array.from({ length: 10 }, () => ({ k: 'puff', x: P.x + (Math.random() - .5) * 60, y: P.y - 4, vx: (Math.random() - .3) * 160, vy: -60 - Math.random() * 160, t: .6, r: 4 + Math.random() * 5 })));
      P.hang = 0;
      if (P.knock) { P.knock = false; P.a = lean(P.x); P.spin = 0; return; }   // 被撞飛的落地：不算摔第二次
      // 順著坡平穩落地、而且是從高處衝下來：速度帶進去（像 Ski Safari 落在下坡會加速）
      const fall = Math.max(0, landVy);
      if (Math.abs(diff) <= 1 && sa > .15 && fall > 500) { P.vx += Math.min(260, fall * sa * .35); S.deliver.push({ x: P.x, y: P.y - 90, n: 0, t: .8, text: '漂亮落地！' }); }
      if (Math.abs(diff) > 1) { if (P.mount && P.mount !== 'ball') P.mount = null; else tumble(); return; }
      if (flips > 0) {
        // 翻越多圈火越旺：1 圈橘火、2 圈藍火、3 圈以上彩虹火（火燒著撞得碎石頭）
        P.fire = Math.max(P.fire, Math.min(3, flips)); P.boost = 1.4 + flips * 1.4;
        S.deliver.push({ x: P.x, y: P.y - 110, n: 0, t: 1.1, text: ['', '後空翻！橘色火焰！', '2 圈！藍色火焰！', `${flips} 圈！彩虹火焰！`][Math.min(3, flips)] }); sfx('SE-20');
      }
    }
    function tumble() { if (P.stun > 0) return; P.stun = 1; P.boost = 0; P.fire = 0; S.shake = FX.shakeSec(.3); sfx('SE-02'); }
    // 撞到石頭：頓一下、畫面震、閃白、夥伴被撞飛翻一圈、速度掉一大截
    function knock(x, y) {
      if (P.stun > 0) return;
      if (P.mount && P.mount !== 'ball') P.mount = null;
      S.freeze = FX.stop(.12); S.shake = FX.shakeSec(.45); S.flash = FX.flash(.3) ? .15 : 0;
      P.stun = 1.1; P.boost = 0; P.fire = 0; P.vx *= .55;
      P.ground = false; P.knock = true; P.vy = -480; P.hang = 0; P.eagle = 0;
      S.deliver.push({ x, y: y - 70, n: 0, t: .9, text: '砰！', big: true });
      sfx('SE-02');
    }
    function shards(x, y, n) {
      n = FX.parts(n);
      for (let i = 0; i < n; i++) fx.push({ k: 'shard', x, y, vx: 60 + Math.random() * 380, vy: -200 - Math.random() * 320, t: .8 + Math.random() * .3, r: 5 + Math.random() * 8, rot: Math.random() * 6, vr: (Math.random() - .5) * 18 });
      for (let i = 0; i < 8; i++) fx.push({ k: 'puff', x: x + (Math.random() - .5) * 30, y, vx: (Math.random() - .3) * 260, vy: -100 - Math.random() * 200, t: .5, r: 5 + Math.random() * 6 });
    }
    const dist = () => Math.max(0, Math.round(P.x / 20));

    function draw(R, fdt) {
      const sp = Math.max(0, (P.vx - 420) / 700);       // 0～1：多快
      // 鏡頭：越快拉越遠、越往前看；跟得上但不會跟著每個小起伏上下抖
      // 飛很高的時候也拉遠，看得到底下的坡；鏡頭對準夥伴和地面中間
      const airH = Math.max(0, hill(R.x + 120) - R.y);
      C.z += ((1 - Math.min(.28, sp * .3) - Math.min(.4, airH / 1200)) * Math.min(1, W / 700 + .25) - C.z) * Math.min(1, fdt * 2);
      const VW = W / C.z, VH = H / C.z;
      C.x = R.x;
      // 夥伴（加上頭上的老鷹）要留在畫面中間偏上，地面在下面；往上衝時鏡頭先往前看一點，不會跟丟
      const ty = P.ground ? R.y - VH * .52 : R.y - VH * .46 + Math.min(airH * .3, VH * .1) + Math.min(0, P.vy) * .18;
      C.y += (ty - C.y) * Math.min(1, fdt * (Math.abs(ty - C.y) > VH * .3 ? 12 : 6));
      const camX = C.x - VW * (.3 - sp * .06), camY = C.y;
      camXNow = camX;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, T.sky[0]); g.addColorStop(1, T.sky[1]);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.save();
      if (S.shake > 0) { S.shake -= fdt; const m = Math.min(1, S.shake * 4) * 2 * FX.shake(6, W); ctx.translate((Math.random() - .5) * m, (Math.random() - .5) * m); }
      ctx.scale(C.z, C.z);
      const H0 = H; { const W = VW, H = VH; // 下面都用鏡頭看到的寬高
      if (T.sprites.bgFar && imgs.bgFar && imgs.bgMid) {
        // 過年版（2027-01-01 Chuck「山峰只有色塊」）：Gemini 畫的遠山、中景山丘，左右無縫一直接下去
        layer(imgs.bgFar, .12, H * .7, H * .52);
        layer(imgs.bgMid, .4, H * .9, H * .4);
        ctx.fillStyle = T.midFill; ctx.fillRect(0, H * .9 - 2, W, H * .1 + 4);
      } else {
        // 遠山（視差）
        ctx.fillStyle = T.far;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W + 20; x += 20) { const wx = x + camX * .2; ctx.lineTo(x, H * .55 + 60 * Math.sin(wx / 230) + 30 * Math.sin(wx / 97)); }
        ctx.lineTo(W + 20, H); ctx.fill();
        // 中景的雪丘和松樹影子（跑得比遠山快，速度感）
        ctx.fillStyle = T.mid;
        ctx.beginPath(); ctx.moveTo(0, H);
        for (let x = 0; x <= W + 20; x += 16) { const wx = x + camX * .5; ctx.lineTo(x, H * .7 + 40 * Math.sin(wx / 170) + 18 * Math.sin(wx / 61)); }
        ctx.lineTo(W + 20, H); ctx.fill();
        ctx.fillStyle = T.tree;
        for (let i = Math.floor(camX * .5 / 140) - 1; i * 140 < camX * .5 + W + 140; i++) {
          const x = i * 140 - camX * .5 + ((i * 53) % 60), b = H * .7 + 40 * Math.sin((x + camX * .5) / 170) + 18 * Math.sin((x + camX * .5) / 61) + 6, h = 50 + ((i * 37) % 40);
          ctx.beginPath(); ctx.moveTo(x, b - h); ctx.lineTo(x + h * .32, b); ctx.lineTo(x - h * .32, b); ctx.fill();
        }
      }
      // 背景小松樹與小屋
      // 小屋和松樹種在坡上：底部對齊左右兩邊比較低的那點，再往下埋一點，前面的雪坡會蓋住底部（不會飄在空中）
      for (const o of S.things) if (o.k === 'pine' || o.k === 'house') {
        const w = o.k === 'house' ? 120 : 80, base = Math.max(hill(o.x - w * .4), hill(o.x + w * .4));
        sprite(o.k, o.x - camX, base - camY + w * (o.k === 'house' ? .14 : .1), w, 0, 1);
      }
      // 雪坡
      // 取樣點對齊世界座標（不跟著鏡頭小數點移動），坡的邊線才不會閃
      ctx.beginPath(); ctx.moveTo(-10, H + 10);
      for (let wx = Math.floor(camX / 6) * 6 - 6; wx <= camX + W + 12; wx += 6) ctx.lineTo(wx - camX, hill(wx) - camY);
      ctx.lineTo(W + 12, H + 10); ctx.closePath();
      if (imgs.bgGround && imgs.bgGrass) {
        // 過年版：土層花紋跟著世界座標走（不會跟著鏡頭滑），坡邊鋪一條草皮
        if (!imgs.pat) imgs.pat = ctx.createPattern(imgs.bgGround, 'repeat');
        const ps = .5, pw = imgs.bgGround.width * ps;
        imgs.pat.setTransform?.(new DOMMatrix([ps, 0, 0, ps, -(((camX % pw) + pw) % pw), -(((camY % pw) + pw) % pw)]));
        ctx.fillStyle = imgs.pat; ctx.fill();
        ctx.fillStyle = 'rgba(120,52,24,.38)'; ctx.fill();   // 土層花紋壓淡一點，不要搶過夥伴
        const gh = 58, gw = imgs.bgGrass.width * gh / imgs.bgGrass.height, top = gh * .2, st = 6;
        for (let wx = Math.floor(camX / st) * st - st; wx <= camX + W + st; wx += st) {
          const k = Math.floor(wx / gw), u0 = wx - k * gw, u = k % 2 ? Math.max(0, gw - u0 - st) : u0;   // 單數段鏡像接
          const sx = u / gw * imgs.bgGrass.width, sw = Math.min(imgs.bgGrass.width - sx, st / gw * imgs.bgGrass.width + 1);
          ctx.drawImage(imgs.bgGrass, sx, 0, sw, imgs.bgGrass.height, wx - camX, hill(wx + st / 2) - camY - top, st + .8, gh);
        }
      } else {
        const sg = ctx.createLinearGradient(0, H * .3, 0, H); sg.addColorStop(0, T.slope[0]); sg.addColorStop(1, T.slope[1]);
        ctx.fillStyle = sg; ctx.fill();
        ctx.strokeStyle = T.edge; ctx.lineWidth = 3; ctx.stroke();
      }
      // 東西
      for (const o of S.things) {
        if (o.gone || o.bg || o.k === 'house') continue;
        const x = o.x - camX, y = hill(o.x) - (o.lift ?? 0) - camY;
        if (o.k === 'snow') { if (imgs.snow) ctx.drawImage(imgs.snow, x - 15, y - 34 + Math.sin(S.t * 5 + o.x) * 3, 30, 30); }
        else if (o.k === 'gift') sprite('gift', x, y, 44, 0, 1);
        else if (o.k === 'cracker') sprite('cracker', x, y + Math.sin(S.t * 6 + o.x) * 4, 50, Math.sin(S.t * 4 + o.x) * .15, 1);
        else if (o.k === 'rock') sprite('rock', x, y + 6, 64, Math.atan(slope(o.x)), 1);
        else if (o.k === 'eagle') eagle(x + Math.sin(S.t * 2 + o.x) * 20, y + 30 + Math.sin(S.t * 3 + o.x) * 12, theme === 'cny' ? 70 : 120);
        else sprite(o.k, x, y + 4, o.k === 'ball' ? 74 : 80, 0, 1);
      }
      // 自己
      // 雪花粒子
      for (const f of fx) { f.t -= fdt; f.x += f.vx * fdt; f.y += f.vy * fdt; f.vy += 400 * fdt; }
      for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t <= 0) fx.splice(i, 1);
      for (const f of fx) {
        if (f.k === 'fire') continue;
        if (f.k === 'shard') {
          f.rot += f.vr * fdt; ctx.save(); ctx.translate(f.x - camX, f.y - camY); ctx.rotate(f.rot); ctx.globalAlpha = Math.min(1, f.t * 2);
          ctx.fillStyle = '#7d8796'; ctx.beginPath(); ctx.moveTo(-f.r, -f.r * .6); ctx.lineTo(f.r * .8, -f.r); ctx.lineTo(f.r, f.r * .5); ctx.lineTo(-f.r * .4, f.r); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#eef4fb'; ctx.fillRect(-f.r * .6, -f.r * .8, f.r * .9, f.r * .35); ctx.restore(); continue;
        }
        ctx.fillStyle = f.c ?? (theme === 'cny' ? '#ffe7c2' : '#ffffff'); ctx.globalAlpha = Math.min(1, f.t * 2); ctx.beginPath(); ctx.arc(f.x - camX, f.y - camY, f.r, 0, 7); ctx.fill();
      }
      // 火焰：疊亮色，越新的越大越亮
      ctx.globalCompositeOperation = 'lighter';
      for (const f of fx) {
        if (f.k !== 'fire') continue;
        const k = f.t / f.t0, r = f.r * (.5 + k * .8), x = f.x - camX, y = f.y - camY;
        const [c1, c2] = f.lv === 1 ? ['255,236,140', '255,110,20'] : f.lv === 2 ? ['210,250,255', '40,130,255'] : [`255,255,255`, hsl(f.h + S.t * 400)];
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${c1},${k})`); gr.addColorStop(.45, `rgba(${c2},${k * .8})`); gr.addColorStop(1, `rgba(${c2},0)`);
        ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      const px = R.x - camX, py = R.y - camY;
      ctx.save(); ctx.translate(px, py); ctx.rotate(R.a);
      if (P.stun > 0 && Math.floor(S.t * 12) % 2) ctx.globalAlpha = .55;
      // 坐騎在地上會跑：一跳一跳（麋鹿步子大、北極熊短短快快），身體前後搖
      const run = P.ground && (P.mount === 'deer' || P.mount === 'bear');
      const gait = run ? S.t * (P.mount === 'deer' ? 11 : 15) : 0, bob = run ? -Math.abs(Math.sin(gait)) * (P.mount === 'deer' ? 14 : 8) : 0;
      if (run) { ctx.translate(0, bob); ctx.rotate(Math.cos(gait) * .08); }
      if (P.mount === 'ball') { ctx.save(); ctx.translate(0, -44); ctx.rotate(S.t * (6 + P.vx / 120)); sprite('ball', 0, 0, 92, 0, 1, true); ctx.restore(); }
      else if (P.mount) { sprite(P.mount, 0, 4, 96, 0, 1); if (run && Math.sin(gait) > .9) fx.push({ k: 'puff', x: R.x - 20, y: R.y - 2, vx: -120, vy: -90, t: .4, r: 5 }); }
      else if (!T.foot) sprite('sled', 0, 2, 96, 0, 1);
      // 過年版沒有雪橇：夥伴自己跑，兩張走路圖輪流（跑越快換越快），一步一步上下彈
      const onFoot = T.foot && !P.mount, step2 = onFoot && P.ground ? Math.floor(S.t * Math.max(8, P.vx / 45)) % 2 : 0;
      const pi = P.ground ? (onFoot && P.stun <= 0 ? imgs.walk[step2] : imgs.pet) : imgs.petJump;
      if (pi) { const h = onFoot ? 78 : 70, w = h * pi.width / pi.height, hop = onFoot && P.ground ? (step2 ? 5 : 0) : 0;
        ctx.drawImage(pi, -w / 2 - 4, -h - (P.mount ? (P.mount === 'ball' ? 86 : 52) : onFoot ? 2 : 14) - hop, w, h); }
      if (P.eagle > 0) eagle(0, -(P.mount ? 120 : 84) - (theme === 'cny' ? 30 : 0), theme === 'cny' ? 84 : 150);       // 抓著夥伴的大冠鷲（過年版：天燈）
      ctx.restore();

      // 雪崩（過年版：年獸在後面跑，後面揚起一片沙塵）
      const wx = S.ax - camX;
      if (theme === 'cny') {
        const k = S.scared > 0 ? 'scared' : 'wave', run = S.scared > 0 ? 0 : Math.abs(Math.sin(S.t * 9)) * 18;
        ctx.fillStyle = T.wall; ctx.globalAlpha = .85; ctx.fillRect(wx - 2000, -10, 2000 - 170, H + 20); ctx.globalAlpha = 1;
        sprite(k, wx - 40, hill(S.ax - 40) - camY + 14 - run, 230, Math.atan(slope(S.ax - 40)) * .6 + (S.scared > 0 ? -.2 : Math.sin(S.t * 9) * .05), 1);
      } else {
        ctx.fillStyle = '#ffffff'; ctx.fillRect(wx - 2000, -10, 2000 - 60, H + 20);
        sprite('wave', wx + 30, hill(S.ax) - camY + 40 + Math.sin(S.t * 3) * 6, 320, 0, 1);
      }
      // 飄字
      ctx.font = '900 20px "Noto Sans TC", sans-serif'; ctx.textAlign = 'center';
      for (const d of S.deliver) {
        ctx.globalAlpha = Math.min(1, d.t); ctx.fillStyle = '#fff'; ctx.strokeStyle = T.ink; ctx.lineWidth = 5;
        const t = d.text ?? T.delivered(d.n);
        ctx.font = d.big ? `900 ${Math.round(34 + (1 - Math.min(1, d.t)) * 10)}px "Noto Sans TC", sans-serif` : '900 20px "Noto Sans TC", sans-serif';
        ctx.strokeText(t, d.x - camX, d.y - camY); ctx.fillText(t, d.x - camX, d.y - camY);
      }
      ctx.globalAlpha = 1;
      } ctx.restore();
      const W0 = W; { const H = H0, W = W0;
      if (S.flash > 0) { S.flash -= fdt; ctx.fillStyle = `rgba(255,255,255,${Math.min(FX.LIMIT.flash, S.flash * 2)})`; ctx.fillRect(0, 0, W, H); }
      // 速度線：快的時候畫面上飛過的白線
      if (sp > .08) {
        ctx.strokeStyle = '#ffffff'; ctx.lineCap = 'round';
        for (let i = 0; i < 14; i++) {
          const seed = i * 977, y = (seed % 1000) / 1000 * H, len = 60 + sp * 160 + (seed % 70);
          const x = W - ((S.t * (900 + sp * 1400) + seed * 3) % (W + len * 2));
          ctx.globalAlpha = Math.min(.55, sp * .7) * (.5 + (i % 3) * .25); ctx.lineWidth = 2 + (i % 3);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y - len * .12); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // 雪崩靠近時畫面左邊變白提醒
      const gap = P.x - S.ax;
      if (gap < 360 && !S.over) { const a = (360 - gap) / 360 * .45; const c0 = theme === 'cny' ? '255,90,60' : '255,255,255'; const lg = ctx.createLinearGradient(0, 0, W * .4, 0); lg.addColorStop(0, `rgba(${c0},${a})`); lg.addColorStop(1, `rgba(${c0},0)`); ctx.fillStyle = lg; ctx.fillRect(0, 0, W * .4, H); }
      }
    }
    // 大冠鷲：翅膀上下拍（垂直壓扁一點點）
    function eagle(x, y, w) {
      const im = imgs.eagle; if (!im) return;
      const h = w * im.height / im.width, f = theme === 'cny' ? 1 : 1 + Math.sin(S.t * 14) * .12;
      ctx.save(); ctx.translate(x, y); ctx.scale(1, f); ctx.drawImage(im, -w / 2, -h * .75, w, h); ctx.restore();
    }
    // 背景一層：照視差左右接著畫，底邊放在 bottom、高度 h（鏡頭看到的座標）
    function layer(im, par, bottom, h) {
      // 單數張左右翻過來畫（鏡像接），接縫不會有鬼影
      const w = h * im.width / im.height, p = camXNow * par, k0 = Math.floor(p / w);
      for (let k = k0, x = k0 * w - p; x < W / C.z + 1; k++, x += w) {
        if (k % 2) { ctx.save(); ctx.translate(x + w, 0); ctx.scale(-1, 1); ctx.drawImage(im, -.5, bottom - h, w + 1, h); ctx.restore(); }
        else ctx.drawImage(im, x - .5, bottom - h, w + 1, h);
      }
    }
    let camXNow = 0;
    const hsl = (h) => { const c = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (.5 - .5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return `${c(0)},${c(8)},${c(4)}`; };
    function sprite(k, x, y, w, rot, alpha, center = false) {
      const im = imgs[k]; if (!im) return;
      const h = w * im.height / im.width;
      ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(x, y); if (rot) ctx.rotate(rot);
      ctx.drawImage(im, -w / 2, center ? -h / 2 : -h, w, h); ctx.restore();
    }
    async function end() {
      if (S.over) return;
      S.over = true;
      unbind?.();
      const d = dist();
      let r = null, err = null;
      try { r = await T.done(S.snow, d); ST.set(r); } catch (e) { err = e.message; }
      boards.forget(BOARD);   // 名次可能變了
      cancelAnimationFrame(raf);
      dropCanvas();
      const s = ST.state();
      const dbl = theme === 'cny' && s?.cny?.double_on;
      intro(`<div class="ski-result"><p class="big">${theme === 'cny' ? '跑' : '滑'}了 <b>${d}</b> 公尺${r && d >= (r.best ?? 0) && d > 0 ? '・新紀錄！' : ''}</p>
        <p>撿到${T.cur} ${S.snow} ${T.unit}${r ? `，拿到 <b>${r.got}</b> ${T.unit}${dbl ? '（大年初一加倍）' : ''}${r.got < S.snow * (dbl ? 2 : 1) ? `（今天最多 ${T.cap(s)} ${T.unit}）` : ''}` : ''}</p>
        ${err ? `<p class="note bad">${esc(err)}</p>` : ''}</div>`);
      $('[data-go]', veil).textContent = theme === 'cny' ? '再跑一次' : '再滑一次';
    }
  }
}
export function close() { boards.closeModal(); leave?.(); leave = null; unbind?.(); cancelAnimationFrame(raf); dropCanvas(); veil?.remove(); veil = null; imgs = {}; document.body.classList.remove('ski-on'); }
