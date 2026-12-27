// 關卡對照：遊戲裡的哪一關＝課本哪個年級、學期、單元（康軒 115 學年）。
// 只給老師、家長後台用；學生畫面不寫科目、年級。對照只存這一份，加新關卡在這裡補一列。
// id：過關紀錄的代號（supabase/park_levels.sql 回傳的同一套）
//   開拓者 pro、ch1…ch7、end、village、town、sky、isles、post
//   祕境島 a-<關卡>　實驗室實驗 x-<工具>、書 b-<書>
// sem：1 上、2 下、null 學期還沒確認（兩個學期都列）
const L = (subject, grade, sem, unit, game, name, id) => ({ subject, grade, sem, unit, game, name, id });
const soc = (g, s, unit, name, id) => L('社會', g, s, unit, 'island', name, id);
const isle = (g, s, unit, name, id) => L('自然', g, s, unit, 'animal', name, id);
const lab = (g, s, unit, name, id) => L('自然', g, s, unit, 'lab', name, id);

export const GAMES = { island: '島嶼開拓者', animal: '時光祕境島', lab: '時光實驗室' };
export const GAME_FACILITY = { island: 'island_pioneer', animal: 'science_warrior', lab: 'time_lab' };

export const LEVELS = [
  soc(5, 1, '臺灣我的家、自然環境', '序章 認識臺灣', 'pro'),
  soc(5, 1, '社會規範與法律', '現在篇 規則小鎮', 'town'),
  soc(5, 1, '臺灣的離島', '現在篇 離島巡航', 'isles'),
  soc(5, 1, '臺灣與世界', '現在篇 天空港', 'sky'),
  soc(5, 1, '自然環境與生活', '現在篇 漁村', 'village'),
  soc(5, 1, '史前文化', '第一章 島嶼的第一道火光', 'ch1'),
  soc(5, 1, '臺灣的原住民族', '第二章 山林與部落', 'ch2'),
  soc(5, 1, '大航海時代', '第三章 大航海時代', 'ch3'),
  soc(5, 1, '鄭氏時期', '第四章 東寧屯田', 'ch4'),
  soc(5, 1, '臺灣的觀光與保育', '現在篇 景點明信片', 'post'),
  soc(5, 2, '清帝國時期', '第五章 八堡圳', 'ch5'),
  soc(5, 2, '開港通商', '第六章 開港與鐵路', 'ch6'),
  soc(5, 2, '日治時期', '第七章 縱貫與大圳', 'ch7'),
  soc(6, 1, '戰後臺灣', '終章 今天的島嶼', 'end'),

  isle(4, 1, '水生生物與環境', '池塘', 'a-pond'),
  lab(4, 1, '有趣的聲光現象', '鏡子反射', 'x-mirror'),
  lab(4, 1, '好玩的電路', '電路工作台', 'x-circuit'),
  lab(4, 2, '水的移動', '水的移動', 'x-tank'),
  lab(4, 2, '白天和夜晚的天空', '月亮的變化', 'x-moon'),
  lab(4, 2, '昆蟲大解密', '昆蟲的一生', 'x-bugcase'),

  isle(5, 1, '動物世界', '森林', 'a-forest'),
  isle(5, 1, '動物世界', '螞蟻地下城', 'a-nest'),
  lab(5, 1, '動物世界', '書：動物本領圖鑑', 'b-animal'),
  isle(5, 1, '探索聲光世界', '劇場小鎮', 'a-town'),
  isle(5, 1, '探索聲光世界', '光的魔術舞台', 'a-stage'),
  lab(5, 1, '探索聲光世界', '水霧彩虹', 'x-spray'),
  lab(5, 1, '探索聲光世界', '書：聲音與光之書', 'b-sound'),
  isle(5, 1, '燃燒與生鏽', '海港工坊', 'a-harbor'),
  isle(5, 1, '燃燒與生鏽', '海港燈塔', 'a-beacon'),
  lab(5, 1, '燃燒與生鏽', '書：火與鐵之書', 'b-fire'),
  isle(5, 1, '神祕的天空', '山頂天文台', 'a-sky'),
  isle(5, 1, '神祕的天空', '星空航行', 'a-stars'),
  lab(5, 1, '神祕的天空', '書：天空觀測書', 'b-sky'),
  isle(5, 1, '整學期綜合', '終章 暴風雨夜', 'a-storm'),
  isle(5, 2, '熱的作用', '火山島 冷掉的溫泉', 'a-spring'),
  isle(5, 2, '熱的作用', '火山島 蒸氣小屋', 'a-steam'),
  lab(5, null, '水溶液', '糖去哪了', 'x-sugar'),
  lab(5, null, '水溶液', '紫色高麗菜汁', 'x-cabbage'),
];

// 台灣時間 8 月到隔年 1 月算上學期
export function semesterOf(date = new Date()) {
  const m = new Date(date.getTime() + 8 * 3600e3).getUTCMonth() + 1;
  return m >= 8 || m === 1 ? 1 : 2;
}
export const gradeName = (g) => ({ 4: '四', 5: '五', 6: '六' }[g] ?? g);
export const termName = (l) => `${gradeName(l.grade)}${l.sem === 1 ? '上' : l.sem === 2 ? '下' : '年級（學期待確認）'}`;

// 篩選後照「科目 → 單元」分組；grade/sem/subject 給 null＝全部
export function pickUnits({ grade = null, sem = null, subject = null } = {}) {
  const out = [];
  const seen = new Map();
  for (const l of LEVELS) {
    if (grade && l.grade !== grade) continue;
    if (sem && l.sem && l.sem !== sem) continue;
    if (subject && l.subject !== subject) continue;
    const key = [l.subject, l.grade, l.sem, l.unit].join('|');
    let u = seen.get(key);
    if (!u) { u = { subject: l.subject, grade: l.grade, sem: l.sem, unit: l.unit, levels: [] }; seen.set(key, u); out.push(u); }
    u.levels.push(l);
  }
  const rank = (u) => (u.subject === '社會' ? 0 : 1) * 1000 + u.grade * 10 + (u.sem ?? 3);
  return out.sort((a, b) => rank(a) - rank(b));
}
export function kidState(kid, id) {
  return kid.done.includes(id) ? 'done' : kid.played.includes(id) ? 'played' : 'new';
}
