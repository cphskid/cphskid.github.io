// 寵物運動會（2026-12-02 Chuck：派對遊戲風的盃賽。選一隻自己的夥伴，一盃連比 4 張圖，照名次給分拿金銀銅盃）
// 0.87.0（2026-12-03）：草原跑道、小溪邊改成背後視角跑酷（dashRace，改版提案 https://claude.ai/artifact/XTHuK2oqTYx4fcBuUwMYbP ）；點心加成 buff 接上。
// 第一版：草原盃＝衝刺跨欄 2 張（草原跑道、小溪邊）＋跳高 2 張（花園跳台、風車山丘）。提案 doc https://claude.ai/artifact/5qwCLCjXZXB4DuRSzD7nZT
//   衝刺跨欄：點畫面讓夥伴跑，速度條保持在綠色最快；點太快衝進紅色會絆倒。欄架靠近時往上滑（或按「跳」）跳過去；小溪邊多了水窪，要跑夠快再跳才跳得過。
//   跳高：按住蓄力、在綠區放開，共 3 跳，橫桿每次升高，取跳過的最高那一下；風車山丘有陣風，綠區會上下晃。
//   成績＝夥伴能力（擅長的項目比較強、長越大越強）＋當場操作。對手是同學（真的班＋這週同伴圈）同一張圖最好那次的「影子紀錄」，不夠用樂園選手補。
// 伺服器：supabase/park_sports.sql（park_sports_me / park_sports_ghosts / park_sports_done）。
import * as auth from './auth.js';
import * as playlog from './playlog.js';
import { sfx } from './audio.js';
import * as boards from './boards.js';
import * as FX from './fx.js';   // 畫面特效強度＋安全上限（齒輪「畫面特效」）
// 共用活動排行榜（park_board.sql）：每張圖一個週榜，id＝'sports-'＋地圖 id
const boardOf = (mapId) => `sports-${mapId}`;
// 2026-12-15 Chuck：正式站先只開跑酷（Beta 測試中），跳高、草原盃、龍舟、接飛盤先不放；測試站（/dev/）照樣全部能玩
const ONLY_DASH = !/^\/dev(\/|$)/.test(location.pathname);
const BETA = '<span class="sp-beta">Beta 測試中</span>';
// 運動會留言本（supabase/park_sports_survey.sql，樂園共用問卷 js/survey.js）：跑過 2 關才能寫
const SURVEY = 'sports-v1';
let surveyAsked = false;   // 結果畫面只邀一次
function loadSurvey() {
  if (window.ParkSurvey) return Promise.resolve(window.ParkSurvey);
  return new Promise((ok, no) => {
    const el = document.createElement('script');
    el.src = new URL('./survey.js', import.meta.url).href;
    el.onload = () => ok(window.ParkSurvey); el.onerror = no;
    document.head.appendChild(el);
  });
}
const surveyInfo = () => loadSurvey().then((P) => P.get(SURVEY)).catch(() => null);
const openSurvey = () => loadSurvey().then((P) => P.open(SURVEY)).catch(() => {});

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = (a, b) => a + Math.random() * (b - a);

// 每種夥伴擅長的項目（提案 doc「四個項目」表；游泳、尋寶之後的盃才有）
const GOOD = { run: ['puppy', 'deer', 'leopard-cat'], jump: ['kitten', 'magpie', 'dragon', 'macaque', 'flying-squirrel'], swim: ['bear', 'unicorn', 'otter', 'sea-turtle'], sniff: ['hamster', 'pangolin', 'leaf-butterfly', 'ant-princess', 'owl'] };
const SPECIES = { puppy: '小狗', kitten: '小貓', hamster: '黃金鼠', bear: '黑熊', magpie: '藍鵲', deer: '梅花鹿', pangolin: '穿山甲',
  'leopard-cat': '石虎', dragon: '小火龍', unicorn: '獨角獸', 'leaf-butterfly': '枯葉蝶', 'ant-princess': '小蟻公主',
  otter: '歐亞水獺', 'sea-turtle': '綠蠵龜', macaque: '臺灣獼猴', 'flying-squirrel': '白面鼯鼠', owl: '領角鴞' };
const EV_NAME = { dash: '跑酷衝刺', jump: '跳高' };
// 寵物島點心的加成（park_pets.buff，petgames.js BUFF）在運動會的效果
const BUFF_RUN = { run: '🍊 跑得快：開跑衝刺', jump: '🍎 跳得高', swim: '🐟 游得快：水窪不減速', happy: '🥭 保護泡泡' };
const BUFF_FOOD = { run: '橘子小蛋糕', jump: '蘋果派', swim: '鮮魚餅乾', happy: '芒果布丁' };
const BUFF_TIP = { run: '開跑先衝刺 3 秒，胡蘿蔔加速更久', jump: '跑酷跳得久一點，跳高最多多 10 公分', swim: '踩到水窪不會變慢', happy: '第一次撞到不會跌倒；跳高多一次機會' };
const buffOf = (p) => (p?.buff && (!p.buff_until || Date.parse(p.buff_until) > Date.now()) ? p.buff : null);
// 能力 0.55～0.95：擅長 +0.2、每長大一階 +0.1
export const ability = (species, stage, ev) => Math.min(0.95, (GOOD[ev]?.includes(species) ? 0.75 : 0.55) + 0.1 * ((stage || 1) - 1));
// 招牌技能（2026-12-04 Chuck 選「每種夥伴一個招牌技能＋長大更強」）：照 GOOD 分四型，跑酷時發動、跳字，選夥伴時寫清楚
// lv＝成長階段 1～3。數值都在 skillOf 裡，跑酷 dashRace 讀 sk.*
const SKILL = {
  run: { icon: '💨', name: '衝刺', type: '跑步型', tips: ['連續閃過 3 個就衝刺 1.5 秒', '衝刺變 2 秒', '連續閃過 2 個就衝刺，2.5 秒'] },
  jump: { icon: '🪽', name: '高高跳', type: '跳躍型', tips: ['木箱也能直接跳過去', '跳得更久', '完美跳躍後加速更久'] },
  swim: { icon: '💪', name: '大力撞', type: '力氣型', tips: ['撞到障礙不會跌倒，直接撞飛（每 12 秒一次），水窪也不會變慢', '變成每 8 秒就能撞一次', '變成每 5 秒就能撞一次'] },
  sniff: { icon: '🧲', name: '聞聞吸', type: '嗅覺型', tips: ['旁邊跑道的胡蘿蔔會飛過來', '吸得更遠', '三條跑道的胡蘿蔔都吸得到'] },
};
const groupOf = (species) => Object.keys(GOOD).find((g) => GOOD[g].includes(species)) ?? 'run';
export function skillOf(species, stage) {
  const g = groupOf(species), lv = Math.max(1, Math.min(3, stage || 1));
  return { g, lv, ...SKILL[g],
    dashN: lv >= 3 ? 2 : 3, dashT: [1.5, 2, 2.5][lv - 1],         // 跑步型
    crate: true, jumpX: lv >= 2 ? 1.15 : 1, perfBoost: lv >= 3 ? 1.3 : 0.5,   // 跳躍型
    smashCd: [12, 8, 5][lv - 1],                                   // 力氣型
    magR: [7, 11, 15][lv - 1], magLanes: lv >= 3 ? 2 : 1 };        // 嗅覺型
}
const skillChip = (p) => { const k = skillOf(p.species, p.stage); return `<small class="sp-skill">${k.icon} ${k.name} Lv${k.lv}</small>`; };
const stars = (ab) => Math.max(1, Math.min(5, Math.round(ab * 5)));
const starHtml = (n) => `<span class="sp-stars" aria-label="${n} 顆星">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;

// 盃與地圖（id 要和 park_sports.sql 的 park_sports_map_ok 一致）
export const CUPS = {
  meadow: { name: '草原盃', maps: [
    { id: 'meadow-run', ev: 'dash', name: '草原跑道', len: 460, seed: 11, bg: 'bg-meadow', hz: 0.36, puddles: 0.08,
      goal: '左右滑換跑道，往上滑跳、往下滑蹲', tip: '吃胡蘿蔔會加速，漂亮閃過有「完美」，連續閃過跑更快' },
    { id: 'garden-jump', ev: 'jump', name: '花園跳台', goal: '按住蓄力，指針到綠色時放開', tip: '跳過橫桿就破紀錄，橫桿會越來越高' },
    { id: 'brook-run', ev: 'dash', name: '小溪邊', len: 500, seed: 23, bg: 'bg-brook', hz: 0.55, puddles: 0.45,
      goal: '水窪會變慢！跳過去或換跑道', tip: '障礙越後面越密，看準了再滑' },
    { id: 'windmill-jump', ev: 'jump', name: '風車山丘', wind: true, goal: '有風！綠區會上下晃，看準了再放開', tip: '看右上角的風向袋，風小的時候比較好抓' },
  ] },
};
// 跑酷關卡（遊戲館）：kinds＝這關會出現的東西、teach＝這關第一次教的（只有這些有頭上牌子、大箭頭和左下說明）
// h 欄架（跳）、a 彩旗拱門（蹲）、c 木箱（換道）、p 水窪、b 加速板。★ 跑完（冠軍賽要跑贏冠軍）、★★ target 秒內、★★★ 再加沒撞到＋金胡蘿蔔全拿
const LV = (n, name, len, o) => ({ id: `dash-${n}`, n, name, len, ev: 'dash', seed: 100 + n, bg: 'bg-meadow', hz: 0.36, puddles: 0, kinds: 'hac', teach: '',
  target: Math.round(len / 11.2 + 1.5), ...o, intro: o.teach ?? '' });
export const DASH_LEVELS = [
  LV(1, '第一次衝刺', 300, { kinds: 'ha', teach: 'ha', gap: 27, goal: '欄架往上滑跳過去，拱門往下滑蹲過去' }),
  LV(2, '木箱小路', 340, { kinds: 'hac', teach: 'c', gap: 25, goal: '木箱要往左或往右滑，換跑道閃開' }),
  LV(3, '草原小徑', 380, { gap: 24, goal: '跳、蹲、換道都會出現，看準了再滑' }),
  LV(4, '胡蘿蔔大道', 400, { gap: 22, carrots: 0.95, goal: '沿路吃胡蘿蔔，越吃越快' }),
  LV(5, '草原冠軍賽', 420, { gap: 21, boss: true, champ: '草原冠軍・小鹿', champSp: 'deer', goal: '跑贏草原冠軍，就能去小溪邊！' }),
  LV(6, '水窪小溪', 400, { bg: 'bg-brook', hz: 0.55, kinds: 'hacp', teach: 'p', puddles: 0.5, gap: 23, goal: '水窪會變慢，跳過去或換跑道' }),
  LV(7, '加速板', 430, { bg: 'bg-brook', hz: 0.55, kinds: 'hacpb', puddles: 0.35, boosts: 0.7, gap: 22, goal: '踩黃色加速板可以衝刺！' }),
  LV(8, '石頭灘', 450, { bg: 'bg-brook', hz: 0.55, kinds: 'hacp', puddles: 0.5, gap: 20, goal: '障礙變密了，看準了再滑' }),
  LV(9, '柳樹長廊', 480, { bg: 'bg-brook', hz: 0.55, kinds: 'hacpb', puddles: 0.4, gap: 19, goal: '最後衝刺前的練習，保持連續閃過' }),
  LV(10, '小溪冠軍賽', 500, { bg: 'bg-brook', hz: 0.55, kinds: 'hacpb', puddles: 0.4, gap: 19, boss: true, champ: '小溪冠軍・石虎', champSp: 'leopard-cat', goal: '跑贏小溪冠軍！' }),
];
DASH_LEVELS.forEach((L) => { if (L.boss) L.champT = L.target - 1.5; });
const POINTS = [10, 8, 6, 4, 2];
const low = (ev) => ev === 'run' || ev === 'dash';     // 分數越小越好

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
  if (!ONLY_DASH) auth.sports.me().then((m) => { me = m; paintPick(); }).catch(() => {});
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
          <small>跑 ${starHtml(stars(ability(p.species, p.stage, 'run')))}</small><small>跳 ${starHtml(stars(ability(p.species, p.stage, 'jump')))}</small>${skillChip(p)}${buffOf(p) ? `<small class="sp-buff" title="${BUFF_RUN[buffOf(p)]}">${[...BUFF_RUN[buffOf(p)]][0]} 點心・${Math.max(1, Math.round((Date.parse(p.buff_until) - Date.now()) / 60000))} 分</small>` : ''}</button>`).join('')}</div>
      <p class="sp-note sp-skillnote"></p><p class="sp-note sp-buffnote"></p>
      <p class="sp-note">星星越多越擅長；夥伴長越大越厲害。對手是同學們最好那一次的影子紀錄。</p>
      <div class="row end"><button type="button" class="btn" data-go>出發比賽！</button></div>
    </div>`;
    paintPick(); paintBuff();
    $('[data-close]', veil).onclick = () => { sfx('SE-01'); hub(); };
    veil.querySelectorAll('[data-pet]').forEach((b) => { b.onclick = () => {
      pick = pets.find((p) => String(p.id) === b.dataset.pet); sfx('SE-01');
      veil.querySelectorAll('.sp-pet').forEach((x) => x.classList.toggle('on', x === b)); paintBuff();
    }; });
    $('[data-go]', veil).onclick = () => { sfx('SE-01'); startCup(); };
    openBoardBtn();
  }
  // 選到的夥伴吃了點心：說加成是什麼；沒吃：提醒去烤爐做點心
  function paintBuff() {
    const sn = $('.sp-skillnote', veil);
    if (sn && pick) {
      const k = skillOf(pick.species, pick.stage);
      sn.innerHTML = `${k.icon} <b>${esc(SPECIES[pick.species] || '夥伴')}是${k.type}・招牌技能「${k.name}」Lv${k.lv}</b>：${k.tips.slice(0, k.lv).join('；')}${k.lv < 3 ? `<br><span>長大到第 ${k.lv + 1} 階段：${k.tips[k.lv]}</span>` : '<br><span>技能全開！</span>'}`;
    }
    const el = $('.sp-buffnote', veil); if (!el) return;
    const b = buffOf(pick);
    el.textContent = b ? `${pick.name || SPECIES[pick.species]}吃了${BUFF_FOOD[b]}：${BUFF_TIP[b]}` : '去寵物島的烤爐做點心給夥伴吃，比賽會更厲害喔！';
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
    const players = [{ me: true, label: pick.name || SPECIES[pick.species], species: pick.species, stage: pick.stage || 1, art, pts: 0, buff: buffOf(pick) },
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
      ${map.ev === 'jump' && innerHeight > innerWidth ? '<p class="sp-tip">手機橫著拿，看得比較遠喔！</p>' : ''}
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

  // ===== 遊戲館（2026-12-04 Chuck：四個遊戲不綁在一起，單選一個遊戲一關一關過；盃賽是另一種玩法）=====
  let lv = null;          // 跑酷關卡進度 {levels: {"1": {stars, best, plays}}}
  const lvStars = () => Object.values(lv?.levels ?? {}).reduce((a, l) => a + (l.stars || 0), 0);
  const lvTop = () => { let n = 1; while (lv?.levels?.[n]?.stars >= 1 && n < DASH_LEVELS.length) n++; return n; };   // 最遠能玩第幾關
  function hub() {
    dropCanvas();
    if (!pets.length) return intro();
    veil.innerHTML = `<div class="sp-box sp-hub" role="dialog" aria-modal="true" aria-label="寵物運動會">
      <button class="x" data-close aria-label="關閉"></button>
      <div class="head"><img src="img/sports/gate.webp" alt=""><div><h2>寵物運動會 ${BETA}</h2><p><button type="button" class="ghost small sp-svbtn" data-survey>📝 運動會留言本</button></p><p>${ONLY_DASH ? '運動會還在試玩中，先開放跑酷衝刺！帶夥伴一關一關挑戰吧' : '挑一個遊戲，帶夥伴一關一關挑戰！'}</p></div></div>
      <div class="sp-games">
        <button type="button" class="sp-game" data-game="dash"><img src="img/sports/run/carrot.webp" alt=""><b>跑酷衝刺</b><span data-dash-state>第 1 關</span></button>
        ${ONLY_DASH ? '<button type="button" class="sp-game off" disabled><img src="img/sports/gate.webp" alt=""><b>更多遊戲</b><span>製作中</span></button>' : `<button type="button" class="sp-game" data-game="jump"><img src="img/sports/cup-3.webp" alt=""><b>跳高</b><span>練習一場・關卡製作中</span></button>
        <button type="button" class="sp-game" data-game="cup"><img src="img/sports/cup-1.webp" alt=""><b>草原盃</b><span data-cup-state>四場連比拿獎盃</span></button>
        <button type="button" class="sp-game off" disabled><img src="img/sports/gate.webp" alt=""><b>划龍舟</b><span>施工中</span></button>
        <button type="button" class="sp-game off" disabled><img src="img/sports/gate.webp" alt=""><b>接飛盤</b><span>施工中</span></button>`}
      </div></div>`;
    $('[data-close]', veil).onclick = done;
    $('[data-survey]', veil).onclick = () => { sfx('SE-01'); openSurvey(); };
    surveyInfo().then((x) => { const b = veil && $('[data-survey]', veil); if (b && x && !x.done && x.reward) b.textContent = `📝 運動會留言本・寫完拿 ${x.reward} 時光幣`; });
    const paint = () => {
      const d = $('[data-dash-state]', veil); if (d && lv) d.textContent = `第 ${lvTop()} 關・★ ${lvStars()}/${DASH_LEVELS.length * 3}`;
      const c = $('[data-cup-state]', veil); const m = me?.cups?.[cup]; if (c && m?.medal) c.textContent = `最好：${['', '銅盃', '銀盃', '金盃'][m.medal]}`;
    };
    paint();
    auth.sports.lvMe('dash').then((x) => { lv = x; paint(); }).catch(() => {});
    veil.querySelector('[data-game="dash"]').onclick = () => { sfx('SE-01'); levelMap(); };
    if (ONLY_DASH) return;
    veil.querySelector('[data-game="cup"]').onclick = () => { sfx('SE-01'); intro(); };
    veil.querySelector('[data-game="jump"]').onclick = () => { sfx('SE-01'); jumpPractice(); };
  }

  // 夥伴選擇列（關卡地圖、跳高練習共用）
  const petRow = () => `<div class="sp-pets sp-pets-row">${pets.map((p) => `<button type="button" class="sp-pet${p.id === pick?.id ? ' on' : ''}" data-pet="${p.id}">
      <img src="img/pet/${esc(p.species)}/${p.stage || 1}-idle.webp" alt=""><b>${esc(p.name || SPECIES[p.species] || '夥伴')}</b>
      <small>跑 ${starHtml(stars(ability(p.species, p.stage, 'run')))}</small>${skillChip(p)}${buffOf(p) ? `<small class="sp-buff" title="${BUFF_RUN[buffOf(p)]}">${[...BUFF_RUN[buffOf(p)]][0]} 點心</small>` : ''}</button>`).join('')}</div>
    <p class="sp-note sp-skillnote"></p><p class="sp-note sp-buffnote"></p>`;
  const wirePets = () => {
    veil.querySelectorAll('[data-pet]').forEach((b) => { b.onclick = () => {
      pick = pets.find((p) => String(p.id) === b.dataset.pet); sfx('SE-01');
      veil.querySelectorAll('.sp-pet').forEach((x) => x.classList.toggle('on', x === b)); paintBuff();
    }; });
    paintBuff();
  };

  function levelMap() {
    dropCanvas();
    const zones = [{ name: '草原', from: 1, to: 5, bg: 'bg-meadow' }, { name: '小溪邊', from: 6, to: 10, bg: 'bg-brook' }];
    const top = lvTop();
    const node = (L) => {
      const st = lv?.levels?.[L.n]?.stars || 0, open = L.n <= top;
      return `<button type="button" class="sp-lv${open ? '' : ' lock'}${L.boss ? ' boss' : ''}${L.n === top && !st ? ' now' : ''}" data-lv="${L.n}" ${open ? '' : 'disabled'}>
        <i>${open ? L.n : '🔒'}</i><b>${esc(L.name)}</b><span class="sp-st">${'★'.repeat(st)}<em>${'★'.repeat(3 - st)}</em></span></button>`;
    };
    veil.innerHTML = `<div class="sp-box sp-map" role="dialog" aria-modal="true" aria-label="跑酷衝刺關卡">
      <button class="x" data-back aria-label="回遊戲館"></button>
      <h2>跑酷衝刺 ${BETA}</h2><p class="sp-cupstate">★ ${lvStars()}/${DASH_LEVELS.length * 3}・第 5、10 關是冠軍賽，要跑贏冠軍才能往下走</p>
      ${zones.map((z) => `<h3 class="sp-zone" style="background-image:url(img/sports/run/${z.bg}.webp)"><span>${z.name}</span></h3>
        <div class="sp-lvs">${DASH_LEVELS.filter((L) => L.n >= z.from && L.n <= z.to).map(node).join('')}</div>`).join('')}
      <h3>誰要上場？</h3>${petRow()}
      </div>`;
    $('[data-back]', veil).onclick = () => { sfx('SE-01'); hub(); };
    wirePets();
    veil.querySelectorAll('[data-lv]').forEach((b) => { b.onclick = () => { sfx('SE-01'); levelCard(DASH_LEVELS[+b.dataset.lv - 1]); }; });
    if (!lv) auth.sports.lvMe('dash').then((x) => { lv = x; if (veil && $('.sp-map', veil)) levelMap(); }).catch(() => {});
    $('.sp-lv.now', veil)?.scrollIntoView?.({ block: 'center' });
  }

  function levelCard(L) {
    const st = lv?.levels?.[L.n];
    veil.innerHTML = `<div class="sp-box sp-card" role="dialog" aria-modal="true">
      <p class="sp-n">第 ${L.n} 關${L.boss ? '・冠軍賽' : ''}</p>
      <div class="sp-mapimg" style="background-image:url(img/sports/run/${L.bg}.webp);background-position:center ${Math.round(L.hz * 100)}%"><b>${esc(L.name)}</b><span>${L.boss ? `跑贏 ${esc(L.champ)}` : '跑酷衝刺'}</span></div>
      <p class="sp-goal">${esc(L.goal)}</p>
      <ul class="sp-stars3"><li>★ ${L.boss ? `跑贏冠軍（${(L.champT).toFixed(1)} 秒）` : '跑到終點'}</li><li>★★ ${L.target} 秒內</li><li>★★★ ${L.target} 秒內、沒撞到、金胡蘿蔔全拿</li></ul>
      ${st ? `<p class="sp-tip">我的最好：${(st.best / 100).toFixed(2)} 秒・${'★'.repeat(st.stars)}</p>` : ''}
      <div class="row end"><button type="button" class="btn ghost" data-back>關卡地圖</button><button type="button" class="btn" data-go>開始！</button></div></div>`;
    $('[data-back]', veil).onclick = () => { sfx('SE-01'); levelMap(); };
    $('[data-go]', veil).onclick = () => { sfx('SE-01'); startLevel(L); };
  }

  async function startLevel(L) {
    veil.innerHTML = '<div class="sp-loading"><img src="img/sports/gate.webp" alt=""><p>選手進場中…</p></div>';
    const [ghosts, art] = await Promise.all([auth.sports.lvGhosts('dash', L.n).catch(() => []), petArt(pick.species, pick.stage || 1)]);
    const rivals = (ghosts ?? []).slice(0, 3).map((g) => ({ nick: g.nick, species: g.species, stage: g.stage, name: g.name, runs: { [L.id]: g }, label: `${g.nick} 的${g.name || SPECIES[g.species] || '夥伴'}` }));
    const bots = Object.keys(SPECIES).filter((s) => s !== pick.species && !rivals.some((r) => r.species === s)).sort(() => Math.random() - 0.5);
    if (L.boss) rivals.unshift({ species: L.champSp, stage: 3, runs: {}, label: L.champ, fixed: L.champT, champ: true });
    while (rivals.length < 3) { const sp = bots.pop(); rivals.push({ species: sp, stage: 1 + Math.floor(Math.random() * 3), runs: {}, label: `${SPECIES[sp]}選手`, fixed: L.target * rnd(1.04, 1.22) }); }
    await Promise.all(rivals.map(async (r) => { r.art = await petArt(r.species, r.stage); }));
    const players = [{ me: true, label: pick.name || SPECIES[pick.species], species: pick.species, stage: pick.stage || 1, art, pts: 0, buff: buffOf(pick) },
      ...rivals.map((r) => ({ ...r, pts: 0 }))];
    play(L, players, (myScore, trace, row, stats) => levelResult(L, myScore, trace, row, stats), () => levelMap());
  }

  async function levelResult(L, myScore, trace, row, stats) {
    dropCanvas();
    const t = myScore / 100, champ = row.find((r) => r.p.champ);
    const clear = L.boss ? t < L.champT : true;
    const n = !clear ? 0 : t <= L.target ? (stats.hits === 0 && stats.gold >= stats.goldTotal ? 3 : 2) : 1;
    const place = row.findIndex((r) => r.p.me) + 1;
    if (n) sfx('SE-20');
    const next = DASH_LEVELS[L.n];
    veil.innerHTML = `<div class="sp-box sp-res" role="dialog" aria-modal="true">
      <h2>第 ${L.n} 關・${esc(L.name)}</h2>
      <p class="sp-bigstars">${[1, 2, 3].map((k) => `<i class="${k <= n ? 'on' : ''}" style="animation-delay:${k * 0.25}s">★</i>`).join('')}</p>
      <p class="sp-goal">${clear ? (L.boss ? `跑贏${esc(L.champ)}了！` : '過關！') : `差一點！要跑贏${esc(L.champ)}（${L.champT.toFixed(1)} 秒）`}</p>
      <p class="sp-tip">${t.toFixed(2)} 秒・第 ${place} 名・撞到 ${stats.hits} 次・金胡蘿蔔 ${stats.gold}/${stats.goldTotal}</p>
      ${n && n < 3 ? `<p class="sp-tip">${n === 1 ? `在 ${L.target} 秒內跑完可以拿第 2 顆星` : '沒撞到、金胡蘿蔔全拿，就有第 3 顆星'}</p>` : ''}
      <ol class="sp-rank">${row.map((r, k) => `<li class="${r.p.me ? 'me' : ''}"><i>${k + 1}</i><img src="img/pet/${esc(r.p.species)}/${r.p.stage}-${k === 0 ? 'cheer' : 'idle'}.webp" alt="">
        <b>${esc(r.p.label)}</b><span>${(r.score / 100).toFixed(2)} 秒</span></li>`).join('')}</ol>
      <p class="sp-save">${n ? '存紀錄中…' : ''}</p>
      <div class="row end"><button type="button" class="btn ghost" data-map>關卡地圖</button><button type="button" class="btn ghost" data-again>再跑一次</button>
        ${clear && next ? '<button type="button" class="btn" data-next>下一關</button>' : ''}</div></div>`;
    $('[data-map]', veil).onclick = () => { sfx('SE-01'); levelMap(); };
    $('[data-again]', veil).onclick = () => { sfx('SE-01'); startLevel(L); };
    const nb = $('[data-next]', veil); if (nb) nb.onclick = () => { sfx('SE-01'); levelCard(next); };
    if (!n) return;
    try {
      lv = await auth.sports.lvDone('dash', L.n, n, myScore, pick.species, pick.stage || 1, pick.name || '', trace);
      const s = $('.sp-save', veil); if (s) s.textContent = lv?.newStars ? `拿到 ${lv.newStars} 顆新星星！同學跑這關時會看到你的影子。` : '紀錄存好了！';
      // 跑過 2 關後邀請寫留言本（還沒寫過、這次打開只邀一次）
      if (!surveyAsked && Object.values(lv?.levels ?? {}).filter((x) => x.stars >= 1).length >= 2) {
        const x = await surveyInfo();
        if (x && x.can && !x.done && s?.isConnected) {
          surveyAsked = true;
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'btn ghost small sp-svbtn';
          b.textContent = `📝 運動會還在試玩，跟我們說說好不好玩${x.reward ? `（拿 ${x.reward} 時光幣）` : ''}`;
          b.onclick = () => { sfx('SE-01'); openSurvey(); };
          s.after(b);
        }
      }
    } catch (e) { const s = $('.sp-save', veil); if (s) s.textContent = `紀錄沒存到：${e.message}`; }
  }

  // 跳高：關卡還在做，先能單獨練習一場
  function jumpPractice() {
    veil.innerHTML = `<div class="sp-box sp-card" role="dialog" aria-modal="true">
      <p class="sp-n">跳高・練習</p>
      <div class="sp-mapimg" style="background-image:url(img/sports/garden-jump.webp)"><b>花園跳台</b><span>跳高</span></div>
      <p class="sp-goal">按住蓄力，指針到綠色時放開</p>
      <h3>誰要上場？</h3>${petRow()}
      <div class="row end"><button type="button" class="btn ghost" data-back>回遊戲館</button><button type="button" class="btn" data-go>開始！</button></div></div>`;
    wirePets();
    $('[data-back]', veil).onclick = () => { sfx('SE-01'); hub(); };
    $('[data-go]', veil).onclick = async () => {
      sfx('SE-01');
      const map = C.maps.find((m) => m.id === 'garden-jump');
      const art = await petArt(pick.species, pick.stage || 1);
      const bots = Object.keys(SPECIES).filter((s) => s !== pick.species).sort(() => Math.random() - 0.5).slice(0, 3);
      const rivals = await Promise.all(bots.map(async (sp) => { const stage = 1 + Math.floor(Math.random() * 3); return { species: sp, stage, runs: {}, label: `${SPECIES[sp]}選手`, art: await petArt(sp, stage), pts: 0 }; }));
      const players = [{ me: true, label: pick.name || SPECIES[pick.species], species: pick.species, stage: pick.stage || 1, art, pts: 0, buff: buffOf(pick) }, ...rivals];
      play(map, players, (s, tr, row) => { dropCanvas(); const fmt = (v) => (v == null ? '沒跳過' : `${v} 公分`);
        veil.innerHTML = `<div class="sp-box sp-res" role="dialog" aria-modal="true"><h2>跳高練習成績</h2>
          <ol class="sp-rank">${row.map((r, k) => `<li class="${r.p.me ? 'me' : ''}"><i>${k + 1}</i><img src="img/pet/${esc(r.p.species)}/${r.p.stage}-idle.webp" alt=""><b>${esc(r.p.label)}</b><span>${fmt(r.score)}</span></li>`).join('')}</ol>
          <div class="row end"><button type="button" class="btn ghost" data-back>回遊戲館</button><button type="button" class="btn" data-again>再跳一次</button></div></div>`;
        $('[data-back]', veil).onclick = () => { sfx('SE-01'); hub(); };
        $('[data-again]', veil).onclick = () => { sfx('SE-01'); jumpPractice(); };
      }, () => hub());
    };
  }

  hub();
}

// ---------- 一場比賽（canvas） ----------
// onEnd(myScore, trace, row, stats)：row＝這場名次 [{p, score}]，也會順便把分數加進 players[].pts；onQuit：按 ✕ 離開比賽（預設關掉運動會）
function play(map, players, onEnd, onQuit = null) {
  veil.innerHTML = `<canvas class="sp-cv"></canvas>
    <div class="sp-hud"><b data-title>${esc(map.name)}</b><span data-t></span></div>
    <p class="sp-goalbar" data-goal>${esc(map.goal)}</p>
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
  $('[data-quit]', veil).onclick = () => { removeEventListener('resize', fit); cancelAnimationFrame(raf); keyOff?.(); keyOff = null; if (onQuit) onQuit(); else close(); };
  const end = (myScore, trace, row, stats = {}) => {
    removeEventListener('resize', fit); cancelAnimationFrame(raf); keyOff?.(); keyOff = null;
    row.forEach((r, k) => { r.p.pts += POINTS[k] ?? 0; });
    onEnd(myScore, trace, row, stats);
  };
  const setGoal = (t) => { const g = $('[data-goal]', veil); if (g && g.textContent !== t) { g.textContent = t; g.classList.remove('flash'); void g.offsetWidth; g.classList.add('flash'); } };
  if (map.ev === 'dash') dashRace(); else jumpEvent();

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

  // ===== 背後視角跑酷（2026-12-03 改版：取代側面的衝刺跨欄）=====
  // 夥伴自己往前跑；左右滑換跑道、上滑（或點一下）跳過欄架、下滑蹲過彩旗拱門、木箱要換道閃開。
  // 胡蘿蔔／加速板會加速；連續漂亮閃過有「完美」連擊。賽道每個人都一樣（照 map.seed 排），成績才公平、能上排行榜。
  function dashRace() {
    const me = players[0], L = map.len;
    const ab = ability(me.species, me.stage, 'run'), buff = me.buff;
    const vmax = 9 + 2.5 * ab;                                   // 公尺/秒
    const sk = skillOf(me.species, me.stage), spName = SPECIES[me.species] || '夥伴';
    const JD = (buff === 'jump' ? 0.78 : 0.62) * (sk.g === 'jump' ? sk.jumpX : 1), DD = 0.55;           // 跳、蹲多久
    const course = buildCourse(map);
    ['SE-209', 'SE-210', 'SE-211', 'SE-212', 'SE-213', 'SE-214', 'SE-215', 'SE-216', 'SE-217', 'SE-218'].forEach((c) => sfx(c, 0));   // 先載好，第一下才不會慢半拍
    const art = { ...me.art };
    const P = { x: 0, v: 0, lane: 0, lf: 0, jt: -1, dt: -1, stun: 0, inv: 0, boost: buff === 'run' ? 3 : 0, splash: 0,
      shield: buff === 'happy', dash: 0, smash: 0, skFlash: 0, t: 0, done: null, trace: [], tr: 0, combo: 0, best: 0, laneAt: -9, sq: 0, hits: 0 };
    const teach = map.teach ?? '';   // 這關要教的障礙：只有這些有牌子、大箭頭、左下說明
    // 對手：同學有「這種新跑道」的影子就重播，舊的側面跑法紀錄（長度不同）不用，改照他夥伴的能力模擬
    const rivals = players.slice(1).map((p, k) => {
      const g = p.runs?.[map.id];
      const lane = [-1, 1, -1, 1][k] ?? 0;
      if (p.fixed) { const time = p.fixed, tr = []; for (let t = 0; t < time + 0.2; t += 0.2) tr.push(Math.round(Math.min(L, L * Math.max(0, t - 0.3) / (time - 0.3)) * 10)); return { p, trace: tr, time, lane }; }
      if (g?.trace?.length > 10 && g.trace[g.trace.length - 1] >= L * 10 - 5 && g.score / 100 > L / 20) return { p, trace: g.trace, time: g.score / 100, lane };
      const a = ability(p.species, p.stage, 'run'), v = (9 + 2.5 * a) * rnd(0.86, 0.97);
      const time = L / v + rnd(0.4, 2.6);
      const tr = []; for (let t = 0; t < time + 0.2; t += 0.2) tr.push(Math.round(Math.min(L, L * Math.max(0, t - 0.3) / (time - 0.3)) * 10));
      return { p, trace: tr, time, lane };
    });
    // 每位選手名次條上的頭像
    const faces = players.map((p) => p.art?.idle);
    let count = 2.4, lastBeep = 4, last = performance.now(), acc = 0, slow = 0, stop = 0, shake = 0, endT = 0, flash = 0;
    const parts = [], pops = [];
    const tutor = {};           // 這一場第一次遇到某種障礙，畫一個大箭頭教怎麼過
    const sc = { bg: null, sky: '#9ad7f5', grass: '#8fd14f' };
    const bgP2 = img(`img/sports/run/${map.bg}.webp`);
    const PR = {}; ['hurdle', 'arch', 'crates', 'puddle', 'carrot', 'gold-carrot', 'bush', 'finish'].forEach((k) => img(`img/sports/run/${k}.webp`).then((i) => { PR[k] = i; }));
    bgP2.then((b) => { sc.bg = b; if (!b) return; try { const c = document.createElement('canvas'); c.width = 1; c.height = 2; const x = c.getContext('2d'); x.drawImage(b, b.width / 2, 2, 1, 1, 0, 0, 1, 1); x.drawImage(b, b.width / 2, b.height - 3, 1, 1, 0, 1, 1, 1); const d = x.getImageData(0, 0, 1, 2).data; sc.sky = `rgb(${d[0]},${d[1]},${d[2]})`; sc.grass = `rgb(${d[4]},${d[5]},${d[6]})`; } catch { /* 取不到顏色就用預設 */ } });
    Promise.all(['back1', 'back2'].map((k) => img(`img/pet/${me.species}/${me.stage}-${k}.webp`))).then(([a, b]) => { art.back1 = a ?? art.walk1; art.back2 = b ?? a ?? art.walk2; });
    rivals.forEach((r) => { r.art = { ...r.p.art }; Promise.all(['back1', 'back2'].map((k) => img(`img/pet/${r.p.species}/${r.p.stage}-${k}.webp`))).then(([a, b]) => { r.art.back1 = a ?? r.art.walk1; r.art.back2 = b ?? a ?? r.art.walk2; }); });

    // ---- 操作：滑動 / 點一下 / 方向鍵 ----
    const act = (k) => {
      if (count > 0 || P.done) return;
      if (k === 'L' || k === 'R') {
        const to = Math.max(-1, Math.min(1, P.lane + (k === 'L' ? -1 : 1)));
        if (to !== P.lane) { P.lane = to; P.laneAt = P.t; sfx('SE-212', 0.5); }
      } else if (k === 'U') {
        if (P.jt < 0) { P.jt = 0; P.dt = -1; sfx('SE-211'); P.sq = -0.25; }
      } else if (k === 'D') {
        if (P.jt >= 0) P.jt = Math.max(P.jt, JD * 0.8);    // 空中往下滑＝快點落地
        else if (P.dt < 0) { P.dt = 0; sfx('SE-212'); }
      }
    };
    let g0 = null;
    cv.addEventListener('pointerdown', (e) => { g0 = { x: e.clientX, y: e.clientY, t: performance.now(), done: false }; });
    cv.addEventListener('pointermove', (e) => {
      if (!g0 || g0.done) return;
      const dx = e.clientX - g0.x, dy = e.clientY - g0.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
      g0.done = true;
      act(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : (dy < 0 ? 'U' : 'D'));
    });
    const onUp = () => { if (g0 && !g0.done && performance.now() - g0.t < 350) act('U'); g0 = null; };
    addEventListener('pointerup', onUp);
    const onKey = (e) => {
      if (e.repeat) return;
      const k = { ArrowLeft: 'L', KeyA: 'L', ArrowRight: 'R', KeyD: 'R', ArrowUp: 'U', KeyW: 'U', Space: 'U', ArrowDown: 'D', KeyS: 'D' }[e.code];
      if (k) { e.preventDefault(); act(k); }
    };
    addEventListener('keydown', onKey); keyOff = () => { removeEventListener('keydown', onKey); removeEventListener('pointerup', onUp); };

    // ---- 打擊感小工具 ----
    const buzz = (ms) => FX.buzz(ms);   // 輕柔模式不震；iPhone 本來就不支援
    const tick = FX.meter();           // 開場太卡就自動切輕柔
    const pop = (text, color = '#ffe066', big = 1) => pops.push({ text, color, big, life: 0.9 });
    const burst = (x, y, n, color, spd = 160, kind = 'dot') => { n = FX.parts(n); for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = spd * rnd(0.4, 1); parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.4, life: rnd(0.4, 0.8), c: color, r: rnd(3, 7), kind }); } };
    const goodMove = (perfect, label) => {
      P.combo++; P.best = Math.max(P.best, P.combo);
      if (perfect) { stop = FX.stop(0.06); P.boost = Math.max(P.boost, sk.g === 'jump' && label === '完美跳躍！' ? sk.perfBoost : 0.5); sfx('SE-209'); buzz(15); pop(label || '完美！', '#ffe066', 1.1); flash = FX.flash(0.3) / 2.5; burst(view.cx, view.py - view.petH * 0.6, 14, '#ffd23f', 220, 'star'); }
      if (sk.g === 'run' && P.combo % sk.dashN === 0) skillFx(`${spName}衝刺！`, () => { P.dash = sk.dashT; });
      if (P.combo > 0 && P.combo % 5 === 0) { pop(`連續 ${P.combo} 個！`, '#7be36a', 1.2); sfx('SE-214'); P.boost = Math.max(P.boost, 1.2); }
    };
    // 招牌技能發動：大字＋光圈＋音效，孩子一眼看得出是夥伴的本事
    const skillFx = (text, fn) => { fn?.(); P.skFlash = 0.6; sfx('SE-214'); buzz(25); pop(`${sk.icon} ${text}`, '#ff7ad9', 1.25); burst(view.cx, view.py - view.petH * 0.5, 18, '#ff9ae6', 230, 'star'); };
    const hit = (why, o) => {
      if (P.inv > 0) return;
      if (sk.g === 'swim' && P.smash <= 0) {   // 力氣型：撞飛障礙，不跌倒
        P.smash = sk.smashCd; P.v *= 0.8; P.combo++; P.best = Math.max(P.best, P.combo); stop = FX.stop(0.08); shake = FX.shake(9, W);
        if (o) { o.fly = 0.001; o.flyX = (Math.random() < 0.5 ? -1 : 1); }
        skillFx(`${spName}大力撞！`); return;
      }
      if (P.shield) { P.shield = false; P.inv = 0.8; pop('保護泡泡擋住了！', '#9fe0ff'); sfx('SE-215'); burst(view.cx, view.py - view.petH * 0.5, 16, '#bfeaff', 200); return; }
      P.hits++; P.stun = 0.7; P.inv = 1.2; P.v *= 0.3; P.boost = 0; P.combo = 0; P.jt = -1; P.dt = -1;
      stop = FX.stop(0.09); shake = FX.shake(12, W); sfx('SE-210'); buzz(70); pop(why, '#fff', 1); burst(view.cx, view.py - 10, 12, '#d9b38c', 180);
      setGoal('撞到了！看清楚再閃');
    };

    let view = { cx: 0, py: 0, petH: 0 };
    function sim(dt) {
      if (count > 0) {
        count -= dt;
        const b = Math.ceil(count / 0.8);
        if (b !== lastBeep && count > 0) { lastBeep = b; sfx('SE-217'); }
        if (count <= 0) { sfx('SE-218'); setGoal(map.goal); }
        return;
      }
      if (P.done) return;
      P.t += dt;
      P.dash = Math.max(0, P.dash - dt); P.smash = Math.max(0, P.smash - dt); P.skFlash = Math.max(0, P.skFlash - dt);
      P.stun = Math.max(0, P.stun - dt); P.inv = Math.max(0, P.inv - dt); P.boost = Math.max(0, P.boost - dt); P.splash = Math.max(0, P.splash - dt);
      const target = vmax * (P.stun > 0 ? 0.3 : 1) * (P.boost > 0 ? 1.35 : 1) * (P.dash > 0 ? 1.45 : 1) * (P.splash > 0 ? 0.6 : 1);
      P.v += (target - P.v) * Math.min(1, dt * (target > P.v ? 2.6 : 6));
      P.x += P.v * dt;
      P.lf += Math.sign(P.lane - P.lf) * Math.min(Math.abs(P.lane - P.lf), dt * 9);
      if (P.jt >= 0) { P.jt += dt; if (P.jt >= JD) { P.jt = -1; P.sq = 0.3; burst(view.cx, view.py, 6, '#e9d3b0', 90); } }
      if (P.dt >= 0) { P.dt += dt; if (P.dt >= DD) P.dt = -1; }
      P.sq *= Math.pow(0.002, dt);
      const y = P.jt >= 0 ? Math.sin(Math.PI * P.jt / JD) : 0;
      if (sk.g === 'sniff') for (const o of course) {   // 嗅覺型：旁邊跑道的胡蘿蔔飛過來
        if ((o.k !== 'k' && o.k !== 'g') || o.done) continue;
        const d = o.x - P.x;
        if (!o.mag && d > 0 && d < sk.magR && Math.abs(o.lane - P.lane) >= 0.5 && Math.abs(o.lane - P.lane) <= sk.magLanes + 0.1) { o.mag = true; if (!P.sniffed) { P.sniffed = true; skillFx(`${spName}聞到了！`); } else burst(view.cx, view.py - view.petH * 0.5, 5, '#ff9ae6', 120, 'star'); }
        if (o.mag) { const k = Math.min(1, dt * Math.max(5, 10 / Math.max(0.3, d))); o.lane += (P.lf - o.lane) * k; }
      }
      for (const o of course) {
        if (o.done || o.x - P.x > 0.45) continue;
        if (P.x - o.x > 0.6) { o.done = true; continue; }
        if (Math.abs(o.lane - P.lf) > 0.55) continue;
        if (o.k === 'k' || o.k === 'g') { o.done = true; o.got = true; P.boost = Math.max(P.boost, (o.k === 'g' ? 1.6 : 0.7) * (buff === 'run' ? 1.5 : 1)); sfx('SE-213', 0.6); burst(view.cx, view.py - view.petH * 0.5, o.k === 'g' ? 14 : 6, o.k === 'g' ? '#ffd23f' : '#ff9a3c', 140); if (o.k === 'g') pop('金胡蘿蔔！', '#ffd23f'); continue; }
        if (o.k === 'b') { o.done = true; P.boost = Math.max(P.boost, 1.4 * (buff === 'run' ? 1.5 : 1)); sfx('SE-214'); pop('加速！', '#ffb21f'); continue; }
        if (o.k === 'p') { o.done = true; if (y < 0.15 && buff !== 'swim' && sk.g !== 'swim') { P.splash = 0.7; sfx('SE-215'); burst(view.cx, view.py, 14, '#6cc3f0', 170); pop('噗通！', '#bfeaff', 0.9); } else if ((buff === 'swim' || sk.g === 'swim') && y < 0.15) { sfx('SE-215'); pop(buff === 'swim' ? '游得快！水窪沒影響' : `${spName}會游泳！`, '#bfeaff', 0.8); } continue; }
        o.done = true;
        if (o.k === 'h') { if (y > 0.35) goodMove(y > 0.8, '完美跳躍！'); else hit('撞到欄架！', o); }
        else if (o.k === 'a') { if (P.dt >= 0) goodMove(P.dt < 0.4, '完美蹲過！'); else hit('撞到拱門！', o); }
        else if (o.k === 'c') { if (sk.g === 'jump' && y > 0.35) { goodMove(false); skillFx(`${spName}高高跳！`); } else hit('撞到木箱！', o); }
      }
      // 換道閃過木箱：剛剛 0.35 秒內才換開，算「好險！」
      for (const o of course) if (o.k === 'c' && !o.near && !o.done && o.x - P.x < 0.3 && Math.abs(o.lane - P.lane) >= 1 && Math.abs(o.lane - P.lf) < 1.4 && P.t - P.laneAt < 0.35) { o.near = true; goodMove(true, '好險！'); }
      for (const o of course) if (o.k === 'c' && !o.cnt && !o.near && P.x - o.x > 0.6 && Math.abs(o.lane - P.lane) >= 1) { o.cnt = true; }
      P.tr += dt; if (P.tr >= 0.2) { P.tr -= 0.2; P.trace.push(Math.round(Math.min(L, P.x) * 10)); }
      if (P.x >= L) { P.done = P.t; P.trace.push(L * 10); slow = FX.slow(0.9); sfx('SE-216'); buzz([30, 60, 30, 60, 30]); burst(view.cx, view.py - view.petH, 30, '#ffe066', 260, 'star'); }
      // 左下提示跟著前面最近的障礙走
      if (P.stun <= 0) {
        const ah = course.find((o) => !o.done && o.x - P.x > 0 && o.x - P.x < 16 && Math.abs(o.lane - P.lane) < 0.5 && 'hacp'.includes(o.k) && teach.includes(o.k));
        if (ah) { setGoal({ h: '欄架！往上滑（或點一下）跳過去', a: '彩旗拱門！往下滑蹲過去', c: '木箱！往左或往右滑，換跑道', p: '水窪！跳過去或換跑道' }[ah.k]); if (!tutor[ah.k] && ah.x - P.x < 12) tutor[ah.k] = { t: 1.6, k: ah.k }; }
        else if (P.dash > 0) setGoal(`${sk.icon} ${spName}衝刺中！`);
        else if (P.boost > 0) setGoal('加速中！'); else if (P.combo >= 2) setGoal(`連續閃過 ${P.combo} 個！`); else setGoal(map.goal || '吃胡蘿蔔會加速，漂亮閃過有「完美」');
      }
    }

    function step(now) {
      const real = Math.min(0.05, (now - last) / 1000); last = now;
      tick(real);
      let dt = real;
      if (stop > 0) { stop -= real; dt = 0; }
      if (slow > 0) { slow -= real; dt *= 0.3; }
      acc += dt;
      while (acc >= 1 / 120) { sim(1 / 120); acc -= 1 / 120; }
      if (P.done) endT += real;
      for (const p of parts) { p.life -= real; p.x += p.vx * real; p.y += p.vy * real; p.vy += 420 * real; }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life <= 0) parts.splice(i, 1);
      for (const p of pops) p.life -= real;
      while (pops.length && pops[0].life <= 0) pops.shift();
      for (const k in tutor) if (tutor[k].t > 0) tutor[k].t -= real;
      shake *= Math.pow(FX.SHAKE_DECAY, real); flash = Math.max(0, flash - real);
      draw(real);
      if (P.done && endT > 2.2) {
        const row = [{ p: players[0], score: Math.round(P.done * 100) }, ...rivals.map((r) => ({ p: r.p, score: Math.round(r.time * 100) }))].sort((a, b) => a.score - b.score);
        return end(Math.round(P.done * 100), P.trace, row, { hits: P.hits, gold: course.filter((o) => o.k === 'g' && o.got).length, goldTotal: course.filter((o) => o.k === 'g').length });
      }
      raf = requestAnimationFrame(step);
    }

    function draw(real) {
      const portrait = H > W;
      const hy = H * (portrait ? 0.36 : 0.3), py = portrait ? Math.min(H * 0.8, H - 120) : H * 0.86;
      const LW0 = portrait ? W * 0.33 : Math.min(W * 0.2, H * 0.42);
      const LW = LW0 * (1 + 0.06 * Math.min(1, P.boost + P.dash));          // 加速時畫面微微拉寬
      const cx = W / 2 - P.lf * LW * (portrait ? 0.62 : 0.4);                         // 換道時鏡頭跟一點
      const D0 = 4.5, S = (d) => D0 / (D0 + d), Y = (d) => hy + (py - hy) * S(d), X = (lane, d) => cx + lane * LW * S(d);
      const petH = LW * (portrait ? 1.1 : 0.9);
      view = { cx: X(P.lf, 0), py, petH };
      ctx.save();
      if (shake > 0.3) ctx.translate(rnd(-shake, shake), rnd(-shake, shake));
      // 背景
      ctx.fillStyle = sc.sky; ctx.fillRect(-20, -20, W + 40, hy + 20); ctx.fillStyle = sc.grass; ctx.fillRect(-20, hy, W + 40, H - hy + 20);
      if (sc.bg) { const s = Math.max(W / sc.bg.width, H / sc.bg.height), bw = sc.bg.width * s, bh = sc.bg.height * s; ctx.drawImage(sc.bg, (W - bw) / 2, hy - map.hz * bh, bw, bh); }
      // 跑道：每 4 公尺一深一淺，跑起來看得出速度
      const dMin = -D0 * 0.6, dMax = 90;
      const quad = (l1, l2, d1, d2, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(X(l1, d1), Y(d1)); ctx.lineTo(X(l2, d1), Y(d1)); ctx.lineTo(X(l2, d2), Y(d2)); ctx.lineTo(X(l1, d2), Y(d2)); ctx.fill(); };
      quad(-1.62, 1.62, dMin, dMax, '#e3824f');
      for (let m = Math.floor((P.x + dMin) / 4) * 4; m < P.x + dMax; m += 4) if (Math.round(m / 4) % 2) quad(-1.62, 1.62, Math.max(dMin, m - P.x), Math.min(dMax, m + 4 - P.x), '#ea9161');
      ctx.strokeStyle = '#fff';
      for (const l of [-1.5, -0.5, 0.5, 1.5]) { ctx.lineWidth = Math.abs(l) > 1 ? 5 : 3; ctx.beginPath(); ctx.moveTo(X(l, dMin), Y(dMin)); ctx.lineTo(X(l, dMax), Y(dMax)); ctx.stroke(); }
      // 起點線
      if (-P.x > dMin && -P.x < dMax) quad(-1.62, 1.62, -P.x - 0.25, -P.x + 0.25, '#fff');
      // 要畫的東西：遠的先畫
      const list = [];
      for (const o of course) { const d = o.x - P.x; if (o.fly) { o.fly += real; if (o.fly < 0.7) list.push({ d: Math.max(0.2, d), o }); continue; } if (d > (o.k === 'p' || o.k === 'b' ? dMin : -0.35) && d < dMax && !o.got && !(o.k === 'b' && o.done)) list.push({ d, o }); }   // 跑過的障礙就不畫，免得擋住夥伴
      for (let m = Math.floor((P.x + dMin) / 7) * 7; m < P.x + dMax; m += 7) { list.push({ d: m - P.x, deco: 'bush', side: -2.4 - (m % 3) * 0.15 }); list.push({ d: m + 3.5 - P.x, deco: 'bush', side: 2.4 + (m % 2) * 0.2 }); }
      if (L - P.x < dMax) list.push({ d: L - P.x, deco: 'finish' });
      rivals.forEach((r) => { const rx = traceAt(r.trace, P.t, L); const d = rx - P.x; if (d > -1 && d < dMax) list.push({ d, ghost: r, rx }); });
      list.push({ d: 0, me: true });
      list.sort((a, b) => b.d - a.d || (a.me ? 1 : -1));
      for (const it of list) {
        const s = S(it.d), y = Y(it.d);
        if (it.me) { drawMe(X(P.lf, 0), py, petH); continue; }
        if (it.deco === 'bush') { const im = PR.bush; if (im) { const h = LW * 0.55 * s, w = h * im.width / im.height; ctx.drawImage(im, X(it.side, it.d) - w / 2, y - h, w, h); } continue; }
        if (it.deco === 'finish') { const im = PR.finish; if (im) { const w = LW * 3.6 * s, h = w * im.height / im.width; ctx.drawImage(im, X(0, it.d) - w / 2, y - h, w, h); } else quad(-1.62, 1.62, it.d - 0.3, it.d + 0.3, '#222'); continue; }
        if (it.ghost) { const r = it.ghost, im = Math.floor(it.rx / 0.9) % 2 ? r.art.back2 : r.art.back1; if (im) { const h = petH * 0.92 * s, w = h * im.width / im.height; ctx.globalAlpha = r.p.champ ? 0.8 : it.d < 1.5 ? 0.3 : 0.42; ctx.drawImage(im, X(r.lane, it.d) - w / 2, y - h, w, h); ctx.globalAlpha = 1; } continue; }
        const o = it.o, x = X(o.lane, it.d);
        if (o.k === 'b') { drawPad(o.lane, it.d, S, X, Y, LW); continue; }
        const def = { h: ['hurdle', 0.82, 0], a: ['arch', 1.2, 0], c: ['crates', 0.9, 0], p: ['puddle', 0.95, 0], k: ['carrot', 0.36, 0.55], g: ['gold-carrot', 0.42, 0.55] }[o.k];
        const im = PR[def[0]]; if (!im) continue;
        const w = LW * def[1] * s, h = w * im.height / im.width, bob = o.k === 'k' || o.k === 'g' ? Math.sin(P.t * 6 + o.x) * 4 * s : 0;
        if (o.fly) { const f = o.fly; ctx.save(); ctx.globalAlpha = Math.max(0, 1 - f / 0.7); ctx.translate(x + o.flyX * f * W * 0.9, y - h / 2 - f * H * 0.5 + f * f * H * 0.4); ctx.rotate(o.flyX * f * 9); ctx.drawImage(im, -w / 2, -h / 2, w, h); ctx.restore(); continue; }
        if (o.mag) { ctx.globalAlpha = 0.5; ctx.fillStyle = '#ff9ae6'; ctx.beginPath(); ctx.arc(x, y - def[2] * LW * s - h / 2, w * 0.7, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
        if (o.k === 'h' && o.done && o.x < P.x + 0.7 && it.d < 0) { /* 過了就不再畫翻倒 */ }
        ctx.drawImage(im, x - w / 2, y - h - def[2] * LW * s + bob, w, h);
        // 頭上的小牌子：橘色⬆＝跳、藍色⬇＝蹲、紅色✕＝換道，一眼就知道要做什麼
        if ('hac'.includes(o.k) && teach.includes(o.k) && !o.done && it.d < 30 && it.d > 0.5) signAt(o.k, x, y - h - 6 * s, Math.max(11, 26 * s), Math.min(1, (30 - it.d) / 8));
      }
      // 速度線
      if (P.boost > 0 || P.dash > 0 || slow > 0) { ctx.strokeStyle = P.dash > 0 ? 'rgba(255,170,235,.85)' : 'rgba(255,255,255,.75)'; ctx.lineWidth = 3; for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, r0 = Math.min(W, H) * rnd(0.42, 0.6); ctx.beginPath(); ctx.moveTo(W / 2 + Math.cos(a) * r0, H * 0.55 + Math.sin(a) * r0); ctx.lineTo(W / 2 + Math.cos(a) * (r0 + 50), H * 0.55 + Math.sin(a) * (r0 + 50)); ctx.stroke(); } }
      // 粒子
      for (const p of parts) { ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2)); ctx.fillStyle = p.c; if (p.kind === 'star') star(p.x, p.y, p.r * 1.4); else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); } }
      ctx.globalAlpha = 1;
      ctx.restore();
      if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 2.5})`; ctx.fillRect(0, 0, W, H); }
      // 名次條（上方中間）：每位選手跑到哪
      const bw = Math.min(W * 0.62, 420), bx = (W - bw) / 2, by = 70;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; roundRect(bx, by - 5, bw, 10, 5); ctx.fill(); ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(bx + bw - 3, by - 10, 4, 20);
      const dots = rivals.map((r, k) => ({ f: faces[k + 1], x: traceAt(r.trace, P.t, L), me: false })).concat([{ f: faces[0], x: Math.min(L, P.x), me: true }]);
      for (const dd of dots) { const X0 = bx + bw * Math.min(1, dd.x / L); ctx.globalAlpha = dd.me ? 1 : 0.75; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(X0, by, dd.me ? 15 : 12, 0, 7); ctx.fill(); ctx.lineWidth = dd.me ? 3 : 2; ctx.strokeStyle = dd.me ? '#ff9a1f' : '#5a3a1e'; ctx.stroke(); if (dd.f) { const r = dd.me ? 12 : 10, k = Math.min(r * 2 / dd.f.width, r * 2 / dd.f.height); ctx.save(); ctx.beginPath(); ctx.arc(X0, by, r, 0, 7); ctx.clip(); ctx.drawImage(dd.f, X0 - dd.f.width * k / 2, by - dd.f.height * k / 2, dd.f.width * k, dd.f.height * k); ctx.restore(); } ctx.globalAlpha = 1; }
      const place = 1 + rivals.filter((r) => traceAt(r.trace, P.t, L) > P.x).length;
      ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#5a3a1e'; ctx.fillStyle = '#fff';
      ctx.strokeText(`第 ${place} 名`, W / 2, by + 34); ctx.fillText(`第 ${place} 名`, W / 2, by + 34);
      // 連擊
      if (P.combo >= 2) { ctx.textAlign = 'right'; ctx.font = '900 24px system-ui, sans-serif'; ctx.lineWidth = 6; ctx.strokeStyle = '#5a3a1e'; ctx.fillStyle = '#ffb21f'; ctx.strokeText(`連續 ×${P.combo}`, W - 16, by + 58); ctx.fillText(`連續 ×${P.combo}`, W - 16, by + 58); }
      // 加成圖示
      if (buff) { ctx.textAlign = 'left'; ctx.font = '900 14px system-ui, sans-serif'; const t = BUFF_RUN[buff] + (buff === 'happy' && !P.shield ? '（用掉了）' : ''); const tw = ctx.measureText(t).width + 16; ctx.fillStyle = 'rgba(255,255,255,.92)'; roundRect(12, by + 44, tw, 24, 12); ctx.fill(); ctx.fillStyle = '#5a3a1e'; ctx.fillText(t, 20, by + 61); }
      // 招牌技能圖示（左邊，點心下面）：跑步型顯示還差幾個、力氣型顯示充電
      {
        const yy = by + (buff ? 74 : 44); let t = `${sk.icon} ${sk.name} Lv${sk.lv}`, f = 1;
        if (sk.g === 'run') { const n = P.combo % sk.dashN; f = P.dash > 0 ? 1 : n / sk.dashN; t += P.dash > 0 ? ' 發動中！' : ` ${'●'.repeat(n)}${'○'.repeat(sk.dashN - n)}`; }
        if (sk.g === 'swim') { f = 1 - P.smash / sk.smashCd; t += P.smash > 0 ? ` ${Math.ceil(P.smash)} 秒` : ' 準備好了'; }
        ctx.textAlign = 'left'; ctx.font = '900 14px system-ui, sans-serif';
        const tw = ctx.measureText(t).width + 16;
        ctx.fillStyle = 'rgba(255,255,255,.92)'; roundRect(12, yy, tw, 24, 12); ctx.fill();
        ctx.fillStyle = 'rgba(255,122,217,.35)'; roundRect(12, yy, Math.max(24, tw * f), 24, 12); ctx.fill();
        if (P.skFlash > 0) { ctx.strokeStyle = `rgba(255,90,200,${P.skFlash / 0.6})`; ctx.lineWidth = 4; roundRect(12, yy, tw, 24, 12); ctx.stroke(); }
        ctx.fillStyle = '#7a1f63'; ctx.fillText(t, 20, yy + 17);
      }
      // 跳出的字
      for (const p of pops) { const a = Math.min(1, p.life * 3), yy = py - petH * 1.15 - (0.9 - p.life) * 60; ctx.globalAlpha = a; bigTextAt(p.text, view.cx, yy, 30 * p.big * (1 + Math.max(0, p.life - 0.75) * 2), p.color); ctx.globalAlpha = 1; }
      // 第一次遇到：大箭頭教學
      for (const k in tutor) { const tt = tutor[k]; if (tt.t <= 0) continue; ctx.globalAlpha = Math.min(1, tt.t * 2) * 0.9; arrowHint(k, W / 2, py - petH * 0.5, P.t); ctx.globalAlpha = 1; }
      const tEl = $('[data-t]', veil); if (tEl) tEl.textContent = `${P.t.toFixed(1)} 秒`;
      if (count > 0) bigText(count > 0.1 ? String(Math.ceil(count / 0.8)) : '跑！', H * 0.45, 96);
      else if (P.t < 0.7 && !P.done) bigText('跑！', H * 0.45, 96, '#ffe066');
      if (P.done) bigText(`終點！${P.done.toFixed(2)} 秒`, H * 0.42, 44, '#ffe066');
    }
    function drawMe(x, py, petH) {
      const y = P.jt >= 0 ? Math.sin(Math.PI * P.jt / JD) : 0, duck = P.dt >= 0;
      const lift = y * petH * 0.5;
      ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(x, py + 2, petH * 0.26 * (1 - y * 0.35), petH * 0.06 * (1 - y * 0.35), 0, 0, 7); ctx.fill();
      if (P.inv > 0 && Math.floor(P.inv * 12) % 2) return;
      const im = P.stun > 0 ? art.land : y > 0 ? (art.back1 ?? art.jump) : (Math.floor(P.x / 0.9) % 2 ? art.back2 : art.back1) ?? art.idle;
      if (!im) return;
      let sx = 1 + P.sq * 0.6, sy = 1 - P.sq * 0.6;
      if (duck) { sx *= 1.18; sy *= 0.62; }
      if (y > 0) { sx *= 0.94; sy *= 1.08; }
      const h = petH * sy, w = petH * im.width / im.height * sx;
      const tilt = (P.lane - P.lf) * -0.25;
      ctx.save(); ctx.translate(x, py - lift); ctx.rotate(tilt); ctx.drawImage(im, -w / 2, -h, w, h); ctx.restore();
      if (P.shield) { ctx.strokeStyle = 'rgba(140,210,255,.9)'; ctx.fillStyle = 'rgba(190,235,255,.22)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, py - lift - petH * 0.45, petH * 0.6, 0, 7); ctx.fill(); ctx.stroke(); }
      if (P.dash > 0 || P.skFlash > 0) { ctx.globalAlpha = 0.35 + 0.25 * Math.sin(P.t * 24); ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(x, py - lift - petH * 0.45, petH * 0.5, petH * 0.62, 0, 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      if (buff && P.boost > 0) { ctx.globalAlpha = 0.35 + 0.2 * Math.sin(P.t * 20); ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(x, py, petH * 0.4, petH * 0.09, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
    }
    function drawPad(lane, d, S, X, Y, LW) {
      const a = (l, dd) => [X(lane + l, dd), Y(dd)];
      ctx.fillStyle = 'rgba(255,190,40,.9)'; ctx.beginPath(); [a(-0.38, d - 0.8), a(0.38, d - 0.8), a(0.38, d + 0.8), a(-0.38, d + 0.8)].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.fill();
      ctx.fillStyle = '#fff6c2';
      for (let j = 0; j < 3; j++) { const d0 = d - 0.55 + j * 0.45 + ((P.t * 2) % 0.45); ctx.beginPath(); [a(-0.28, d0), a(0, d0 + 0.3), a(0.28, d0), a(0.28, d0 + 0.14), a(0, d0 + 0.44), a(-0.28, d0 + 0.14)].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.fill(); }
    }
    function signAt(k, x, y, r, a) {
      ctx.globalAlpha = a;
      ctx.fillStyle = { h: '#ff9a1f', a: '#3b8fe8', c: '#e8574a' }[k]; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.beginPath(); ctx.arc(x, y - r, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(x, y - r); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineCap = 'round';
      if (k === 'c') { ctx.lineWidth = r * 0.28; ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.4); ctx.lineTo(r * 0.4, r * 0.4); ctx.moveTo(r * 0.4, -r * 0.4); ctx.lineTo(-r * 0.4, r * 0.4); ctx.stroke(); }
      else { if (k === 'a') ctx.rotate(Math.PI); ctx.beginPath(); ctx.moveTo(0, -r * 0.62); ctx.lineTo(r * 0.55, 0); ctx.lineTo(r * 0.2, 0); ctx.lineTo(r * 0.2, r * 0.58); ctx.lineTo(-r * 0.2, r * 0.58); ctx.lineTo(-r * 0.2, 0); ctx.lineTo(-r * 0.55, 0); ctx.closePath(); ctx.fill(); }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    function star(x, y, r) { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
    function arrowHint(k, x, y, t) {
      const o = Math.sin(t * 8) * 14;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#5a3a1e'; ctx.lineWidth = 5;
      const arrow = (ax, ay, ang) => { ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(30, 4); ctx.lineTo(12, 4); ctx.lineTo(12, 32); ctx.lineTo(-12, 32); ctx.lineTo(-12, 4); ctx.lineTo(-30, 4); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); };
      if (k === 'h') arrow(x, y - 40 - o, 0);
      else if (k === 'a') arrow(x, y + 10 + o, Math.PI);
      else { arrow(x - 70 - o, y, -Math.PI / 2); arrow(x + 70 + o, y, Math.PI / 2); }
    }
    function bigTextAt(t, x, y, size, color) { ctx.font = `900 ${size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = size / 6; ctx.strokeStyle = '#5a3a1e'; ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y); }
    raf = requestAnimationFrame((t) => { last = t; step(t); });
  }

  // ===== 跳高 =====
  function jumpEvent() {
    const me = players[0];
    const ab = ability(me.species, me.stage, 'jump');
    const buff = me.buff, TRIES = buff === 'happy' ? 4 : 3;
    const maxH = 0.6 + 0.9 * ab + (buff === 'jump' ? 0.1 : 0);   // 公尺：完美時機能跳到的高度（吃了蘋果派 +10 公分）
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
      if (J.n >= TRIES) {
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
        if (J.anim > 1.3) {
          J.heights.push(Math.round(J.h * 100));
          if (J.cleared) { J.best = Math.max(J.best, Math.round(J.h * 100)); J.msg = `過了！跳了 ${Math.round(J.h * 100)} 公分`; sfx('SE-20'); J.bar = Math.max(J.bar, Math.round(J.h * 100)) + 10; }
          else J.msg = J.acc > 0.8 ? '差一點點！' : J.m > zoneC() ? '太晚放開了，早一點' : '太早放開了，晚一點';
          J.phase = 'shown';
          setGoal(J.n >= TRIES - 1 ? '點一下看這場成績' : '點一下跳下一跳');
        }
      }
      draw();
      raf = requestAnimationFrame(step);
    }
    function draw() {
      drawBg(0);
      const groundY = H * 0.8, ppm = Math.min(H * 0.32, W * (H > W ? 0.28 : 0.22));   // 1 公尺幾 px（直拿畫面窄，放大一點）
      const barX = W * 0.58;
      const tEl = $('[data-t]', veil); if (tEl) tEl.textContent = `第 ${Math.min(TRIES, J.n + 1)} 跳 / ${TRIES}・最好 ${J.best ? J.best + ' 公分' : '—'}`;
      // 墊子
      ctx.fillStyle = '#3b7bd8'; roundRect(barX + 10, groundY - 26, ppm * 0.9, 30, 10); ctx.fill();
      // 橫桿與架子
      const barY = groundY - J.bar / 100 * ppm;
      const knocked = J.phase !== 'ready' && J.phase !== 'charge' && !J.cleared && J.anim > 0.6;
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
        if (a < 0.42) { x = startX + (takeoff - startX) * (a / 0.42); pose = Math.floor(a * 16) % 2 ? 'walk1' : 'walk2'; }
        else if (a < 0.96) { const u = (a - 0.42) / 0.54; x = takeoff + (landX - takeoff) * u; y = groundY - (J.h * ppm) * 4 * u * (1 - u) * 1.0; pose = 'jump'; }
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

// 跑酷賽道：照 map.seed 排，每個人跑到的都一樣（成績公平、能上排行榜）
// 物件 {k, x 公尺, lane -1/0/1}：h 欄架（跳）、a 彩旗拱門（蹲）、c 木箱（換道）、p 水窪（會變慢）、k 胡蘿蔔、g 金胡蘿蔔、b 加速板
function buildCourse(map) {
  let s = map.seed >>> 0;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const out = [], L = map.len, K = map.kinds ?? 'hacpb';
  const all = (k, x) => [-1, 0, 1].forEach((lane) => out.push({ k, x, lane }));
  const carrots = (lane, x0, n) => { for (let i = 0; i < n; i++) out.push({ k: i === n - 1 && r() < 0.25 ? 'g' : 'k', x: x0 + i * 2.2, lane }); };
  // 開頭先各來一排這關要教的（盃賽的圖：欄架→木箱→拱門）
  let x = 32;
  for (const k of (map.intro ?? 'hca')) {
    if (k === 'h' || k === 'a') { all(k, x); carrots(0, x + 8, 3); }
    else if (k === 'c') { out.push({ k: 'c', x, lane: 0 }, { k: 'c', x, lane: 1 }); carrots(-1, x + 6, 3); }
    else if (k === 'p') { out.push({ k: 'p', x, lane: 0 }, { k: 'p', x, lane: 1 }); carrots(-1, x + 6, 3); }
    x += 26;
  }
  // 每一排的樣子（同一排不會同時有「跳」的欄架和「蹲」的拱門）
  const T = [['h', 0.2, (f, o) => all('h', x)], ['a', 0.18, () => all('a', x)], ['c', 0.22, (f, o) => o.forEach((lane) => out.push({ k: 'c', x, lane }))],
    ['ch', 0.14, (f, o) => { out.push({ k: 'c', x, lane: o[0] }, { k: 'h', x, lane: o[1] }, { k: 'h', x, lane: f }); }],
    ['ca', 0.12, (f, o) => { out.push({ k: 'c', x, lane: o[0] }, { k: 'a', x, lane: o[1] }, { k: 'a', x, lane: f }); }],
    ['hp', 0.14, (f, o) => o.forEach((lane) => out.push({ k: r() < 0.6 ? 'p' : 'h', x, lane }))],
    ['ha', 0.1, (f, o) => { const k = r() < 0.5 ? 'h' : 'a'; o.forEach((lane) => out.push({ k, x, lane })); }]]
    .filter(([need]) => [...need].every((c) => K.includes(c)));
  const sum = T.reduce((a, t) => a + t[1], 0);
  while (x < L - 18) {
    const free = pick([-1, 0, 1]), others = [-1, 0, 1].filter((l) => l !== free);
    let u = r() * sum; const t = T.find((tt) => (u -= tt[1]) < 0) ?? T[0];
    t[2](free, others);
    if (K.includes('p') && r() < map.puddles) out.push({ k: 'p', x: x + 11, lane: pick([-1, 0, 1]) });
    if (r() < (map.carrots ?? 0.7)) carrots(free, x + 6, 2 + Math.floor(r() * 3));
    else if (K.includes('b') && r() < (map.boosts ?? 0.5)) out.push({ k: 'b', x: x + 9, lane: free });
    x += (map.gap ?? 24) + r() * 5 - (x / L) * 3;
  }
  // 每關至少一根金胡蘿蔔（三星條件要拿到）
  if (!out.some((o) => o.k === 'g')) { const c = out.filter((o) => o.k === 'k'); if (c.length) c[Math.floor(c.length / 2)].k = 'g'; }
  return out.sort((a, b) => a.x - b.x);
}
