// 畫面特效強度：標準／輕柔（2026-12-17 Chuck 照「打擊感評估」建議，doc https://claude.ai/artifact/Ec1sXE8bebgLdysmVGCRvp ）
// 全樂園共用：寵物運動會、雪橇峰（還有之後的寵物島小遊戲、開拓者、祕境島、實驗室）都從這裡拿「可以震多大、閃多亮」。
// 守護異世界那邊是 src/core/fx.ts，讀同一個 localStorage（park:fx），在樂園齒輪或守護「我的設定」改都一樣。
//
// 對孩子的安全上限（寫死在這裡，遊戲自己想加大也會被夾住）：
//   全畫面閃光 ≤ 0.3、每秒最多 3 次（光敏指引）；畫面震 ≤ 6px（手機直拿畫面小再縮）、≤ 0.25 秒；
//   慢動作只給最後一擊／過關，≤ 0.6 秒；頓幀 ≤ 0.08 秒。答錯不加料由各遊戲自己守。
// 輕柔：關掉畫面震、全畫面閃、慢動作、手機震動，粒子減半；頓幀、敵人身上的閃白、音效照留（教室電腦常開「減少動態效果」，不能變成完全沒手感）。
// 沒選過：照裝置的「減少動態效果」；開場 3 秒量到每格超過 25 毫秒（低階手機）就這次先用輕柔，不記下來。
const KEY = 'park:fx';
export const LIMIT = { flash: 0.3, flashPerSec: 3, shakePx: 6, shakeSec: 0.25, slowSec: 0.6, stopSec: 0.08 };

let auto = null;     // 這次量到太卡：'calm'
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/** 孩子自己選過的：'full'｜'calm'｜null（沒選過） */
export function pref() {
  try { const v = localStorage.getItem(KEY); return v === 'full' || v === 'calm' ? v : null; } catch { return null; }
}
/** 現在用哪一種 */
export function mode() { return pref() ?? auto ?? (reduced() ? 'calm' : 'full'); }
export const calm = () => mode() === 'calm';
export function setMode(m) {
  try { localStorage.setItem(KEY, m); } catch { /* 無痕：只管這次 */ }
  auto = null;
  dispatchEvent(new CustomEvent('park:fx', { detail: m }));
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** 畫面震的幅度（px）：輕柔＝0；畫面越窄震越小 */
export function shake(px, w = innerWidth) {
  if (calm()) return 0;
  return Math.min(LIMIT.shakePx, px) * clamp(w / 900, 0.5, 1);
}
/** 畫面震最多幾秒 */
export const shakeSec = (s) => (calm() ? 0 : Math.min(LIMIT.shakeSec, s));
/** 震動幅度每秒剩多少（指數衰減用）：0.25 秒從最大降到看不出來 */
export const SHAKE_DECAY = 1e-5;

let flashes = [];
/** 全畫面閃光：回傳可以用的透明度（0＝這次不閃） */
export function flash(alpha) {
  if (calm()) return 0;
  const now = performance.now();
  flashes = flashes.filter((t) => now - t < 1000);
  if (flashes.length >= LIMIT.flashPerSec) return 0;
  flashes.push(now);
  return Math.min(LIMIT.flash, alpha);
}
/** 慢動作秒數（輕柔＝0） */
export const slow = (s) => (calm() ? 0 : Math.min(LIMIT.slowSec, s));
/** 頓幀秒數（輕柔也留） */
export const stop = (s) => Math.min(LIMIT.stopSec, s);
/** 粒子數 */
export const parts = (n) => (calm() ? Math.ceil(n / 2) : n);
/** 手機震動（iPhone 本來就沒有） */
export function buzz(p) {
  if (calm()) return;
  try { navigator.vibrate?.(p); } catch { /* 不支援 */ }
}

/**
 * 量開場順不順：遊戲每格呼叫一次 tick(真實秒數)。
 * 跳過頭 0.5 秒（剛載圖一定卡），接著 3 秒平均每格超過 25 毫秒，又沒自己選過，就這次改輕柔。
 */
export function meter() {
  let t = 0, n = 0, done = false;
  return (dt) => {
    if (done) return;
    t += dt;
    if (t < 0.5) return;
    n++;
    if (t >= 3.5) {
      done = true;
      if ((t - 0.5) / n > 0.025 && !pref() && !auto) {
        auto = 'calm';
        dispatchEvent(new CustomEvent('park:fx', { detail: 'calm' }));
      }
    }
  };
}
