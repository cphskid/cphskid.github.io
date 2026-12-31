// 樂園的音效與音樂。檔名就是全站統一編號（樂園音效提示詞那份），放在 audio/，例如 audio/SE-01.mp3。
//
// 規則（照守護異世界的經驗）：音效小聲、自己可以關；音樂只放開場與樂園地圖，底下墊著海浪；
// 老師後台完全不放聲音（teacher.html 不載這支）。
// 瀏覽器要等使用者點過一次才肯出聲，第一次點畫面時才解鎖。

const url = (code) => `audio/${code}.mp3`;
const VOL = { se: 0.5, music: 0.3, amb: 0.25 };

// ---------- 開關（存在這台平板） ----------
// all 全開／sfx 只有音效／off 全關
const FLAG = 'park.audio.mode';
function readMode() {
  try { const v = localStorage.getItem(FLAG); return v === 'sfx' || v === 'off' ? v : 'all'; } catch { return 'all'; }
}
let mode = readMode();
export const getMode = () => mode;
export function setMode(m) {
  mode = m;
  try { localStorage.setItem(FLAG, m); } catch { /* 存不了就只管這次 */ }
  if (m !== 'all') stopLoop('music');
  if (m === 'off') stopLoop('amb');
  else resumeWanted();
}

// ---------- WebAudio ----------
let ctx = null;
const buffers = new Map(); // code → AudioBuffer | null（沒有這個檔）| Promise
function audio() {
  if (ctx) return ctx;
  const C = window.AudioContext ?? window.webkitAudioContext;
  if (!C) return null;
  try { ctx = new C(); } catch { return null; }
  return ctx;
}
// iPad／iPhone 的 Safari 只認 touchend、click 這類「放開手指」的點擊，pointerdown 不算；
// 所以每種點擊都聽，一直試到真的出聲為止，不是只試第一下。
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
function unlock() {
  const a = audio();
  if (!a) return done();
  try { // iOS 老規矩：在點擊裡先播一個無聲的音
    const s = a.createBufferSource();
    s.buffer = a.createBuffer(1, 1, 22050);
    s.connect(a.destination);
    s.start(0);
  } catch { /* 播不了就算了 */ }
  if (a.state === 'running') { resumeWanted(); return done(); }
  a.resume().then(() => { if (a.state === 'running') { resumeWanted(); done(); } }).catch(() => {});
}
function done() { GESTURES.forEach((e) => removeEventListener(e, unlock, true)); }
GESTURES.forEach((e) => addEventListener(e, unlock, true));
// iPhone 側邊靜音鍵打開時，網頁聲音預設會被吃掉；宣告成「播放」就照樣出聲（要安靜用左下角喇叭）
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* 舊版沒有 */ }

function load(code) {
  const have = buffers.get(code);
  if (have !== undefined) return Promise.resolve(have);
  const a = audio();
  if (!a) return Promise.resolve(null);
  const p = fetch(url(code))
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((b) => (b ? a.decodeAudioData(b) : null))
    .catch(() => null)
    .then((buf) => { buffers.set(code, buf); return buf; });
  buffers.set(code, p);
  return p;
}
export function preload(codes) { codes.forEach((c) => load(c)); }

function out(gain) {
  const a = audio();
  if (!a) return null;
  const g = a.createGain();
  g.gain.value = gain;
  g.connect(a.destination);
  return g;
}

// ---------- 音效 ----------
export function sfx(code, gain = 1) {
  if (mode === 'off') return;
  const a = audio();
  if (!a || a.state !== 'running') return;
  load(code).then((buf) => {
    if (!buf || mode === 'off') return;
    const g = out(VOL.se * gain);
    if (!g) return;
    const s = a.createBufferSource();
    s.buffer = buf;
    s.connect(g);
    s.start();
  });
}

// ---------- 循環：音樂與環境音，換畫面時呼叫一次就好，同一首不會重來 ----------
const wanted = { music: null, amb: null };
const playing = { music: null, amb: null };
const allowed = (lane) => (lane === 'music' ? mode === 'all' : mode !== 'off');
function want(lane, code) {
  wanted[lane] = code;
  if (playing[lane]?.code === code) return;
  stopLoop(lane);
  if (code) startLoop(lane, code);
}
// 樂園大廳的音樂可以自己挑（2026-11-19，問題回報 #65 Emily）：呼叫 music('MU-01') 時換成選好的那首
export const TRACKS = [
  { code: 'MU-01', name: '樂園進行曲' },
  { code: 'MU-52', name: '浮空島出發' },
  { code: 'MU-53', name: '寵物島午後' },
  { code: 'MU-54', name: '時光大冒險' },
  { code: 'MU-55', name: '熱帶小島' },
  { code: 'MU-56', name: '星空晚安曲' },
];
// 活動限定的歌（聖誕 11/25～12/31）：park.js 讀到活動開著就叫 setSeason('xmas')，活動期間沒自己挑過的人先聽聖誕歌
const SEASON = { xmas: [{ code: 'MU-57', name: '🎄 雪花聖誕村', xmas: true }, { code: 'MU-58', name: '🛷 雪橇鈴鐺', xmas: true }],
                 cny: [{ code: 'MU-59', name: '🏮 時光廟會', xmas: true }, { code: 'MU-60', name: '🐲 年獸峰', xmas: true }] };   // 2027 過年活動 1/21～2/20
let season = null;
export const tracks = () => [...(SEASON[season] ?? []), ...TRACKS];
const TRACK_KEY = 'park.audio.track';
const saved = (() => { try { return localStorage.getItem(TRACK_KEY); } catch { return null; } })();
let picked = saved;            // 自己挑過的那首（可能是活動歌，活動結束就不算）
const pick = () => (tracks().some((t) => t.code === picked) ? picked : SEASON[season]?.[0]?.code ?? 'MU-01');
let track = pick();
export const getTrack = () => track;
const lobby = (code) => (code === 'MU-01' ? track : code);
export const music = (code) => want('music', lobby(code));
// 現在要放的那首（滑雪橇放自己的歌，關掉再換回來）
export const nowMusic = () => wanted.music;
function retrack() {
  const was = track, wasLobby = wanted.music === was;
  track = pick();
  if (wasLobby && track !== was) want('music', track);
}
export function setSeason(s) {
  if ((s ?? null) === season) return;
  season = s ?? null;
  retrack();
}
export function setTrack(code) {
  if (!tracks().some((t) => t.code === code)) return;
  picked = code;
  try { localStorage.setItem(TRACK_KEY, code); } catch { /* 存不了就只管這次 */ }
  retrack();
}
export const ambience = (code) => want('amb', code);

async function startLoop(lane, code) {
  const a = audio();
  if (!a || a.state !== 'running' || !allowed(lane)) return;
  const buf = await load(code);
  if (!buf || wanted[lane] !== code || playing[lane] || !allowed(lane)) return;
  const g = out(0);
  if (!g) return;
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(g);
  src.start();
  g.gain.linearRampToValueAtTime(lane === 'music' ? VOL.music : VOL.amb, a.currentTime + 1.2);
  playing[lane] = { code, src, gain: g };
}
function stopLoop(lane) {
  const p = playing[lane];
  if (!p) return;
  playing[lane] = null;
  const a = audio();
  const t = a.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setValueAtTime(p.gain.gain.value, t);
  p.gain.gain.linearRampToValueAtTime(0, t + 0.6);
  p.src.stop(t + 0.7);
  // 一首音樂解開約 17MB（96 秒），換歌就放掉舊的，不要一直留在記憶體（iPhone 寵物島閃退）
  if (lane === 'music') buffers.delete(p.code);
}
function resumeWanted() {
  for (const lane of ['music', 'amb']) if (wanted[lane] && !playing[lane]) startLoop(lane, wanted[lane]);
}
// 切到別的分頁就停，回來再接著放
document.addEventListener('visibilitychange', () => {
  const a = ctx;
  if (!a) return;
  if (document.hidden) a.suspend();
  else a.resume().then(resumeWanted, () => {}).then(() => {
    if (a.state !== 'running') GESTURES.forEach((e) => addEventListener(e, unlock, true)); // 沒接回來就等下一次點擊
  });
});
