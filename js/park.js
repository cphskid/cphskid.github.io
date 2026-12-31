// 樂園大門：開場畫面 → 島嶼地圖 → 島的介紹卡 → 進入設施（遊戲）。
// 地圖上有哪些島、島上有哪些設施、能不能進，全部從 data/park.json 讀（之後改成資料庫）。
import { addUnits } from './units.js';
import * as account from './account.js';
import * as pet from './pet.js';
import * as traveller from './traveller.js';
import * as shop from './shop.js';
import * as starter from './starter.js';
import * as repair from './repair.js';
import * as news from './news.js';
import * as install from './install.js';
import * as parent from './parent.js';
import * as snow from './snow.js';
import * as cny from './cny.js';
import { facilityStatus, db, wish, quiz } from './auth.js';
import * as snd from './audio.js';
import * as playlog from './playlog.js';
import { settle, warm } from './warm.js';
import { mark } from './perf.js';
import * as FX from './fx.js';
import './sw-register.js';
import './fireworks.js';

mark('程式下載好');

// 測試站在 /dev/ 底下：顯示「測試站」標籤，設施連到各遊戲的測試站
const IS_DEV = /^\/dev(\/|$)/.test(location.pathname);

const STATUS = {
  open:         { label: '開放中', canEnter: true },
  trial:        { label: '試營運', canEnter: false, note: '只開放給試玩班，登入功能做好後才能進入。' },
  construction: { label: '施工中', canEnter: false, note: '還在施工，即將開幕！' },
  maintenance:  { label: '維修中', canEnter: false, note: '暫停營業，修好就會重新開放。' },
  hidden:       { label: '雲霧',   canEnter: false },
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;

// 先問「我是誰」，跟讀地圖資料同時進行
const meReady = account.init((w) => onAccountChange(w));
const park = await fetch('data/park.json', { cache: 'no-cache' }).then((r) => r.json());
const zones = new Map(park.zones.filter((z) => z.status !== 'hidden').map((z) => [z.code, z]));
const facilitiesOf = (code) => park.facilities.filter((f) => f.zone === code && f.status !== 'hidden');
const MAP_W = park.map.width;
const MAP_H = park.map.height ?? 900;

// 設施狀態以資料庫為準（管理員在老師後台切換，不用重新部署），連不上就照 park.json。
// 學生登入時還會帶回 mine：自己的班有沒有開放這個設施。
// 時光實驗室不在 park.json 的設施裡（地圖上自己一座島，lab_slot），狀態另外記，試營運掛旗子、只讓試玩班進去
let labFac = null;
function paintLabIsle() {
  const lift = document.querySelector('.lab-isle .lift');
  if (!lift) return;
  lift.querySelector('.flag')?.remove();
  const st = labFac?.status;
  if (st === 'trial') lift.insertAdjacentHTML('beforeend', '<span class="flag">試營運</span>');
  else if (st === 'maintenance') lift.insertAdjacentHTML('beforeend', '<span class="flag maint">維修中</span>');
}
function enterLab() {
  const f = labFac, w = account.current();
  if (f && w.kind !== 'staff') {
    if (f.status === 'trial' && f.mine !== true) return showToast('時光實驗室還在試營運，目前只開放給試玩班喔！');
    if (f.status === 'maintenance') return showToast('時光實驗室暫停營業，修好就會重新開放。');
    if (f.status === 'construction' || f.status === 'hidden') return showToast('時光實驗室還在施工，即將開幕！');
  }
  location.href = 'lab/';
}
// 時光博物館（museum/，2026-12-16）：跟實驗室一樣自己一座島（museum_slot），島嶼開拓者過章點亮展廳
let museumFac = null;
function paintMuseumIsle() {
  const lift = document.querySelector('.museum-isle .lift');
  if (!lift) return;
  lift.querySelector('.flag')?.remove();
  const st = museumFac?.status;
  if (st === 'trial') lift.insertAdjacentHTML('beforeend', '<span class="flag">試營運</span>');
  else if (st === 'maintenance') lift.insertAdjacentHTML('beforeend', '<span class="flag maint">維修中</span>');
  // 2026-12-27 Chuck：時光博物館上正式先標 Beta（還在收大家的回饋）
  else if (st === 'open' || !st) lift.insertAdjacentHTML('beforeend', '<span class="flag beta">Beta</span>');
}
function enterMuseum() {
  const f = museumFac, w = account.current();
  if (f && w.kind !== 'staff') {
    if (f.status === 'trial' && f.mine !== true) return showToast('時光博物館還在試營運，目前只開放給試玩班喔！');
    if (f.status === 'maintenance') return showToast('時光博物館暫停開放，整理好就會重新開門。');
    if (f.status === 'construction' || f.status === 'hidden') return showToast('時光博物館還在布展，即將開幕！');
  }
  location.href = 'museum/';
}
async function syncFacilities() {
  const live = await facilityStatus();
  if (!live) return;
  labFac = live.get('time_lab') ?? null;
  paintLabIsle();
  museumFac = live.get('time_museum') ?? null;
  paintMuseumIsle();
  for (const f of park.facilities) {
    const l = live.get(f.code);
    if (!l) { f.status = 'hidden'; continue; }
    Object.assign(f, { status: l.status, grade_min: l.grade_min, grade_max: l.grade_max,
                       url: l.url ?? f.url, url_dev: l.url_dev ?? f.url_dev, mine: l.mine });
  }
}

if (IS_DEV) $('#env-tag').hidden = false;

// ---------- 玩法、挑戰度、狀態、連結 ----------
// 小朋友看到的只有玩法類型和挑戰星等；科目、年級只放老師後台，免得一看就覺得是功課。
function starsHtml(n) {
  if (!n) return '';
  return `<span class="chip stars" title="挑戰度">${'★'.repeat(n)}${'☆'.repeat(3 - n)}</span>`;
}
function facilityUrl(f) {
  return (IS_DEV ? f.url_dev : f.url) || null;
}
// 搶先玩（Beta）：正式版還在施工，先放一個試玩版（park.json 的 beta，只寫在 park.json，不進資料庫）
function betaUrl(f) {
  return (IS_DEV ? f.beta?.url_dev : f.beta?.url) || null;
}
// 島的名牌下面那行：玩法類型，或島的狀態（施工中、維修中、試營運）
function zoneSub(z) {
  return z.status === 'open' ? z.subtitle : `${z.subtitle}・${STATUS[z.status]?.label ?? ''}`;
}

// ---------- 島 ----------
function buildIsle(btn, z) {
  // 網址要換成絕對路徑，不然 CSS 會從 css/ 資料夾去找圖
  btn.style.setProperty('--img', `url("${new URL(z.art, location.href).href}")`);
  btn.classList.add('st-' + z.status);
  btn.setAttribute('aria-label', `${z.name}（${zoneSub(z)}）`);
  btn.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><div class="shadow"></div><img class="art" crossorigin="anonymous" src="${esc(z.art)}" alt=""><div class="sink"></div><img class="spark" src="img/fx/sparkle.webp" alt=""></div></div>`;
  if (z.status === 'trial') btn.querySelector('.lift').insertAdjacentHTML('beforeend', '<span class="flag">試營運</span>');
  if (z.status === 'maintenance') btn.querySelector('.lift').insertAdjacentHTML('beforeend', '<span class="flag maint">維修中</span>');
  if (z.status !== 'open' && facilitiesOf(z.code).some(betaUrl)) btn.querySelector('.lift').insertAdjacentHTML('beforeend', '<span class="flag beta">搶先玩</span>');
  addUnits(btn.querySelector('.lift'), z.units);
  btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hoverSound(); });
  return btn;
}

function buildMist(btn) {
  btn.classList.add('mist');
  btn.setAttribute('aria-label', '尚未發現的島嶼');
  btn.innerHTML = `<div class="cloud"><i></i><i></i><i></i><i></i><span class="q">?</span></div><div class="plate"><b>尚未發現的島嶼</b></div>`;
  return btn;
}

// 開場：固定構圖，資料裡沒有（或被隱藏）的島就不畫
document.querySelectorAll('#title .isle').forEach((b) => {
  const z = zones.get(b.dataset.zone);
  if (!z) return b.remove();
  buildIsle(b, z);
  b.addEventListener('click', () => $('#start').click());
});

// 地圖：每個 slot 放一座島，沒有島的 slot 放雲霧
const islesLayer = $('#isles');
$('#map').style.width = MAP_W + 'px';
$('#map').style.height = MAP_H + 'px';
const bySlot = new Map([...zones.values()].map((z) => [z.slot, z]));
park.map.slots.forEach((s, i) => {
  const b = document.createElement('button');
  b.className = 'isle';
  b.style.cssText = `left:${s.left}px;top:${s.top}px;width:${s.width}px;--in:${(i * .05).toFixed(2)}s;--delay:${-i * 1.3}s`;
  const z = bySlot.get(s.slot);
  if (s.slot === park.map.repair_slot && !z) return; // 時光修理站自己畫（js/repair.js）
  if (s.slot === park.map.lab_slot && !z) {
    // 時光實驗室：書櫃裡的互動書＋時光祕境島過關點亮的工具（lab/，supabase/park_lab.sql）
    b.classList.add('pet-isle', 'lab-isle');
    b.setAttribute('aria-label', '時光實驗室');
    b.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><img class="art" src="img/l-09.webp" alt=""></div></div><div class="plate"><b>時光實驗室</b><span>互動書・實驗工具</span></div>`;
    b.addEventListener('click', () => { if (!dragged) enterLab(); });
    setTimeout(paintLabIsle, 0);
  } else if (s.slot === park.map.museum_slot && !z) {
    // 時光博物館：島嶼開拓者的圖鑑卡變展品、動手展台、考古等工坊（museum/，supabase/park_museum.sql）
    b.classList.add('pet-isle', 'museum-isle');
    b.setAttribute('aria-label', '時光博物館');
    b.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><img class="art" src="img/l-museum.webp" alt=""></div></div><div class="plate"><b>時光博物館</b><span>展品・考古・特展</span></div>`;
    b.addEventListener('click', () => { if (!dragged) enterMuseum(); });
    setTimeout(paintMuseumIsle, 0);
  } else if (s.slot === park.map.pet_slot && !z) {
    b.classList.add('pet-isle');
    b.setAttribute('aria-label', '寵物島');
    b.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><img class="art" src="img/l-07.webp" alt=""></div></div><div class="plate"><b>寵物島</b><span>夥伴們住的地方</span></div>`;
    b.addEventListener('click', () => {
      if (dragged) return;
      if (account.current().kind !== 'student') return say('map', '這裡是寵物島！登入以後就能領養自己的夥伴喔。');
      pet.openIsland();
    });
  } else if (z) {
    b.dataset.zone = z.code;
    buildIsle(b, z);
    b.insertAdjacentHTML('beforeend', `<div class="plate"><b>${esc(z.name)}</b><span>${esc(zoneSub(z))}</span></div>`);
    b.addEventListener('click', () => !dragged && openCard(z));
  } else {
    buildMist(b);
    b.addEventListener('click', () => {
      if (dragged) return;
      puff(b);
      snd.sfx('SE-13');
      say('map', '雲霧後面還藏著新的島，探險隊正在開路，很快就會出現！');
    });
  }
  islesLayer.appendChild(b);
});

// ---------- 時光修理站：最近修好了什麼＋小幫手牆（js/repair.js） ----------
repair.init({ host: islesLayer, me: () => account.current(), dragged: () => dragged,
  slot: park.map.slots.find((s) => s.slot === park.map.repair_slot && !bySlot.has(s.slot)) });

// ---------- 樂園公告：村莊布告欄、島嶼布條、熱氣球、信鴿送信（js/news.js） ----------
news.init({
  me: () => account.current(),
  isle: (code) => islesLayer.querySelector(`.isle[data-zone="${code}"]`),
  mapLayer: () => islesLayer, mapWidth: MAP_W,
  scene: () => document.body.dataset.scene,
  go: (link) => {
    if (link === 'quiz') { location.href = 'quiz/'; return; }
    if (link === 'lab') return enterLab();
    if (link === 'museum') return enterMuseum();
    if (link === 'repair') return repair.open();
    if (link === 'wear') return traveller.open();
    if (link === 'pet') return pet.open();
    if (link === 'xtree') { lookTree(); return snow.openTree({ onLook: lookTree }); }
    if (link === 'lamp') { lookLamp(); return cny.openLamp({ onLook: lookLamp }); }
    if (link === 'poke') return cny.openPoke({ onGift: (g) => pet.snowGift(g) });
    if (link === 'shop-month') return shop.openShop(null, 'month');
    if (link === 'shop-event') return shop.openShop(null, 'event');
    const z = zones.get(String(link).replace(/^zone:/, ''));
    if (!z) return;
    const s = park.map.slots.find((x) => x.slot === z.slot);
    focusSlot(s);
    openCard(z);
  },
});

// ---------- 主島桌寵：住在寵物島（js/pet.js） ----------
pet.init({ me: () => account.current(), host: () => islesLayer, dragged: () => dragged,
  island: () => park.map.slots.find((s) => s.slot === park.map.pet_slot && !bySlot.has(s.slot)) });

// ---------- 時空旅人換裝（js/traveller.js） ----------
// 第一次進地圖還沒有旅人：請他建一個（頭像就是旅人的大頭）。一頁只問一次，按叉叉之後下次再問。
traveller.init({ me: () => account.current(), changed: () => dispatchEvent(new Event('park:traveller')) });
// 每日任務「今天的指定島」、新手手冊按「去」：打開那座島的卡片（再按開始冒險）
function goTo(code) {
  if (code === 'pet') return pet.open();
  if (code === 'wear') return traveller.open();
  if (code === 'shop') return shop.openShop(null, 'pet');
  if (code === 'passport') return account.openPassport();
  const z = zones.get(park.facilities.find((f) => f.code === code)?.zone);
  if (!z) return;
  const s = park.map.slots.find((x) => x.slot === z.slot);
  focusSlot(s);
  openCard(z);
}
shop.init({ me: () => account.current(), toast: (t) => showToast(t, 4200), go: goTo });
// ---------- 新手冒險手冊（js/starter.js）：新手期取代每日任務 ----------
starter.init({
  focus: focusIsle,
  me: () => account.current(), toast: (t) => showToast(t, 4200), go: goTo,
  isle: (code) => islesLayer.querySelector(`.isle[data-zone="${park.facilities.find((f) => f.code === code)?.zone}"]`),
});
// ---------- 加到桌面（js/install.js）：齒輪選單＋第二天起在地圖上提醒一次 ----------
install.init({
  me: () => account.current(), toast: (t) => showToast(t, 4200), coins: () => shop.load(account.current()),
  free: () => !select.hidden && veil.hidden && ['#pass', '#acct', '#petroom', '#shop', '#wardrobe'].every((s) => $(s).hidden),
});
// ---------- 爸媽任務（js/parent.js）：功能列的信封 ----------
parent.init({
  me: () => account.current(), toast: (t) => showToast(t, 4200), coins: () => shop.load(account.current()),
  pets: () => pet.load(),
});
let travReady = Promise.resolve();
let travAsked = false;
function askTraveller() {
  travReady.then(() => {
    const w = account.current();
    if (travAsked || select.hidden || !traveller.needsCreate() || w.kind !== 'student') return;
    if (!$('#pass').hidden || !$('#acct').hidden || !veil.hidden || !$('#petroom').hidden) return;
    travAsked = true;
    traveller.openCreator();
  });
}

// ---------- 海上的小裝飾（燈塔、礁石、海豚…），位置寫在 data/park.json ----------
const decorLayer = $('#decor');
(park.decor ?? []).forEach((d, i) => {
  const el = document.createElement('div');
  el.className = 'decor ' + (d.anim ?? '');
  el.style.cssText = `left:${d.left}px;top:${d.top}px;width:${d.width}px;--delay:${-i * 1.7}s`;
  el.innerHTML = `<img src="${esc(d.img)}" alt="">`;
  decorLayer.appendChild(el);
});

// ---------- 特效 ----------
function fxAt(host, src, cls, x, y, w) {
  const img = document.createElement('img');
  img.src = src; img.alt = ''; img.className = 'fx ' + cls;
  img.style.cssText = `left:${x}px;top:${y}px;width:${w}px`;
  host.appendChild(img);
  img.addEventListener('animationend', () => img.remove());
}
function puff(btn) {
  fxAt(btn.parentElement, 'img/fx/smoke.webp', 'puff', btn.offsetLeft + btn.offsetWidth / 2, btn.offsetTop + btn.offsetWidth * .3, btn.offsetWidth * 1.1);
}

// ---------- 導覽員滴答 ----------
// 右下角的小幫手：進地圖打招呼、點雲霧會解釋、點他會輪流講提示
const TICK_TIPS = [
  ['point', '點一座島，看看島上有什麼好玩的！'],
  ['map', '守護異世界的怪物最怕單字咒語，會的咒語越多越厲害！'],
  ['fly-happy', '地圖可以往右拖，那邊還有雲霧裡的島。'],
  ['jump', '還在施工的島，蓋好就會開放，敬請期待！'],
  ['cheer', '在遊戲裡完成任務會蓋護照章，左下角的護照可以看你蓋了哪些！'],
  ['happy', '樂園村莊住著你的桌寵，記得回來餵牠！各島蓋到章還會拿到點心喔。'],
];
let tipIndex = 0, sayTimer;
function say(pose, text) {
  $('#tick-img').src = `img/tick/${pose}.webp`;
  const bubble = $('#tick-say');
  bubble.hidden = false;
  bubble.textContent = text;
  bubble.style.animation = 'none'; void bubble.offsetWidth; bubble.style.animation = '';
  const btn = $('#tick-btn');
  btn.classList.remove('boing'); void btn.offsetWidth; btn.classList.add('boing');
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => { bubble.hidden = true; $('#tick-img').src = 'img/tick/fly.webp'; }, 7000);
}
$('#tick-btn').addEventListener('click', () => {
  snd.sfx('SE-14');
  const [pose, text] = TICK_TIPS[tipIndex++ % TICK_TIPS.length];
  say(pose, text);
});

// ---------- 船 ----------
const BOATS = [
  { img: 'img/boat1.webp', y: 690, speed: 38, w: 92, x: 300 },
  { img: 'img/boat2.webp', y: 560, speed: 22, w: 78, x: 1100 },
  { img: 'img/boat3.webp', y: 290, speed: 30, w: 84, x: 900, dir: 1 },
  { img: 'img/boat3.webp', y: 830, speed: 26, w: 96, x: 1400 },
];
const fleets = [...document.querySelectorAll('.boats')].map((layer) => {
  const span = layer.closest('#map') ? MAP_W : 1600;
  const boats = layer.closest('#map') && MAP_W > 1600
    ? [...BOATS, { img: 'img/boat2.webp', y: 470, speed: 28, w: 84, x: 1900, dir: 1 }]
    : BOATS;
  const yk = layer.closest('#map') ? MAP_H / 900 : 1;   // 地圖比舞台高：船的航線照比例往下分散
  return boats.map((b) => {
    b = { ...b, y: b.y * yk };
    const el = document.createElement('div');
    el.className = 'boat';
    el.style.width = b.w + 'px';
    el.innerHTML = `<div class="wake"></div><img src="${b.img}" alt="">`;
    layer.appendChild(el);
    return { ...b, el, span, dir: b.dir || -1 };
  });
});
let last = performance.now();
function tick(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  for (const fl of fleets) for (const b of fl) {
    if (!reduceMotion) b.x += b.dir * b.speed * dt;
    if (b.x < -140) b.x = b.span + 140;
    if (b.x > b.span + 140) b.x = -140;
    b.el.style.transform = `translate(${b.x}px,${b.y}px) scaleX(${b.dir > 0 ? -1 : 1})`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- 舞台縮放、視差、地圖鏡頭（放大縮小＋上下左右拖） ----------
// 2026-11-27 Chuck：大地圖改成一大塊（data/park.json map.width × map.height），島之間拉開；
// 不放大也能上下左右拖，縮到最小看得到整張（手機直拿最小停在「整張寬約兩個畫面」，再小島會點不到）。
// 鏡頭只動 #map 一層的 transform（tx,ty 是舞台單位，z 是相對舞台縮放的倍數，可以小於 1），
// 地圖裡的大圖層不要掛 filter/mask，不然 iPhone 會照放大後的尺寸整張重畫、分頁被砍（寵物島縮放閃退的教訓）。
// 天空跟著地圖上下走：地平線黏在地圖最上面，往下拖天空就往上退，島不會跑進天空。
const world = $('#world'), stage = $('#stage'), mapEl = $('#map'), title = $('#title'), sea = $('#sea');
let scale = 1;
const cam = { tx: 0, ty: 0, z: 1 };
let camReady = false;
const appH = () => world.clientHeight || innerHeight;
const portraitNow = () => innerHeight > innerWidth;
// 舞台左上角在螢幕上的位置
const stageOrigin = () => [innerWidth / 2 - 800 * scale, appH() / 2 - 450 * scale];
// 上面讓開木牌、下面讓開功能列（島才不會卡在功能列後面點不到）
function edgePad() {
  const dock = $('#dock');
  const dockH = dock && dock.offsetParent ? appH() - dock.getBoundingClientRect().top + 8 : 24;
  return [portraitNow() ? 64 : 56, Math.max(24, dockH)];
}
// 一進來的大小：電腦/平板橫的約原本的 7 成，手機直拿約 6 成（2026-11-27 示意圖）
// 手機橫拿畫面很矮，島本來就小，一進來不再縮那麼多
const entryZ = () => (portraitNow() ? .6 : innerHeight < 560 ? .9 : .7);
// 最小：整張地圖塞進畫面；但不要小於一進來的 6 成（手機直拿縮到整張，島只剩指甲大）
function zMin() {
  const [padT, padB] = edgePad();
  const whole = Math.min(innerWidth / MAP_W, (appH() - padT - padB) / MAP_H) / scale;
  return Math.min(entryZ(), Math.max(whole, entryZ() * .6));
}
// 放大上限：島圖本身大約是兩倍解析度；手機照螢幕密度再壓一點，免得要畫的像素太多
function zMax() {
  return Math.max(1.4, Math.min(2.2, 3.6 / (scale * (devicePixelRatio || 1))));
}
// 地圖上緣最多能停在哪（拖到最上面時地圖在畫面上的位置；比畫面矮就置中在木牌和功能列中間）
function topLimits(z) {
  const H = appH(), [padT, padB] = edgePad(), mh = scale * z * MAP_H;
  if (mh <= H - padT - padB) { const c = padT + (H - padT - padB - mh) / 2; return [c, c]; }
  return [H - padB - mh, padT];
}
function clampCam(c) {
  const W = innerWidth, [X0, Y0] = stageOrigin();
  c.z = Math.max(zMin(), Math.min(zMax(), c.z));
  // 左右：地圖比畫面窄就置中，比畫面寬就不能拖出邊
  const mw = scale * c.z * MAP_W;
  let left = X0 + scale * c.tx;
  left = mw <= W ? (W - mw) / 2 : Math.max(W - mw, Math.min(0, left));
  const [lo, hi] = topLimits(c.z);
  const top = Math.max(lo, Math.min(hi, Y0 + scale * c.ty));
  c.tx = (left - X0) / scale;
  c.ty = (top - Y0) / scale;
  return c;
}
// 天空：海的圖（上面是天空和遠山）貼在地圖最上面跟著走，下面接一段只有海的圖一直鋪下去
const SEA_W = 1920, SEA_H = 1072;
function paintSea(top) {
  if (document.body.dataset.scene !== 'map') return;
  const W = innerWidth + 60, H = appH() + 60;
  const ih = Math.max(H, W * SEA_H / SEA_W), iw = ih * SEA_W / SEA_H;
  const drop = Math.max(0, topLimits(cam.z)[1] - top);   // 地圖從最上面往下拖了多少（天空往上退多少）
  sea.style.top = (-30 - drop) + 'px';
  sea.style.height = (H + drop) + 'px';
  sea.style.bottom = 'auto';
  sea.style.backgroundImage = 'url(img/sea.webp),url(img/sea-tile.webp)';
  sea.style.backgroundSize = `${iw}px ${ih}px,${iw}px auto`;
  sea.style.backgroundPosition = `center top,center ${ih}px`;
  sea.style.backgroundRepeat = 'no-repeat,repeat-y';
}
function resetSea() {
  ['top', 'height', 'bottom', 'backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat'].forEach((k) => { sea.style[k] = ''; });
}
function paintCam() {
  clampCam(cam);
  mapEl.style.setProperty('--tx', cam.tx.toFixed(2));
  mapEl.style.setProperty('--ty', cam.ty.toFixed(2));
  mapEl.style.setProperty('--z', cam.z.toFixed(4));
  // 島名牌字的大小在 CSS 照 --s、--z 算（螢幕上保底約 15px）；縮很小時收起副標
  mapEl.classList.toggle('far', scale * cam.z < .5);
  const W = innerWidth, [X0, Y0] = stageOrigin();
  const left = X0 + scale * cam.tx, right = left + scale * cam.z * MAP_W;
  $('#pan-l').hidden = left >= -1;
  $('#pan-r').hidden = right <= W + 1;
  $('#zoom-out').disabled = cam.z <= zMin() + .01;
  $('#zoom-in').disabled = cam.z >= zMax() - .01;
  $('#zoom-all').hidden = cam.z <= zMin() + .02;
  paintSea(Y0 + scale * cam.ty);
}
// 螢幕上 (px,py) 那一點不動，換成倍數 z
function zoomAt(z, px = innerWidth / 2, py = appH() / 2, from = cam) {
  const [X0, Y0] = stageOrigin();
  const mx = (px - X0 - scale * from.tx) / (scale * from.z);
  const my = (py - Y0 - scale * from.ty) / (scale * from.z);
  const nz = Math.max(zMin(), Math.min(zMax(), z));
  cam.tx = (px - X0) / scale - nz * mx;
  cam.ty = (py - Y0) / scale - nz * my;
  cam.z = nz;
  paintCam();
}
// 把地圖上 (mx,my) 移到畫面中間（倍數不變）：開島的介紹卡、新手箭頭指的島
function focusMap(mx, my) {
  const [X0, Y0] = stageOrigin();
  cam.tx = (innerWidth / 2 - X0) / scale - cam.z * mx;
  cam.ty = (appH() / 2 - Y0) / scale - cam.z * my;
  paintCam();
}
function focusSlot(s) {
  if (s) focusMap(s.left + s.width / 2, s.top + s.width * .4);
}
// 某座島整個都在畫面裡嗎（新手箭頭指到看不到的島才移鏡頭）
function isleOnScreen(el) {
  const r = el.getBoundingClientRect();
  return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= appH();
}
function focusIsle(el) {
  if (!el || $('#select').hidden || isleOnScreen(el)) return;
  focusMap(el.offsetLeft + el.offsetWidth / 2, el.offsetTop + el.offsetHeight / 2);
}
// 一進地圖的鏡頭：照 park.json map.start（預設看村莊附近）
function resetCam() {
  const st = park.map.start ?? { x: MAP_W / 2, y: MAP_H / 2 };
  cam.z = entryZ();
  focusMap(st.x, st.y);
}
// 「看全部」：縮到最小、置中
function viewAll() {
  cam.z = zMin();
  focusMap(MAP_W / 2, MAP_H / 2);
}
// 手機、平板跳出鍵盤時畫面高度會變矮，照算會把整個舞台縮到看不見。
// 正在打字而且寬度沒變（沒有轉向）就不重算，鍵盤收起來再算。
let fitW = 0;
const typing = () => document.activeElement?.matches?.('input:not([type=checkbox]),textarea,select');
// 舞台（開場 1600×900 的構圖）：橫的畫面整個塞進畫面；直拿的手機開場只取中間那段。
// 地圖的大小由鏡頭倍數決定（舞台縮放 × z）。
// 按鈕、對話框、護照不在舞台裡（#ui），不跟著縮，所以手機上字不會變小。
const ui = $('#ui');
function fit() {
  if (typing() && innerWidth === fitW) return;
  fitW = innerWidth;
  // 換縮放前記住畫面中間是地圖的哪一點、地圖在螢幕上多大，換完放回去
  const [X0, Y0] = stageOrigin();
  const mx = (innerWidth / 2 - X0 - scale * cam.tx) / (scale * cam.z);
  const my = (appH() / 2 - Y0 - scale * cam.ty) / (scale * cam.z);
  const eff = scale * cam.z;
  const portrait = portraitNow();
  if (!portrait) scale = Math.min(innerWidth / 1600, innerHeight / 900);
  else if (!title.hidden) scale = Math.min(innerWidth / 760, innerHeight / 900);
  else scale = Math.min(innerWidth / 520, (innerHeight - 150) / 900);
  stage.style.setProperty('--s', scale);
  ui.style.setProperty('--vw', innerWidth);
  ui.style.setProperty('--vh', innerHeight);
  if (document.body.dataset.scene !== 'map') return;
  if (!camReady) { camReady = true; return resetCam(); }
  cam.z = eff / scale;
  focusMap(mx, my);
}
addEventListener('resize', fit);
addEventListener('focusout', () => setTimeout(() => { if (!typing()) fit(); }, 300));
fit();
world.addEventListener('pointermove', (e) => {
  world.style.setProperty('--px', ((e.clientX / innerWidth - .5) * 2).toFixed(3));
  world.style.setProperty('--py', ((e.clientY / innerHeight - .5) * 2).toFixed(3));
});

// 拖曳地圖（滑鼠或一根手指）、兩根手指捏合放大縮小；移動超過一點點就不算點擊
const pts = new Map();
let drag = null, pinch = null, dragged = false;
const select = $('#select');
const holding = (on) => { mapEl.classList.toggle('dragging', on); world.classList.toggle('cam-hold', on); };
function startDrag(p) { drag = { x: p.x, y: p.y, tx: cam.tx, ty: cam.ty }; }
function startPinch() {
  const [a, b] = [...pts.values()];
  pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, from: { ...cam } };
  drag = null; dragged = true; holding(true);
}
select.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.topbar,.pan')) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) { dragged = false; startDrag(pts.get(e.pointerId)); }
  else if (pts.size === 2) startPinch();
});
addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (pinch && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    // 捏合的中心點跟著手指走：先照起點的倍數縮放，再加上手指移動的距離
    zoomAt(pinch.from.z * d / pinch.d, pinch.x, pinch.y, pinch.from);
    cam.tx += (mx - pinch.x) / scale; cam.ty += (my - pinch.y) / scale;
    paintCam();
    return;
  }
  if (!drag) return;
  const dx = p.x - drag.x, dy = p.y - drag.y;
  if (!dragged && Math.hypot(dx, dy) > 8) { dragged = true; holding(true); }
  if (dragged) { cam.tx = drag.tx + dx / scale; cam.ty = drag.ty + dy / scale; paintCam(); }
});
function endPointer(e) {
  if (!pts.delete(e.pointerId)) return;
  if (pts.size === 1) { pinch = null; startDrag([...pts.values()][0]); return; }   // 放開一根手指：剩下那根接著拖
  if (pts.size) return;
  drag = null; pinch = null;
  holding(false);
  setTimeout(() => { dragged = false; }, 0);
}
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
// 滾輪＝放大縮小（以游標為中心）；觸控板兩指滑＝移動，觸控板捏合（瀏覽器會帶 ctrlKey）＝放大縮小
select.addEventListener('wheel', (e) => {
  e.preventDefault();
  holding(true);
  const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
  if (e.ctrlKey) zoomAt(cam.z * Math.exp(-e.deltaY * .01), e.clientX, e.clientY);
  else if (mouseWheel) zoomAt(cam.z * Math.exp(-Math.sign(e.deltaY) * .18), e.clientX, e.clientY);
  else { cam.tx -= e.deltaX / scale; cam.ty -= e.deltaY / scale; paintCam(); }
  clearTimeout(select._w);
  select._w = setTimeout(() => holding(false), 120);
}, { passive: false });
$('#pan-l').addEventListener('click', () => { cam.tx += 600 * cam.z; paintCam(); });
$('#pan-r').addEventListener('click', () => { cam.tx -= 600 * cam.z; paintCam(); });
$('#zoom-in').addEventListener('click', () => zoomAt(cam.z * 1.4));
$('#zoom-out').addEventListener('click', () => zoomAt(cam.z / 1.4));
$('#zoom-all').addEventListener('click', viewAll);
addEventListener('keydown', (e) => {
  if (select.hidden || typing() || !$('#veil').hidden) return;
  if (e.key === '+' || e.key === '=') zoomAt(cam.z * 1.4);
  else if (e.key === '-' || e.key === '_') zoomAt(cam.z / 1.4);
  else if (e.key === '0') viewAll();
});

// ---------- 聲音（js/audio.js） ----------
// 一般按鈕都「啵」一下；有自己聲音的（Start、島、關閉、滴答、進設施、喇叭）在各自的地方放
const OWN_SOUND = '#start,.isle,#close,.x,#tick-btn,a.btn.go,#snd-btn,[data-close],[data-save]';
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,a.btn');
  if (b && !b.disabled && !b.closest(OWN_SOUND)) snd.sfx('SE-01');
}, true);
let hoverAt = 0;
function hoverSound() {
  const now = performance.now();
  if (now - hoverAt > 350) { hoverAt = now; snd.sfx('SE-11'); }
}
// 左下角的喇叭：全開 → 只有音效 → 全關
const SND_LABEL = { all: '聲音全開', sfx: '只有音效', off: '聲音關' };
const sndBtn = $('#snd-btn');
function paintSnd() {
  const m = snd.getMode();
  sndBtn.dataset.mode = m;
  sndBtn.querySelector('b').textContent = SND_LABEL[m];
  sndBtn.setAttribute('aria-label', `${SND_LABEL[m]}，點一下切換`);
}
sndBtn.addEventListener('click', () => {
  const next = { all: 'sfx', sfx: 'off', off: 'all' }[snd.getMode()];
  snd.setMode(next);
  paintSnd();
  snd.sfx('SE-01');
});
paintSnd();
// 喇叭旁邊的「💬 問題回報」（js/feedback.js，各遊戲共用同一支；回報進老師後台的收件匣）
const fbBtn = $('#fb-btn');
window.ParkFeedback?.mount({
  game: 'park',
  fab: false,
  notify: 'courier',   // 「你回報的問題處理囉！」交給信鴿送到信箱（js/news.js）
  getToken: async () => (await db?.auth.getSession())?.data.session?.access_token,
  // 在哪一幕、開著哪個視窗
  context: () => ({ screen: [document.body.dataset.scene, ...['acct', 'pass', 'petroom', 'wardrobe', 'veil'].filter((id) => !$('#' + id).hidden)].join('/') }),
  onDot: (n) => { fbBtn.querySelector('.dot').hidden = n === 0; $('#gear-btn .dot').hidden = n === 0; },
});
fbBtn.addEventListener('click', () => window.ParkFeedback?.open());
if (!window.ParkFeedback) fbBtn.hidden = true;
snd.preload(['SE-01', 'SE-02', 'SE-03', 'SE-10', 'SE-11', 'SE-12', 'SE-14', 'SE-15']);

// ---------- 換場 ----------
const flash = $('#flash');
// 目前是哪一幕：介面層的按鈕（回到開場、護照、滴答）只在地圖出現；直拿時兩幕的縮放也不一樣
// 冒險地圖木牌：進地圖先大大的，2 秒後收成小牌（不擋島和公告布條）；同一次遊玩再回地圖就直接是小牌
const sign = $('#hud .sign');
let signTimer = 0;
function setScene(name) {
  document.body.dataset.scene = name;
  fit();
  if (name !== 'map') resetSea(); else paintCam();
  if (name !== 'map') return;
  clearTimeout(signTimer);
  let seen = false;
  try { seen = sessionStorage.getItem('park:sign-mini') === '1'; } catch {}
  if (seen) { sign.classList.add('mini'); return; }
  sign.classList.remove('mini');
  signTimer = setTimeout(() => {
    sign.classList.add('mini');
    try { sessionStorage.setItem('park:sign-mini', '1'); } catch {}
  }, 2000);
}
function showTitle() {
  closeCard();
  try { sessionStorage.removeItem('park:entered'); } catch {}
  snd.music('MU-01'); snd.ambience('SE-16');
  select.hidden = true;
  title.hidden = false;
  setScene('title');
  playlog.active(false);
}
function greeting() {
  const w = account.current();
  const fresh = w.profile?.unseen ?? [];
  if (w.kind === 'student' && fresh.length) {
    return `哇！${w.nickname}，你拿到新的護照章「${fresh[fresh.length - 1].name}」${fresh.length > 1 ? `等 ${fresh.length} 個` : ''}！點左下角的護照看看。`;
  }
  const petNews = w.kind === 'student' ? pet.notice() : null;
  if (petNews) return petNews;
  const name = w.kind === 'student' ? w.nickname : w.kind === 'staff' ? w.display_name : '';
  return name ? `嗨，${name}！歡迎來到時空冒險樂園，點一座島看看吧。` : '嗨，我是滴答！歡迎來到時空冒險樂園，點一座島看看吧。';
}
function showMap({ animate = true } = {}) {
  title.hidden = true;
  select.hidden = false;
  setScene('map');
  playlog.active(account.current().kind === 'student');
  paintPassBtn(); paintDock(); paintQuiz();
  snd.music('MU-01'); snd.ambience('SE-16');
  const stamped = account.current().profile?.unseen?.length;
  setTimeout(tryFwShow, 1500);
  snd.sfx('SE-15');
  if (stamped) setTimeout(() => snd.sfx('SE-19'), 700);
  say(stamped ? 'cheer' : 'wave', greeting());
  news.onMap();
  paintSnow();
  setTimeout(askTraveller, reduceMotion ? 300 : 1500);
  if (animate) {
    select.classList.add('entering');
    setTimeout(() => select.classList.remove('entering'), 1400);
  }
}
function go() {
  if (title.classList.contains('leaving')) return;
  title.classList.add('leaving');
  flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
  setTimeout(() => {
    title.classList.remove('leaving');
    history.replaceState(null, '', '#map');
    try { sessionStorage.setItem('park:entered', '1'); } catch {}
    showMap();
  }, reduceMotion ? 0 : 520);
}
// 進樂園要先登入（帳號功能載入失敗時照樣放行，地圖本身不需要資料庫）
$('#start').addEventListener('click', async () => {
  const b = $('#start');
  snd.sfx('SE-10');
  fxAt(title, 'img/fx/star-burst.webp', 'burst', b.offsetLeft, b.offsetTop + b.offsetHeight / 2, 420);
  const w = await account.requireLogin();
  if (w || !account.available) go();
});
$('#back').addEventListener('click', () => { closeGear(); history.replaceState(null, '', location.pathname); showTitle(); });

// ---------- 介紹卡 ----------
const veil = $('#veil'), toast = $('#toast');
function facilityHtml(f, z) {
  const st = STATUS[f.status] ?? STATUS.construction;
  const url = facilityUrl(f);
  const w = account.current();
  let can = st.canEnter, note = st.note;
  if (f.status === 'trial') {
    can = f.mine === true || (w.kind === 'staff' && w.is_admin);
    if (!can) note = '只開放給試玩班。';
  } else if (f.status === 'open' && f.mine === false) {
    can = false;
    note = '你的班還沒有開放這個遊戲，請問問老師。';
  }
  const beta = !(can && url) && betaUrl(f);
  const chips = [
    beta && '<span class="chip beta">Beta 搶先玩</span>',
    f.genre && `<span class="chip">${esc(f.genre)}</span>`,
    starsHtml(f.stars),
    `<span class="chip ${f.status}">${st.label}</span>`,
  ].filter(Boolean).join('');
  const action = can && url
    ? `<a class="btn go" href="${esc(url)}">開始冒險</a>`
    : beta
      ? `<a class="btn go" href="${esc(beta)}">搶先玩 Beta</a><span class="note">${esc(f.beta.note ?? '正式版還在施工，先玩搶先版！')}</span>`
      : `<span class="note"><img src="img/ui/lock.webp" alt="">${esc(note ?? '還不能進入。')}</span>`;
  const head = f.name === z.name ? '' : `<h3>${esc(f.name)}</h3>`;
  return `<div class="fac">${head}<div class="chips">${chips}</div><p>${esc(f.description)}</p><div class="row">${action}</div>${f.wish ? wishHtml(f) : ''}</div>`;
}
// ---------- 許願池：還沒開幕的設施，選「多想玩」（supabase/park_wish.sql） ----------
const WISHES = [['🙂', '想玩'], ['😆', '超想玩'], ['🤩', '迫不及待'], ['🚀', '太好玩了快出！']];
function wishHtml(f) {
  return `<div class="wishpool" data-wish="${esc(f.code)}"><b>🌠 許個願：你有多想玩？</b>
    <div class="opts">${WISHES.map(([e, t], i) => `<button type="button" data-lv="${i + 1}"><i class="bar"></i><span class="e">${e}</span><span class="t">${t}</span><em>…</em></button>`).join('')}</div>
    <small class="sum">許願越多，越快開幕！</small></div>`;
}
function paintWish(box, r) {
  const total = r.counts.reduce((a, b) => a + b, 0), max = Math.max(1, ...r.counts);
  box.querySelectorAll('button').forEach((b, i) => {
    b.classList.toggle('on', r.mine === i + 1);
    b.querySelector('em').textContent = r.counts[i];
    b.querySelector('.bar').style.height = `${(r.counts[i] / max) * 100}%`;
  });
  box.querySelector('.sum').textContent = total
    ? `已經有 ${total} 個人許願${r.mine ? '，你的願望也在裡面！' : '，你也來一個！'}`
    : '還沒有人許願，你來當第一個！';
}
async function initWish(box) {
  const code = box.dataset.wish;
  try { paintWish(box, await wish.counts(code)); } catch { box.querySelector('.sum').textContent = '許願池暫時連不上，等一下再試。'; }
  box.querySelectorAll('button').forEach((b) => b.addEventListener('click', async () => {
    if (account.current().kind === 'guest') { showToast('先登入才能許願喔！'); return; }
    const lv = +b.dataset.lv;
    snd.sfx('SE-13');
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    // 一顆星星從按鈕飛上去
    const star = document.createElement('span');
    star.className = 'wish-star'; star.textContent = '⭐';
    b.appendChild(star);
    setTimeout(() => star.remove(), 1000);
    try {
      paintWish(box, await wish.vote(code, lv));
      showToast(lv === 4 ? '收到你的超強願望！工人們要加班趕工了！' : lv === 3 ? '願望送出！工人們聽到了，正在加快腳步！' : '願望送出！謝謝你告訴我們！');
    } catch (e) { showToast(e.message); }
  }));
}
// 卡片底下滴答說的話：能玩就興奮，還不能玩就說明原因
function tickLine(facs) {
  const open = facs.some((f) => (f.status === 'open' ? f.mine !== false : f.status === 'trial' && f.mine === true) && facilityUrl(f));
  if (open) return ['excited', '準備好了嗎？按「開始冒險」出發！'];
  if (facs.some((f) => f.status === 'maintenance')) return ['worried', '這裡暫時在維修，修好就能玩了。'];
  if (facs.some((f) => betaUrl(f))) return ['excited', '可以搶先玩了！玩完記得許個願，告訴大家你有多想玩！'];
  if (facs.some((f) => f.status === 'open' && f.mine === false)) return ['thinking', '請老師在後台幫你的班打開這個遊戲喔！'];
  return ['thinking', '這裡還在施工，蓋好了我第一個通知你！'];
}
// 樂園村莊沒有遊戲，是放自己東西的地方：護照、頭像、我的資料
function villageHtml() {
  const w = account.current();
  if (w.kind !== 'student') {
    return `<div class="fac"><h3>樂園護照</h3><p>小朋友在各遊戲完成任務，就會在護照上蓋章；蓋越多章，可以選的頭像框越多。${w.kind === 'staff' ? '老師可以在後台的全班總覽看到每個學生蓋了幾個章。' : ''}</p></div>`;
  }
  const p = w.profile;
  const t = traveller.state();
  return `<div class="fac wear"><h3>我的時空旅人</h3>
    <div class="row">${t?.created ? traveller.dollHtml(t.look, 'mid') : '<img class="tick-mini" src="img/tick/thinking.webp" alt="">'}
    <p>${t?.created ? '這是你在樂園裡的樣子，頭像也是他。臉型、髮型隨時可以換；更多衣服等樂園商店開張，用時光幣買。' : '你還沒有時空旅人！挑臉型、髮型，再選一套起始套裝，整套送你。他也會是你的頭像。'}</p></div>
    <div class="row"><button type="button" class="btn go" data-open-wear>${t?.created ? '去換裝間' : '建立時空旅人'}</button>${t?.created ? '<button type="button" class="ghost" data-open-av>頭像框</button>' : ''}</div></div>
    <div class="fac"><h3>我的護照</h3>
    <p>${p ? `你已經蓋了 <b>${p.stamps}</b> 個章。` : ''}在遊戲裡完成任務就會蓋章，蓋越多章，可以選的頭像框越多。</p>
    <div class="row"><button type="button" class="btn go" data-open-pass>打開護照</button></div></div>
    <div class="fac"><h3>我的桌寵</h3><p>你的桌寵住在村莊旁邊的寵物島。照顧中的那隻會肚子餓，記得常回來餵牠、陪牠玩；在各島完成任務還會拿到牠最愛的點心。</p>
    <div class="row"><button type="button" class="btn go" data-open-pet>去看桌寵</button></div></div>`;
}
// 聖誕卡（js/xcard.js）：學生才能寄；暱稱預設不寫在卡上（孩子自己勾）
snow.setCardCtx(() => {
  const w = account.current();
  if (w.kind !== 'student') return null;
  const t = traveller.state();
  return { nick: w.nickname, dollHtml: t?.created ? traveller.dollHtml(t.look) : '' };
});
// 聖誕活動：村莊島上的全站大聖誕樹（js/snow.js）；學生才讀，讀不到（活動沒開、資料庫沒裝）就什麼都不畫
let snowShown = '';
// 雪山島：活動期間（park_snow_cfg 的 starts～ends，snow.on()）才出現在大地圖，點了直接開滑雪橇；活動結束自動收起
const SNOW_NAME = '雪橇峰';   // 暫定名，Chuck 選定再換
let snowIsle = null;
function lookTree() { const el = $('.xtree-isle'); focusIsle(el); el?.classList.remove('ping'); void el?.offsetWidth; el?.classList.add('ping'); }
function paintSnowIsle() {
  // 2027 過年：同一格換成年獸峰（js/cny.js；年獸峰也是 js/ski.js，theme 'cny'）
  const kind = snow.on() ? 'snow' : cny.on() ? 'cny' : null;
  const want = kind && account.current().kind === 'student' && park.map.snow_isle;
  if (!want) { snowIsle?.remove(); snowIsle = null; return; }
  if (snowIsle?.dataset.kind === kind) return;
  snowIsle?.remove();
  const s = park.map.snow_isle;
  if (kind === 'cny') {
    const b = document.createElement('button');
    b.className = 'isle snow-isle nian-isle';
    b.dataset.kind = 'cny';
    b.style.cssText = `left:${s.left}px;top:${s.top}px;width:${s.width}px;--delay:-2.5s`;
    b.setAttribute('aria-label', `${cny.NAME}：逃離年獸`);
    b.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><img class="art" src="img/l-nian.webp" alt=""><span class="snow-isle-tag">過年限定</span></div></div>`
      + `<div class="plate"><b>${cny.NAME}</b><span>逃離年獸、收紅包</span></div>`;
    b.addEventListener('click', async () => {
      if (dragged) return;
      snd.sfx('SE-03');
      const { openSki } = await import('./ski.js');
      openSki({ pet: pet.skiPet(), theme: 'cny', onClose: () => cny.set() });
    });
    islesLayer.appendChild(b);
    snowIsle = b;
    return;
  }
  const b = document.createElement('button');
  b.className = 'isle snow-isle';
  b.dataset.kind = 'snow';
  b.style.cssText = `left:${s.left}px;top:${s.top}px;width:${s.width}px;--delay:-2.5s`;
  b.setAttribute('aria-label', `${SNOW_NAME}：雪山滑雪橇`);
  b.innerHTML = `<div class="bob"><div class="lift"><div class="foam"></div><img class="art" src="img/l-snow.webp" alt=""><span class="snow-isle-tag">聖誕限定</span></div></div>`
    + `<div class="plate"><b>${SNOW_NAME}</b><span>雪山滑雪橇</span></div>`;
  b.addEventListener('click', async () => {
    if (dragged) return;
    snd.sfx('SE-03');
    const { openSki } = await import('./ski.js');
    openSki({ pet: pet.skiPet(), onClose: () => snow.set() });
  });
  islesLayer.appendChild(b);
  snowIsle = b;
}
// 活動期間其他島也換成雪景聖誕版（Gemini 產的 img/l-XX-xmas.webp；村莊在 js/snow.js 跟大樹一起換）
const XMAS_ART = new Set(['02', '03', '04', '07', '08', '09']);
// 2027 過年：同樣這幾座（含村莊）換成過年版 img/l-XX-cny.webp
const artSuffix = () => (snow.on() ? '-xmas' : cny.on() ? '-cny' : '');
function snowArt() {
  const suf = artSuffix();
  islesLayer.querySelectorAll(`.isle${suf === '-cny' ? '' : ':not([data-zone="village"])'} img.art`).forEach((im) => {
    const src = im.getAttribute('src') ?? '';
    const m = src.match(/img\/l-(\d\d)(-xmas|-cny)?\.webp$/);
    if (!m || !(XMAS_ART.has(m[1]) || (m[1] === '01' && suf === '-cny'))) return;
    const want = `img/l-${m[1]}${suf}.webp`;
    if (src !== want) {
      im.setAttribute('src', want);
      // 島底下泡在海裡的那層（.sink）用島的形狀當遮罩：換成雪景圖時遮罩也要跟著換，不然形狀對不上（2026-12-12 問題回報 #142）
      im.closest('.isle')?.style.setProperty('--img', `url("${new URL(want, location.href).href}")`);
    }
  });
}
// 只在有新的島加進來時檢查（城堡島的箭每 1.2 秒加一支，不用每次都重跑）
new MutationObserver((ms) => {
  if (artSuffix() && ms.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches('.isle, img.art') || n.querySelector?.('img.art'))))) snowArt();
}).observe(islesLayer, { childList: true, subtree: true });
function paintSnow() {
  paintSnowIsle();
  snowArt();
  snow.paintMapTree(islesLayer.querySelector('.isle[data-zone="village"] .lift'), !!park.map.xtree_isle);
  if (cny.on()) snowArt();   // 村莊：大樹那邊活動外會換回原圖，過年再換一次
  // 大樹小島（位置在 data/park.json map.xtree_isle）＋木牌下的點燈進度條；「去看大樹」把鏡頭移過去
  snow.paintTreeIsle(islesLayer, park.map.xtree_isle, { canClick: () => !dragged });
  snow.paintTreeBar($('#hud .sign'), { onLook: lookTree });
  paintAdventBtn();
  // 過年：全站大花燈（大樹小島那格）、木牌下的點燈進度條、功能列的戳戳樂
  cny.paintLampIsle(islesLayer, park.map.xtree_isle, { canClick: () => !dragged });
  cny.paintLampBar($('#hud .sign'), { onLook: lookLamp });
  paintPokeBtn();
  const cmsg = cny.freshText();
  if (cmsg && cmsg !== snowShown && !select.hidden) { snowShown = cmsg; say('cheer', cmsg); snd.sfx('SE-222'); }
  const msg = snow.freshText();
  if (msg && msg !== snowShown && !select.hidden) { snowShown = msg; say('cheer', msg); snd.sfx('SE-19'); }
}
// 降臨月曆：原本只在寵物島右邊，2026-12-04 Chuck 要大地圖也看得到 → 功能列加一顆（學生、活動期間才有；今天那格還沒開就亮紅點）
const adventBtn = $('#advent-btn');
function paintAdventBtn() {
  const want = snow.on() && account.current().kind === 'student' && !!snow.state()?.advent;
  adventBtn.hidden = !want;
  adventBtn.querySelector('.dot').hidden = !(want && snow.canOpenToday());
}
const pokeBtn = $('#poke-btn');
function lookLamp() { const el = $('.lamp-isle'); focusIsle(el); el?.classList.remove('ping'); void el?.offsetWidth; el?.classList.add('ping'); }
function paintPokeBtn() {
  const want = cny.on() && account.current().kind === 'student';
  pokeBtn.hidden = !want;
  pokeBtn.querySelector('.dot').hidden = !(want && cny.canPokeToday());
}
pokeBtn.addEventListener('click', () => {
  snd.sfx('SE-03');
  cny.openPoke({ onGift: (g) => pet.snowGift(g) });
});
adventBtn.addEventListener('click', () => {
  snd.sfx('SE-03');
  snow.openAdvent({ onGift: (g) => pet.snowGift(g) });
});
// ---------- 全站聖誕煙火（js/fireworks.js；12/24～1/6，日期在 park_snow_cfg）----------
// 每天第一次進大地圖放開場秀、天空隨機放（17:00～24:00 變密）、點空白的天空或海面自己放一發；有視窗開著就不放
const FW = window.ParkFireworks;
const mapFree = () => document.body.dataset.scene === 'map' && !select.hidden && veil.hidden
  && ['#pass', '#acct', '#petroom', '#shop', '#wardrobe'].every((s) => !$(s) || $(s).hidden) && !document.querySelector('.park-fw-show');
if (FW) {
  FW.setSound((code, gain) => snd.sfx(code, gain));
  FW.mount(world);
  // 畫布放在 #world（地圖）最上面；按鈕和視窗在後面的 #ui，會蓋過煙火
  const fwCv = world.querySelector('canvas.park-fw');
  fwCv.style.zIndex = 'auto';
  FW.ambient(true, { paused: () => !mapFree(), first: 6000 });
  // 夜間大秀（17:00～24:00）：海面暗一點，煙火才看得清楚
  const dusk = document.createElement('div');
  dusk.className = 'fw-dusk';
  world.insertBefore(dusk, fwCv);
  const night = () => document.body.classList.toggle('fw-night', FW.active() && FW.isNight());
  night(); setInterval(night, 60000);
  let litT = 0;
  addEventListener('park:fw-burst', () => { dusk.classList.add('lit'); clearTimeout(litT); litT = setTimeout(() => dusk.classList.remove('lit'), 260); });
  world.addEventListener('click', (e) => {
    if (dragged || !mapFree() || e.target.closest('button, a, input, .isle, #hud > *, [role="dialog"]')) return;
    FW.tap(e.clientX, e.clientY);
  });
}
function tryFwShow() { if (FW && mapFree()) FW.maybeShow(); }
function paintFwBtn() {
  const b = $('#fw-btn');
  if (!b || !FW) return;
  b.hidden = !FW.inRange();
  b.querySelector('b').textContent = FW.off() ? '煙火：關' : '煙火：開';
  b.setAttribute('aria-pressed', String(!FW.off()));
}
// 畫面特效（js/fx.js）：標準＝遊戲裡會震、會閃、最後一擊慢動作；輕柔＝不震不閃，手感（頓一下、音效）照留
const FX_LABEL = { full: '畫面特效：標準', calm: '畫面特效：輕柔' };
function paintFxBtn() {
  const b = $('#fx-btn');
  if (!b) return;
  b.querySelector('b').textContent = FX_LABEL[FX.mode()];
  b.setAttribute('aria-pressed', String(FX.mode() === 'full'));
}
$('#fx-btn')?.addEventListener('click', () => {
  FX.setMode(FX.calm() ? 'full' : 'calm'); paintFxBtn();
  showToast(FX.calm() ? '換成輕柔：遊戲裡畫面不會震、不會閃。' : '換成標準：撞到、打中時畫面會震一下、閃一下。');
});
addEventListener('park:fx', paintFxBtn);
paintFxBtn();
$('#fw-btn')?.addEventListener('click', () => {
  FW.setOff(!FW.off()); paintFwBtn();
  if (!FW.off()) FW.launch(null, null, { gain: 0.6 });
});
async function loadSnow(w) {
  // 大聖誕樹全站都看得到（老師、爸媽登入也看得到）；沒登入就不讀
  if (!w || w.kind === 'guest') { snow.set({ on: false, ended: false, tree: null }); cny.set({ on: false, lamp: null }); paintSnow(); return; }
  await Promise.all([snow.load(), cny.load()]);
  snd.setSeason(snow.on() ? 'xmas' : cny.on() ? 'cny' : null);   // 活動期間大廳多兩首活動歌（聖誕 MU-57、58；過年 MU-59、60）
  paintSnow();
  paintFwBtn();
  setTimeout(tryFwShow, 1200);
}
addEventListener('park:snow', paintSnow);
addEventListener('park:cny', paintSnow);
function openCard(z) {
  const facs = facilitiesOf(z.code);
  const village = z.code === 'village';
  const [face, line] = village ? ['happy', '護照上的章，是你在每座島上的冒險紀錄喔！'] : tickLine(facs);
  veil.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(z.name)}">
    <button class="x" id="close" aria-label="關閉，回到地圖"></button>
    <div class="art"><img crossorigin="anonymous" src="${esc(z.art)}" alt="">${z.badge ? `<img class="badge" src="${esc(z.badge)}" alt="">` : ''}</div>
    <div><h2>${esc(z.name)}</h2><p class="lead">${esc(z.description)}</p>
    ${village ? '' : news.cardHtml(z.code)}
    ${village ? news.villageHtml() + (account.current().kind === 'student' ? snow.treeHtml() + cny.lampHtml() : '') + villageHtml() : facs.length ? facs.map((f) => facilityHtml(f, z)).join('') : '<p class="lead">島上的設施還在規劃。</p>'}
    <div class="say"><img src="img/tick/${face}.webp" alt="滴答"><p>${line}</p></div></div></div>`;
  veil.hidden = false;
  snd.sfx('SE-03');
  history.replaceState(null, '', '#map/' + z.code);
  $('#close').onclick = closeCard;
  veil.querySelectorAll('a.btn.go').forEach((a) => a.addEventListener('click', enterFacility));
  if (veil.querySelector('a.btn.go')) warm('img/fx/portal');
  veil.querySelector('[data-open-pass]')?.addEventListener('click', () => { closeCard(); account.openPassport(); });
  veil.querySelector('[data-open-av]')?.addEventListener('click', () => { closeCard(); account.openAvatar(); });
  veil.querySelector('[data-open-pet]')?.addEventListener('click', () => { closeCard(); pet.open(); });
  veil.querySelector('[data-open-wear]')?.addEventListener('click', () => { closeCard(); traveller.open(); });
  veil.querySelector('[data-open-board]')?.addEventListener('click', () => { closeCard(); news.openBoard(); });
  veil.querySelectorAll('a.btn.go').forEach((a) => a.addEventListener('click', () => news.entered(z.code)));
  veil.querySelectorAll('[data-wish]').forEach(initWish);
  snow.bindTree(veil);
  cny.bindLamp(veil);
  (veil.querySelector('.card .btn') ?? $('#close')).focus();
}
// 進設施：時空傳送門轉一圈再換頁
// 傳送門轉的同時，先把遊戲的網頁和程式抓下來（下面一條進度），到了那邊就不用再等
async function enterFacility(e) {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  snd.sfx('SE-12');
  const href = e.currentTarget.href;
  const p = document.createElement('div');
  p.id = 'portal';
  p.innerHTML = '<img src="img/fx/portal.webp" alt=""><div class="bar"><i></i></div><b>穿越時空中…</b>';
  const bar = p.querySelector('.bar i');
  // 傳送門的圖還沒到就先等一下（最多 0.6 秒），不然轉場會是空的
  await settle([p.querySelector('img')], 600);
  ui.appendChild(p);
  const go = () => { location.href = href; };
  if (reduceMotion) return go();
  const minTime = new Promise((ok) => setTimeout(ok, 1100));
  const label = p.querySelector('b');
  const show = (f) => { const n = Math.round(f * 100); bar.style.width = `${n}%`; label.textContent = `穿越時空中… ${n}%`; };
  // 最多等 4 秒；沒抓完的到了遊戲那邊會接著抓（那邊有自己的進度條）
  await Promise.race([Promise.all([minTime, prefetchGame(href, show)]), new Promise((ok) => setTimeout(ok, 4000))]);
  show(1);
  setTimeout(go, 150);
}
// 只抓同一個網站底下的遊戲（GitHub Pages 上的各遊戲），讀它首頁裡的 js、css，放進瀏覽器快取
async function prefetchGame(href, onProgress) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin) return;
  try {
    const html = await fetch(url).then((r) => (r.ok ? r.text() : ''));
    const deps = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.(?:js|css))"/g)]
      .map((m) => new URL(m[1], url).href).filter((u) => u.startsWith(location.origin));
    let done = 0;
    onProgress(0.1);
    await Promise.all(deps.map((u) => fetch(u).catch(() => {}).then(() => onProgress(0.1 + 0.9 * (++done / deps.length)))));
  } catch { /* 抓不到就直接過去 */ }
}
// 從遊戲按上一頁回來時，把傳送門收掉
addEventListener('pageshow', () => document.getElementById('portal')?.remove());
function closeCard() {
  if (veil.hidden) return;
  snd.sfx('SE-02');
  veil.hidden = true;
  veil.innerHTML = '';
  if (!select.hidden) history.replaceState(null, '', '#map');
}
veil.addEventListener('click', (e) => { if (e.target === veil) closeCard(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCard(); });
let tt;
function showToast(t, ms = 2600) {
  toast.textContent = t;
  toast.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => { toast.hidden = true; }, ms);
}

// ---------- 左下角的護照（學生才有） ----------
const passBtn = $('#pass-btn');
function paintPassBtn() {
  const w = account.current();
  passBtn.hidden = w.kind !== 'student';
  const n = w.profile?.unseen?.length ?? 0;
  const dot = passBtn.querySelector('.dot');
  dot.hidden = !n;
  dot.textContent = n;
  passBtn.classList.toggle('wiggle', n > 0);
}
passBtn.addEventListener('click', () => account.openPassport());
addEventListener('park:profile', paintPassBtn);

// ---------- 底部功能列的其他格：排行、我的旅人、桌寵（學生才有）＋齒輪裡的登出 ----------
const rankBtn = $('#rank-btn'), wearBtn = $('#wear-btn'), petBtn = $('#pet-btn'), outBtn = $('#out-btn');
function paintDock() {
  const w = account.current();
  const kid = w.kind === 'student';
  rankBtn.hidden = wearBtn.hidden = petBtn.hidden = !kid;
  outBtn.hidden = w.kind !== 'student' && w.kind !== 'staff';
}
rankBtn.addEventListener('click', () => {
  if (!(account.current().classes ?? []).length) { showToast('加入班級之後，就能看到全班的排行喔！'); return; }
  shop.openBoard();
});
wearBtn.addEventListener('click', () => traveller.open());
petBtn.addEventListener('click', () => pet.open());
outBtn.addEventListener('click', async () => { closeGear(); await account.logout(); });
addEventListener('park:profile', paintDock);

// ---------- 時光試煉島（/quiz/）：有家長或老師出的試煉卷才出現，紅字＝還沒寫的張數 ----------
const quizBtn = $('#quiz-btn');
async function paintQuiz() {
  const w = account.current();
  if (w.kind !== 'student') { quizBtn.hidden = true; return; }
  const list = await quiz.mine().catch(() => []);
  const todo = list.filter((p) => !p.done).length;
  quizBtn.hidden = !list.length;
  const b = quizBtn.querySelector('.badge');
  b.hidden = !todo; b.textContent = todo;
}
quizBtn.addEventListener('click', () => { location.href = 'quiz/'; });

// ---------- 左上角的齒輪：點開聲音、問題回報、登出、版號 ----------
const gearBtn = $('#gear-btn'), gearMenu = $('#gear-menu');
function closeGear() { gearMenu.hidden = true; gearBtn.setAttribute('aria-expanded', 'false'); }
gearBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  gearMenu.hidden = !gearMenu.hidden;
  gearBtn.setAttribute('aria-expanded', String(!gearMenu.hidden));
  paintDock(); paintFwBtn(); paintFxBtn();
});
fbBtn.addEventListener('click', closeGear);
// 換音樂：大廳只有一首聽久會膩，讓小朋友自己挑（存在這台裝置）
$('#mu-btn').addEventListener('click', () => {
  closeGear();
  const paint = () => veil.querySelectorAll('[data-mu]').forEach((b) => {
    const on = b.dataset.mu === snd.getTrack();
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
  });
  veil.innerHTML = `<div class="card mu-pick" role="dialog" aria-modal="true" aria-label="換音樂">
    <button class="x" id="close" aria-label="關閉"></button>
    <div><h2>🎵 換音樂</h2>
    <p class="lead">點一首就會換成那首，下次來也會記得。</p>
    <div class="mu-list">${snd.tracks().map((t) => `<button type="button" data-mu="${t.code}"><span class="ck">✓</span>${t.name}</button>`).join('')}</div>
    <div class="row"><button type="button" class="btn go" data-close>好了</button></div></div></div>`;
  veil.querySelectorAll('[data-mu]').forEach((b) => b.addEventListener('click', () => {
    if (snd.getMode() !== 'all') { snd.setMode('all'); paintSnd(); }   // 想聽音樂卻是靜音：選了就打開
    snd.setTrack(b.dataset.mu);
    paint();
  }));
  paint();
  veil.hidden = false;
  snd.sfx('SE-03');
  $('#close').onclick = closeCard;
  veil.querySelector('[data-close]').onclick = closeCard;
});
// 聯繫園長：大人小孩都看得到樂園的信箱，可以直接寫信（timepark@ciyulab.com 轉到園長的 Gmail）
const CONTACT = 'timepark@ciyulab.com';
$('#contact-btn').addEventListener('click', () => {
  closeGear();
  veil.innerHTML = `<div class="card contact" role="dialog" aria-modal="true" aria-label="聯繫園長">
    <button class="x" id="close" aria-label="關閉"></button>
    <div class="art"><img src="img/news/mailbox.webp" alt=""></div>
    <div><h2>聯繫園長</h2>
    <p class="lead">有想說的話、想要的新功能，或遇到問題，都可以寫信給園長，園長會親自回信。</p>
    <p class="mail"><b>${CONTACT}</b></p>
    <div class="row"><a class="btn go" href="mailto:${CONTACT}?subject=${encodeURIComponent('給時空冒險樂園園長')}">寫信給園長</a>
    <button type="button" class="btn small" id="copy-mail">複製信箱</button></div>
    <p class="c-tip">遊戲裡卡住或壞掉，用齒輪裡的「💬 問題回報」最快，會自動附上你在哪一關。小朋友寫信前，可以請爸爸媽媽幫忙。</p></div></div>`;
  veil.hidden = false;
  snd.sfx('SE-03');
  $('#close').onclick = closeCard;
  $('#copy-mail').onclick = async (e) => {
    try { await navigator.clipboard.writeText(CONTACT); e.currentTarget.textContent = '複製好了！'; }
    catch { showToast(CONTACT); }
  };
  veil.querySelector('a.btn.go').focus();
});
$('#ver-btn').addEventListener('click', closeGear); // 打開更新說明交給 js/changelog.js
addEventListener('click', (e) => { if (!gearMenu.hidden && !e.target.closest('#gear')) closeGear(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeGear(); });

// ---------- 從網址決定一開始的畫面 ----------
// 遊戲裡的「回樂園」按鈕連到 /#map，直接回到島嶼地圖、不用再看一次開場；
// 就算連結沒帶 #map，這個分頁從開場進過樂園也會直接回地圖（按「回到開場」或登出就重來）
// #passport/<設施>：遊戲裡的「我的勳章」直接翻到護照的那一頁（守護異世界 2026-10-31 拿掉自己的徽章牆後連過來）
const [, route, zoneCode] = location.hash.match(/^#(map|passport)(?:\/([\w-]+))?/) ?? [];
function enteredThisTab() {
  if (me.kind === 'guest') return false;
  try { return sessionStorage.getItem('park:entered') === '1'; } catch { return false; }
}
// 登出了就回到開場
function onAccountChange(w) {
  syncFacilities();
  window.ParkFeedback?.refresh();
  paintPassBtn(); paintDock();
  pet.load().then(() => { if (w.kind === 'student') warmStudent(); });
  if (w.kind !== 'student') { traveller.close(); shop.close(); }   // 旅人在 account 讀「我是誰」時一起讀好了
  shop.load(w);
  starter.load(w);
  install.load(w);
  parent.load(w);
  news.load();
  loadSnow(w);
  playlog.active(w.kind === 'student' && !select.hidden);
  if (w.kind === 'guest' && !select.hidden) { history.replaceState(null, '', location.pathname); showTitle(); }
}
const me = await meReady;
travReady = meReady;
await Promise.all([syncFacilities(), pet.load()]);
shop.load(me);
starter.load(me);
install.load(me);
parent.load(me);
news.load();
loadSnow(me);
paintQuiz();
if (route && me.kind === 'guest') {
  // 從遊戲回來但已經登出（或換人用平板）：先回開場，按 Start 再登入
  history.replaceState(null, '', location.pathname);
  title.hidden = false;
  setScene('title');
} else if (route || enteredThisTab()) {
  // 這個分頁已經從開場進過樂園（例如從遊戲按「回樂園」回來），就直接回地圖，不再看一次開場
  if (!route) history.replaceState(null, '', '#map');
  showMap({ animate: false });
  if (route === 'passport') {
    history.replaceState(null, '', '#map');
    account.openPassport({ facility: zoneCode });
  }
  if (route === 'map' && zoneCode === 'oven') {      // 時光食譜：去實驗室、開拓者解鎖回來，直接打開烤點心爐
    history.replaceState(null, '', '#map');
    if (me.kind === 'student') pet.openOven();
  }
  const z = route === 'map' && zones.get(zoneCode);
  if (z) {
    const s = park.map.slots.find((x) => x.slot === z.slot);
    focusSlot(s);
    openCard(z);
  }
} else {
  title.hidden = false;
  setScene('title');
  if (account.hasJoinLink && me.kind === 'guest') $('#start').click();   // 老師分享的「帶代碼連結」
  const reset = new URLSearchParams(location.search).get('reset');   // 爸媽信裡「設新密碼」的連結
  if (reset && account.available) {
    history.replaceState(null, '', location.pathname + location.hash);
    account.openReset(reset);
  }
  const staff = new URLSearchParams(location.search).get('staff');
  if (staff !== null && account.available) {                                // 老師後台的「建立開班帳號」
    if (me.kind === 'staff') location.replace('teacher.html');
    else account.openStaffPanel(staff);
  }
}
// 開門前等眼前這一幕的圖（海、標題、島）都到齊，免得門一開島才一座座冒出來；
// 音樂（1MB）也等圖好了才開始抓，不跟圖搶頻寬
await settle([...(title.hidden ? select : title).querySelectorAll('img')]);
snd.music('MU-01'); snd.ambience('SE-16');
const loading = $('#loading');
loading.classList.add('out');
mark('樂園開門（圖都到了）');
playlog.ready();
setTimeout(() => loading.remove(), 400);

// ---------- 背景預熱：下一步會用到的圖先抓好，點開介紹卡、護照、寵物島時不用等 ----------
// 先抓介紹卡的木框與按鈕、徽章、滴答的表情；學生再加頭像、護照章、寵物島和自己的夥伴；最後是進設施的傳送門
function warmStudent() {
  const pets = [...document.querySelectorAll('#isle-pets img')]
    .map((i) => i.getAttribute('src')?.match(/^img\/pet\/[\w-]+\/\d+-/)?.[0]).filter(Boolean);
  warm('img/stamp/', 'img/pet/island', 'img/pet/egg/', 'img/pet/food/', ...pets, ...pet.ownedFurnSrcs(), 'img/traveller/');
}
setTimeout(() => {
  warm('img/ui/', 'img/badge/', 'img/fx/portal', 'img/tick/');
  if (account.current().kind === 'student') warmStudent();
  warm('img/fx/');
}, 800);
