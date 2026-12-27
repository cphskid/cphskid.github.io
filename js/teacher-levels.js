// 後台「關卡對照」分頁（2026-12-27）：課本單元 → 遊戲裡的哪一關 → 班上（或自己孩子）過了沒。
// 對照表在 js/level-map.js，過關紀錄由 supabase/park_levels.sql 讀現有進度。只能看、不鎖關。
import { GAMES, GAME_FACILITY, pickUnits, semesterOf, kidState, gradeName, termName } from './level-map.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STATE = { done: '✓ 過關了', played: '玩到一半', new: '還沒玩' };
// 換班、換孩子時篩選照舊；年級沒選過就照孩子的年級
const filter = { grade: null, sem: semesterOf(), subject: null };
let kidId = null;

const seg = (label, key, opts, cur) => `<div class="lv-seg" role="group" aria-label="${label}"><span>${label}</span>${opts.map(([v, t]) =>
  `<button type="button" data-${key}="${v ?? ''}" class="${v === cur ? 'on' : ''}" aria-pressed="${v === cur}">${esc(t)}</button>`).join('')}</div>`;

function defaultGrade(kids, cls) {
  const count = {};
  kids.forEach((k) => { if (k.grade) count[k.grade] = (count[k.grade] ?? 0) + 1; });
  const g = Number(Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? cls.grade ?? 5);
  return Math.min(6, Math.max(4, g));
}

// box＝畫在哪裡；cls＝班級；kids＝park_level_progress 回來的孩子；detail(code)＝那個遊戲老師細節頁的網址（沒有就 null）
export function paintLevels(box, { cls, kids, detail, dlg }) {
  if (!kids.length) {
    box.innerHTML = `<div class="empty"><img src="img/admin/tick-empty.webp" alt=""><p>這個班還沒有孩子。孩子加入後，這裡會看到每一關過了沒。</p></div>`;
    return;
  }
  const home = cls.kind === 'home';
  if (!kids.some((k) => k.id === kidId)) kidId = kids[0].id;
  const kid = home ? kids.find((k) => k.id === kidId) : null;
  const grade = filter.grade === 0 ? null : filter.grade ?? defaultGrade(kid ? [kid] : kids, cls);
  const units = pickUnits({ grade, sem: filter.sem || null, subject: filter.subject });

  const progress = (l) => {
    if (kid) { const s = kidState(kid, l.id); return `<span class="lv-state ${s}">${STATE[s]}</span>`; }
    const n = kids.filter((k) => kidState(k, l.id) === 'done').length;
    return `<button type="button" class="lv-count" data-who="${l.id}" aria-label="${esc(l.name)}：${n} 人過關，看是哪幾個孩子">
      <i><u style="width:${Math.round((n * 100) / kids.length)}%"></u></i><span>${n}/${kids.length} 人過關</span></button>`;
  };
  const name = (l) => {
    const url = detail(GAME_FACILITY[l.game]);
    return url ? `<a href="${esc(url)}" title="打開這個遊戲的細節頁">${esc(l.name)}</a>` : esc(l.name);
  };
  const unitHtml = (u) => `<article class="lv-unit">
    <header><b>${esc(u.unit)}</b><span class="chip">${esc(u.subject)}・${esc(termName(u))}</span></header>
    <ul>${u.levels.map((l) => `<li><span class="lv-name">${name(l)}<small>${GAMES[l.game]}</small></span>${progress(l)}</li>`).join('')}</ul></article>`;

  box.innerHTML = `
    ${home && kids.length > 1 ? seg('孩子', 'kid', kids.map((k) => [k.id, k.nickname]), kidId) : ''}
    <div class="lv-segs">
      ${seg('年級', 'grade', [[4, '四'], [5, '五'], [6, '六'], [0, '全部']], grade ?? 0)}
      ${seg('學期', 'sem', [[1, '上'], [2, '下'], [0, '全部']], filter.sem)}
      ${seg('科目', 'subject', [[null, '全部'], ['社會', '社會'], ['自然', '自然']], filter.subject)}
    </div>
    ${kid ? `<p class="lv-sum"><b>${esc(kid.nickname)}</b>：下面 ${units.reduce((n, u) => n + u.levels.length, 0)} 關，過了 ${units.reduce((n, u) => n + u.levels.filter((l) => kidState(kid, l.id) === 'done').length, 0)} 關。</p>` : ''}
    ${units.length ? units.map(unitHtml).join('') : `<div class="empty small"><img src="img/admin/tick-empty.webp" alt=""><p>${grade ? `${gradeName(grade)}年級` : ''}這個範圍遊戲裡還沒有關卡，換個年級或學期看看。</p></div>`}
    <p class="tip">英文（守護異世界）照單字難度分章，不對課本單元。單元照康軒版排，翰林、南一的順序不太一樣。</p>`;

  const again = () => paintLevels(box, { cls, kids, detail, dlg });
  $$('[data-kid]', box).forEach((b) => { b.onclick = () => { kidId = b.dataset.kid; filter.grade = null; again(); }; });
  $$('[data-grade]', box).forEach((b) => { b.onclick = () => { filter.grade = Number(b.dataset.grade); again(); }; });
  $$('[data-sem]', box).forEach((b) => { b.onclick = () => { filter.sem = Number(b.dataset.sem); again(); }; });
  $$('[data-subject]', box).forEach((b) => { b.onclick = () => { filter.subject = b.dataset.subject || null; again(); }; });
  $$('[data-who]', box).forEach((b) => {
    b.onclick = () => {
      const l = units.flatMap((u) => u.levels).find((x) => x.id === b.dataset.who);
      const group = (s) => {
        const list = kids.filter((k) => kidState(k, l.id) === s);
        return list.length ? `<h4>${STATE[s]}（${list.length}）</h4><p class="chips">${list.map((k) => `<span class="chip">${esc(k.nickname)}</span>`).join('')}</p>` : '';
      };
      dlg.innerHTML = `<form method="dialog" class="dlg"><h3>${esc(l.name)}</h3>${['done', 'played', 'new'].map(group).join('')}
        <div class="row end"><button class="btn">知道了</button></div></form>`;
      dlg.showModal();
    };
  });
}
