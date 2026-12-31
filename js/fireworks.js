// 全站聖誕煙火（2026-12-03 Chuck 定案，提案 doc https://claude.ai/artifact/M7sM68zpdEiEjkEKiV1RXZ）
// 一般 script（也可以 import 進來），掛在 window.ParkFireworks，樂園大地圖、時光祕境島、時光實驗室、島嶼開拓者、守護異世界都能載。
//   煙火期間 12/24～1/6（臺灣日期）：每天第一次進樂園放一場開場秀（12/24～12/30「聖誕快樂」、12/31～1/6「新年快樂 2027」），
//   大地圖天空隨機放、點空白的天空或海面自己放一發；17:00～24:00 夜間大秀（煙火變密）。
//   大聖誕樹第 5 層亮了（special）：多了金星、愛心、雪花、腳掌的特別款，開場秀多一句謝謝。
//   設定由樂園寫進 localStorage（park:fw，測試站 park:fw:dev），其他遊戲讀同一份；沒有就用下面的預設日期。
//   這台裝置可以在齒輪選單關掉（park:fw-off）；電腦關了動畫效果時不閃，只放少少幾發。
(function () {
  if (window.ParkFireworks) return;
  // 遊戲裡載的時候在 script 標籤寫 data-mini="大地圖的選擇器"：那個畫面出現時右上角偶爾放一發小的（關卡裡不放）
  const MINI = document.currentScript?.dataset.mini || '';
  const MINI_BLOCK = document.currentScript?.dataset.block || '';
  const DEV = /\/dev(\/|$)/.test(location.pathname) || /[?&]fw=dev/.test(location.search);
  const KEY = DEV ? 'park:fw:dev' : 'park:fw';
  const DEF = { from: '2026-12-24', to: '2027-01-06', nyFrom: '2026-12-31', nyTo: '2027-01-06', nightFrom: 17, nightTo: 24, special: false };
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 無痕 */ } };
  let cfg = { ...DEF };
  try { cfg = { ...DEF, ...JSON.parse(get(KEY) || '{}') }; } catch { /* 用預設 */ }

  const fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
  const fmtHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' });
  const today = () => fmtDay.format(new Date());
  const hour = () => Number(fmtHour.format(new Date()));
  const inRange = () => { const d = today(); return d >= cfg.from && d <= cfg.to; };
  const isNY = () => { const d = today(); return d >= cfg.nyFrom && d <= cfg.nyTo; };
  const isNight = () => { const h = hour(); return h >= cfg.nightFrom && h < cfg.nightTo; };
  const off = () => get('park:fw-off') === '1';
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = () => Math.min(innerWidth, innerHeight) < 600 || (navigator.hardwareConcurrency || 8) <= 4;
  const active = () => inRange() && !off();

  // ---------- 畫布與粒子 ----------
  let cv = null, cx = null, host = null, raf = 0, last = 0, dpr = 1;
  const rockets = [], parts = [];
  let sound = null;               // (code, gain) => void，由載入的遊戲接上自己的音效
  const snd = (code, gain) => { try { sound?.(code, gain); } catch { /* 沒聲音照放 */ } };
  const MAXP = () => (reduced() ? 80 : small() ? 280 : 600);
  const COLORS = ['#ff5a6e', '#ffd84a', '#6be4ff', '#9dff6b', '#ff9ef5', '#ffffff', '#ffa94a', '#b48cff'];
  const GOLD = ['#ffe27a', '#ffd23f', '#fff4c2'];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  function mount(el) {
    host = el || document.body;
    if (cv && cv.parentNode === host) return;
    cv?.remove();
    cv = document.createElement('canvas');
    cv.className = 'park-fw';
    const fixed = host === document.body;
    cv.style.cssText = `position:${fixed ? 'fixed' : 'absolute'};inset:0;width:100%;height:100%;pointer-events:none;z-index:${fixed ? 60 : 5}`;
    host.appendChild(cv);
    cx = cv.getContext('2d');
    size();
  }
  function size() {
    if (!cv) return;
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = cv.getBoundingClientRect();
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
  }
  addEventListener('resize', size);
  const W = () => (cv ? cv.width / dpr : innerWidth);
  const H = () => (cv ? cv.height / dpr : innerHeight);

  // 形狀：每顆粒子的方向（單位向量的倍數）
  function shapeDirs(kind, n) {
    const out = [];
    if (kind === 'heart') {
      for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; out.push([16 * Math.sin(t) ** 3 / 17, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17]); }
    } else if (kind === 'star') {
      for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; const k = (i * 10 / n) % 2; const r = 0.45 + 0.55 * Math.abs(1 - k); out.push([Math.sin(t) * r, -Math.cos(t) * r]); }
    } else if (kind === 'snow') {   // 六條枝的雪花
      for (let i = 0; i < n; i++) { const arm = i % 6, d = 0.25 + 0.75 * ((Math.floor(i / 6) % 4) / 3); const t = arm * Math.PI / 3; out.push([Math.cos(t) * d, Math.sin(t) * d]); }
    } else if (kind === 'paw') {    // 一個大肉球＋四個小的
      const pads = [[0, 0.35, 0.42], [-0.55, -0.25, 0.2], [-0.2, -0.6, 0.2], [0.2, -0.6, 0.2], [0.55, -0.25, 0.2]];
      for (let i = 0; i < n; i++) { const [px, py, pr] = pads[i % 5]; const t = Math.random() * Math.PI * 2; out.push([px + Math.cos(t) * pr, py + Math.sin(t) * pr]); }
    } else {
      for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2 + Math.random() * 0.1; const r = kind === 'ring' ? 1 : 0.35 + Math.random() * 0.65; out.push([Math.cos(t) * r, Math.sin(t) * r]); }
    }
    return out;
  }
  function burst(x, y, o = {}) {
    if (!cv) mount();
    const kinds = cfg.special && !o.plain ? ['ring', 'peony', 'willow', 'heart', 'star', 'snow', 'paw'] : ['ring', 'peony', 'willow', 'peony'];
    const kind = o.kind || pick(kinds);
    const room = MAXP() - parts.length;
    if (room < 12) return;
    const n = Math.min(room, Math.round((o.size || 1) * (kind === 'willow' ? 70 : kind === 'paw' ? 80 : 90) * (small() ? 0.6 : 1)));
    const col = o.color || (kind === 'star' || (cfg.special && Math.random() < 0.25) ? pick(GOLD) : pick(COLORS));
    const col2 = Math.random() < 0.4 ? pick(COLORS) : col;
    const sp = (o.size || 1) * Math.min(W(), H()) * 0.62 * (kind === 'heart' || kind === 'star' || kind === 'paw' || kind === 'snow' ? 1.2 : 1);
    shapeDirs(kind, n).forEach(([dx, dy], i) => {
      parts.push({ x, y, vx: dx * sp, vy: dy * sp, life: 0, max: kind === 'willow' ? 2.4 : 1.5 + Math.random() * 0.4,
        c: i % 2 ? col2 : col, g: kind === 'willow' ? 60 : 38, drag: kind === 'willow' ? 1.6 : 2.2, tw: kind === 'peony' && Math.random() < 0.3,
        r: kind === 'willow' ? 2.4 : 3.4, trail: kind === 'willow' });
    });
    parts.push({ x, y, vx: 0, vy: 0, life: 0, max: 0.35, c: col, g: 0, drag: 0, flash: (o.size || 1) * Math.min(W(), H()) * 0.18 });
    snd('SE-207', o.gain ?? 0.8);
    dispatchEvent(new CustomEvent('park:fw-burst'));   // 大地圖夜間：天空跟著亮一下
    if (!reduced() && Math.random() < 0.5) setTimeout(() => snd('SE-208', (o.gain ?? 0.8) * 0.6), 280);
    run();
  }
  function launch(x, y, o = {}) {
    if (!cv) mount();
    const w = W(), h = H();
    const tx = x ?? w * (0.15 + Math.random() * 0.7);
    const ty = y ?? h * (0.12 + Math.random() * 0.3);
    if (reduced()) { burst(tx, ty, { ...o, kind: o.kind || 'peony' }); return; }   // 不畫往上衝的尾巴
    const sx = tx + (Math.random() - 0.5) * 60, sy = h + 10;
    const t = 0.9 + Math.random() * 0.3;
    rockets.push({ x: sx, y: sy, vx: (tx - sx) / t, vy: (ty - sy) / t, t, o, tx, ty });
    snd('SE-206', (o.gain ?? 0.8) * 0.7);
    run();
  }
  function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function tick(now) {
    raf = 0;
    if (!cv) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const w = W(), h = H();
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, w, h);
    cx.globalCompositeOperation = 'lighter';
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.x += r.vx * dt; r.y += r.vy * dt; r.t -= dt;
      cx.fillStyle = '#fff4c2';
      cx.beginPath(); cx.arc(r.x, r.y, 2.4, 0, Math.PI * 2); cx.fill();
      cx.strokeStyle = 'rgba(255,220,150,.55)'; cx.lineWidth = 2;
      cx.beginPath(); cx.moveTo(r.x, r.y); cx.lineTo(r.x - r.vx * 0.06, r.y - r.vy * 0.06); cx.stroke();
      if (r.t <= 0) { rockets.splice(i, 1); burst(r.tx, r.ty, r.o); }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy = p.vy * k + p.g * dt;
      const ox = p.x, oy = p.y;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const a = 1 - p.life / p.max;
      if (p.flash) {   // 爆開那一下的亮光
        const gr = cx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.flash);
        gr.addColorStop(0, 'rgba(255,250,220,' + (0.55 * a) + ')'); gr.addColorStop(1, 'rgba(255,250,220,0)');
        cx.globalAlpha = 1; cx.fillStyle = gr; cx.beginPath(); cx.arc(p.x, p.y, p.flash, 0, Math.PI * 2); cx.fill();
        continue;
      }
      cx.globalAlpha = p.tw ? a * (0.5 + 0.5 * Math.sin(p.life * 40)) : a;
      cx.strokeStyle = p.c; cx.lineWidth = p.trail ? p.r : p.r * 0.8; cx.beginPath(); cx.moveTo(ox - (p.x - ox) * 2, oy - (p.y - oy) * 2); cx.lineTo(p.x, p.y); cx.stroke();
      cx.fillStyle = p.c;
      const rr = p.r * (0.6 + 0.4 * a);
      cx.beginPath(); cx.arc(p.x, p.y, rr, 0, Math.PI * 2); cx.fill();
      cx.globalAlpha *= 0.35;   // 一圈淡淡的光暈（比 shadowBlur 省很多）
      cx.beginPath(); cx.arc(p.x, p.y, rr * 2.6, 0, Math.PI * 2); cx.fill();
    }
    cx.globalAlpha = 1;
    cx.globalCompositeOperation = 'source-over';
    if (rockets.length || parts.length) raf = requestAnimationFrame(tick);
  }

  // ---------- 天空隨機放（大地圖） ----------
  let amb = null;   // { timer, paused, mini }
  function ambient(on, o = {}) {
    clearTimeout(amb?.timer);
    amb = null;
    if (!on) return;
    amb = { paused: o.paused || (() => false), mini: !!o.mini };
    if (o.host) mount(o.host);
    next(o.first ?? 2500);
  }
  function next(ms) {
    if (!amb) return;
    const night = isNight();
    const gap = ms ?? (amb.mini ? 40000 + Math.random() * 30000 : night ? 7000 + Math.random() * 5000 : 30000 + Math.random() * 30000);
    amb.timer = setTimeout(() => {
      if (!amb) return;
      if (active() && !document.hidden && !amb.paused()) wave();
      next();
    }, gap);
  }
  function wave() {
    const w = W(), h = H();
    if (amb?.mini) { launch(w * (0.6 + Math.random() * 0.3), h * (0.08 + Math.random() * 0.15), { size: 0.55, plain: true, gain: 0.25 }); return; }
    const night = isNight();
    const n = reduced() ? 1 : night ? 2 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) setTimeout(() => launch(null, null, { size: night ? 1 : 0.8, gain: 0.35 }), i * (300 + Math.random() * 500));
  }

  // ---------- 點空白的地方自己放一發 ----------
  let cool = 0;
  function tap(clientX, clientY) {
    if (!active()) return false;
    const now = Date.now();
    if (now - cool < 900) return false;
    cool = now;
    if (!cv) mount();
    const r = cv.getBoundingClientRect();
    launch(clientX - r.left, Math.min(clientY - r.top, H() * 0.7), { gain: 0.9 });
    return true;
  }

  // ---------- 開場秀：每天第一次 ----------
  let showEl = null;
  function show(o = {}) {
    if (showEl) return;
    const ny = o.ny ?? isNY();
    // 過年活動（js/cny.js）會用 nyText／nySub 換成「新年快樂 羊年行大運」
    const text = ny ? cfg.nyText ?? '新年快樂 2027' : '聖誕快樂';
    const sub = ny && cfg.nySub ? cfg.nySub : cfg.special ? '謝謝大家一起點亮大聖誕樹！' : ny ? '新的一年，一起去冒險吧！' : '一起點亮大聖誕樹吧！';
    const quick = reduced();
    showEl = document.createElement('div');
    showEl.className = 'park-fw-show';
    showEl.setAttribute('role', 'dialog');
    showEl.setAttribute('aria-label', `${text}！點一下繼續`);
    showEl.innerHTML = `<div class="fw-sky"></div><div class="fw-words"><b>${text}</b><span>${sub}</span></div><small class="fw-skip">點一下繼續</small>`;
    document.body.appendChild(showEl);
    const own = document.createElement('canvas');
    own.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    showEl.insertBefore(own, showEl.firstChild.nextSibling);
    const prev = cv;
    cv = own; cx = own.getContext('2d'); size();
    const dur = quick ? 3000 : 8000;
    const timers = [];
    const w = W(), h = H();
    const plan = quick ? [[300, 0.5, 0.3], [1100, 0.3, 0.25], [1700, 0.7, 0.25]]
      : [[200, 0.25, 0.3], [700, 0.75, 0.28], [1300, 0.5, 0.2], [1900, 0.15, 0.35], [2300, 0.85, 0.35], [2900, 0.4, 0.25], [3300, 0.6, 0.25],
        [4000, 0.3, 0.18], [4200, 0.7, 0.18], [4400, 0.5, 0.12], [5200, 0.2, 0.3], [5400, 0.8, 0.3], [6200, 0.5, 0.22], [6600, 0.35, 0.3], [6800, 0.65, 0.3]];
    plan.forEach(([t, fx, fy]) => timers.push(setTimeout(() => launch(w * fx, h * fy, { size: 1.15, gain: 0.7 }), t)));
    timers.push(setTimeout(() => showEl?.classList.add('words'), quick ? 600 : 3800));
    const done = () => {
      if (!showEl) return;
      timers.forEach(clearTimeout);
      showEl.classList.add('out');
      const el = showEl; showEl = null;
      rockets.length = 0; parts.length = 0;
      setTimeout(() => el.remove(), 400);
      cv = prev; cx = prev?.getContext('2d') ?? null; if (prev) size();
      o.onDone?.();
    };
    timers.push(setTimeout(done, dur));
    showEl.addEventListener('click', done);
    put('park:fw-show:' + today(), '1');
  }
  function maybeShow(o = {}) {
    if (!active() || get('park:fw-show:' + today())) return false;
    show(o);
    return true;
  }

  function configure(o = {}) {
    cfg = { ...cfg, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) };
    put(KEY, JSON.stringify(cfg));
  }
  function setOff(v) { put('park:fw-off', v ? '1' : '0'); if (v) { rockets.length = 0; parts.length = 0; } }

  // 共用樣式（開場秀）
  const css = document.createElement('style');
  css.textContent = `.park-fw-show{position:fixed;inset:0;z-index:3500;cursor:pointer;animation:fwIn .5s ease-out both}
.park-fw-show .fw-sky{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 110%,rgba(40,30,90,.88),rgba(6,10,35,.94) 70%)}
.park-fw-show .fw-words{position:absolute;left:0;right:0;top:42%;text-align:center;opacity:0;transform:scale(.8);transition:opacity .8s,transform .8s cubic-bezier(.34,1.5,.5,1);pointer-events:none}
.park-fw-show.words .fw-words{opacity:1;transform:none}
.park-fw-show .fw-words b{display:block;font:900 clamp(40px,9vw,96px)/1.1 var(--f-disp,system-ui,sans-serif);color:#fff6cf;letter-spacing:.06em;text-shadow:0 0 18px #ffcf4a,0 0 42px #ff7ab8,0 4px 0 #a2452f}
.park-fw-show .fw-words span{display:block;margin-top:12px;font:800 clamp(16px,2.6vw,24px)/1.4 var(--f-body,system-ui,sans-serif);color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)}
.park-fw-show .fw-skip{position:absolute;bottom:18px;left:0;right:0;text-align:center;color:rgba(255,255,255,.75);font:700 14px/1 var(--f-body,system-ui,sans-serif)}
.park-fw-show.out{animation:fwOut .4s ease-in both}
@keyframes fwIn{from{opacity:0}}@keyframes fwOut{to{opacity:0}}
@media (prefers-reduced-motion:reduce){.park-fw-show,.park-fw-show.out{animation:none}.park-fw-show .fw-words{transition:none}}`;
  document.head.appendChild(css);

  // 遊戲大地圖的小煙火：選擇器找得到、而且沒有面板／對話框蓋著才放；聲音很小（遊戲沒接音效就安靜）
  function autoMini(sel, extra = '') {
    const block = '.panel, [role="dialog"], dialog[open]' + (extra ? ', ' + extra : '');
    ambient(true, { mini: true, host: document.body, first: 8000,
      paused: () => !document.querySelector(sel) || !!document.querySelector(block) });
  }
  if (MINI) autoMini(MINI, MINI_BLOCK);

  window.ParkFireworks = { configure, autoMini, active, inRange, isNY, isNight, off, setOff, launch, burst, ambient, tap, show, maybeShow, mount,
    setSound: (fn) => { sound = fn; }, cfg: () => ({ ...cfg }) };
})();
