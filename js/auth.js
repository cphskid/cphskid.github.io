// 樂園的帳號：跟守護異世界共用同一個 Supabase、同一套帳號。
//
// 因為樂園（/）跟遊戲（/gaming_english_practice/）在同一個網址底下，
// supabase-js 把登入狀態存在同一個 localStorage 的同一把鑰匙（sb-<專案>-auth-token），
// 所以在樂園登入一次，進遊戲就已經是登入的；在任何一邊登出，兩邊一起登出。
//
// 學生：裝置先匿名登入，再用帳號密碼把這台裝置綁到學生身上（register_student / login_student，
//       不收 email、不寄信）。老師／家長：email＋密碼（register_teacher 直接開好，不寄確認信）。
// 這些函式都是守護異世界 schema.sql 裡已經驗證過的；樂園另外加的只有 park_ 開頭的幾支（supabase/park_accounts.sql）。

const IS_DEV = /^\/dev(\/|$)/.test(location.pathname);

// 只放公開的 publishable key（安全靠資料庫的 RLS，不是靠藏金鑰）。絕對不要放 sb_secret_。
const PROJECTS = {
  // 測試庫「English game test dev area」，跟守護異世界的測試站同一個
  dev:  { url: 'https://dshggoumgqzpmzrpedyl.supabase.co', key: 'sb_publishable_l5msdhfjw1YYogWZ85K6VA_yZGDm2cV' },
  // 正式庫，跟守護異世界的正式站同一個。發布前要先在正式庫跑 supabase/park_accounts.sql
  prod: { url: 'https://bxrppdsbhuhjluprohkf.supabase.co', key: 'sb_publishable_a99TJ4CiEW14ToPcoyn4KQ_NdoqXg2A' },
};
const P = IS_DEV ? PROJECTS.dev : PROJECTS.prod;

// supabase.js 是 vendor 進來的 UMD 版（js/vendor/supabase.js），載入失敗就整個帳號功能關掉，地圖照常
const lib = globalThis.supabase;
export const db = lib ? lib.createClient(P.url, P.key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

// 錯誤訊息：資料庫函式丟出來的已經是小朋友看得懂的中文，其他的翻成白話
function nice(error) {
  const m = String(error?.message ?? error ?? '');
  if (/anonymous sign-ins are disabled/i.test(m)) return '學生登入暫時不能用（後台沒開匿名登入），請告訴老師';
  if (/invalid login credentials/i.test(m)) return 'email 或密碼不對';
  if (/failed to fetch|network/i.test(m)) return '連不上網路，檢查一下網路再試一次';
  if (/rate limit|too many/i.test(m)) return '同時登入的人太多了，等一下再試';
  return m || '發生錯誤，請再試一次';
}
function check(error) { if (error) throw new Error(nice(error)); }

async function session() {
  if (!db) return null;
  const { data } = await db.auth.getSession();
  return data.session;
}

// 學生的動作一定要先有一個匿名身分。如果這台裝置現在登入的是老師，先登出老師。
async function ensureStudentSession() {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const s = await session();
  if (s && s.user.is_anonymous) return;
  if (s) await db.auth.signOut();
  const { error } = await db.auth.signInAnonymously();
  check(error);
}

// ---------- 我是誰 ----------
// 回傳 { kind: 'guest' | 'student' | 'staff', ... }，欄位見 park_accounts.sql 的 park_me()。
// 測試庫還沒跑 park_accounts.sql 時，退回用守護異世界原本就有的函式湊出同樣的形狀。
export async function me() {
  const s = await session();
  if (!s) return { kind: 'guest' };
  const { data, error } = await db.rpc('park_me');
  if (!error) return data;
  if (error.code !== 'PGRST202') return { kind: 'guest' };
  return legacyMe(s);
}
async function legacyMe(s) {
  if (!s.user.is_anonymous) {
    const { data } = await db.from('teachers').select('display_name, is_admin, active').eq('user_id', s.user.id).maybeSingle();
    if (!data) return { kind: 'guest' };
    const { data: has } = await db.rpc('has_admin');
    return { kind: 'staff', email: s.user.email, ...data, has_admin: !!has, legacy: true };
  }
  const { data: id } = await db.rpc('current_student_id');
  if (!id) return { kind: 'guest' };
  const { data: st } = await db.from('students').select('id, nickname, class_code').eq('id', id).maybeSingle();
  if (!st) return { kind: 'guest' };
  let classes = [];
  if (st.class_code) {
    const { data: c } = await db.from('classes').select('code, name').eq('code', st.class_code).maybeSingle();
    classes = [{ code: st.class_code, name: c?.name ?? '', owner_name: '', primary: true }];
  }
  return { kind: 'student', id: st.id, login_id: '', nickname: st.nickname, primary_class: st.class_code, classes, legacy: true };
}

// ---------- 學生 ----------
export async function studentLogin(loginId, password) {
  await ensureStudentSession();
  const { data, error } = await db.rpc('login_student', { p_login_id: loginId.trim().toLowerCase(), p_password: password });
  check(error);
  const row = data?.[0];
  if (!row) throw new Error('登入失敗，伺服器沒有回應');
  if (row.error) throw new Error(row.error);
}
export async function studentRegister(loginId, password, nickname, classCode) {
  await ensureStudentSession();
  const { error } = await db.rpc('register_student', {
    p_login_id: loginId.trim().toLowerCase(), p_password: password,
    p_nickname: nickname.trim(), p_class_code: classCode.trim().toUpperCase(),
  });
  check(error);
  await noteSignup();
}
export async function joinClass(code) {
  const { data, error } = await db.rpc('park_join_class', { p_class_code: code.trim().toUpperCase() });
  if (error?.code === 'PGRST202') throw new Error('加入多個班的功能還沒裝到資料庫，請告訴管理員');
  check(error);
  return data;
}
export async function leaveClass(code) {
  const { error } = await db.rpc('park_leave_class', { p_class_code: code });
  check(error);
}
export async function setPrimaryClass(code) {
  const { data, error } = await db.rpc('park_set_primary_class', { p_class_code: code });
  if (error?.code === 'PGRST202') throw new Error('換主要班級的功能還沒裝到資料庫，請告訴管理員');
  check(error);
  return data;
}
export async function setNickname(nick) {
  const { data, error } = await db.rpc('student_set_nickname', { p_nickname: nick.trim() });
  check(error);
  return data;
}
export async function setPassword(oldPw, newPw) {
  const { error } = await db.rpc('student_set_password', { p_old: oldPw, p_new: newPw });
  check(error);
}

// ---------- 老師／家長／管理員 ----------
export async function staffLogin(email, password) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const s = await session();
  if (s) await db.auth.signOut();
  const { error } = await db.auth.signInWithPassword({ email: email.trim(), password });
  check(error);
  // 系統全空時，第一個登入的人會在這裡變成管理員（claim_teacher 的規則）；已經是老師就什麼都不做
  await db.rpc('claim_teacher', { p_display_name: null });
  const who = await me();
  if (who.kind !== 'staff') {
    await db.auth.signOut();
    throw new Error('這個 email 還沒有開班帳號，請按「第一次使用」建立');
  }
  if (who.active === false) {
    await db.auth.signOut();
    throw new Error('這個帳號已經被管理員停用了');
  }
  return who;
}
// 不走 auth.signUp（會寄確認信，寄信額度一小時只有兩封）：register_teacher 直接開好帳號，再登入。
// register_teacher 用匿名身分數「同一台裝置開了幾個帳號」，所以要先有身分。
export async function staffSignUp(email, password, name, adult, role = null) {
  await ensureStudentSession();
  const { error } = await db.rpc('register_teacher', {
    p_email: email.trim(), p_password: password, p_display_name: name.trim(), p_adult: adult,
  });
  check(error);
  const r = await staffLogin(email, password);
  if (role) await db.rpc('park_set_staff_role', { p_role: role });   // 資料庫還沒裝這個函式也不影響註冊
  await noteSignup();
  return r;
}
// 開班帳號的身分（老師／家長）：null＝還沒選過
export async function staffRole() {
  const { data, error } = await db.rpc('park_my_role');
  return error ? null : data;
}
export async function setStaffRole(role) {
  const { error } = await db.rpc('park_set_staff_role', { p_role: role });
  check(error);
}
export async function claimFirstAdmin() {
  const { error } = await db.rpc('claim_first_admin');
  check(error);
}

export async function logout() {
  if (db) await db.auth.signOut();
}

// ---------- 設施狀態（地圖用，沒登入也可以叫） ----------
// 回傳 Map(code → {status, grade_min, grade_max, url, url_dev, mine})；資料庫還沒裝 P2 或連不上就回 null，地圖照 park.json。
export async function facilityStatus() {
  if (!db) return null;
  try {
    const { data, error } = await db.rpc('park_facility_list');
    if (error || !Array.isArray(data)) return null;
    return new Map(data.map((f) => [f.code, f]));
  } catch { return null; }
}

// ---------- 教師入口（P2，supabase/park_teacher.sql） ----------
// 每一支都是「呼叫資料庫函式、錯誤翻成白話」。權限一律由資料庫擋。
async function call(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('後台的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_teacher.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const teacher = {
  classes:        () => call('park_teacher_classes'),
  createClass:    (name, grade, kind) => call('park_create_class', { p_name: name, p_grade: grade, p_kind: kind }),
  saveClass:      (code, name, grade, kind) => call('park_save_class', { p_code: code, p_name: name, p_grade: grade, p_kind: kind }),
  setFacilities:  (code, list) => call('park_set_class_facilities', { p_code: code, p_facilities: list }),
  overview:       (code) => call('park_class_overview', { p_code: code }),
  levels:         (code) => call('park_level_progress', { p_code: code }),   // supabase/park_levels.sql
  setOpen:        (code, open) => call('class_set_open', { p_code: code, p_open: open }),
  regenerateCode: (code) => call('class_regenerate_code', { p_code: code }),
  resetPassword:  (id, pw) => call('park_reset_password', { p_student: id, p_password: pw }),
  setNickname:    (id, nick) => call('park_set_student_nickname', { p_student: id, p_nickname: nick }),
  removeStudent:  (code, id) => call('park_remove_from_class', { p_code: code, p_student: id }),
  guardianClasses: (id) => call('park_guardian_classes', { p_student: id }),
  setPrimary:     (code, id) => call('park_teacher_set_primary', { p_code: code, p_student: id }),
  setGrade:       (id, grade) => call('park_set_student_grade', { p_student: id, p_grade: grade }),
  facilities:     () => call('park_facility_list'),
  // 遊玩紀錄（park_playlog.sql）：全班每個人最後在玩什麼、一位學生的時間軸
  lastPlay:       (code) => call('park_class_last_play', { p_code: code }),
  activity:       (id, days = 30) => call('park_student_activity', { p_student: id, p_days: days }),
  days:           (code, days = 7) => call('park_class_days', { p_code: code, p_days: days }),   // 遊玩紀錄分頁：全班每人每天
  daysPage:       (code, days, q, who, page) => call('park_class_days_page', { p_code: code, p_days: days, p_q: q ?? '', p_who: who ?? 'came', p_page: page ?? 0, p_size: 30 }),   // 同上，可以找、篩、翻頁（park_console.sql）
};
export const admin = {
  facilities:     () => call('park_admin_facilities'),
  setFacility:    (code, status, gmin, gmax, trials) => call('park_admin_set_facility',
                    { p_code: code, p_status: status, p_grade_min: gmin, p_grade_max: gmax, p_trials: trials }),
  classes:        () => call('park_admin_classes'),
  setClassOwner:  (code, owner) => call('admin_set_class_owner', { p_code: code, p_owner: owner }),
  teachers:       () => call('admin_list_teachers'),
  setLimits:      (id, c, s) => call('admin_set_teacher_limits', { p_user: id, p_max_classes: c, p_max_students: s }),
  setActive:      (id, on) => call('admin_set_teacher_active', { p_user: id, p_active: on }),
  createTeacher:  (email, pw, name) => call('admin_create_teacher', { p_email: email, p_password: pw, p_display_name: name }),
  audit:          (n = 100) => call('park_admin_audit', { p_limit: n }),
  // 暱稱禁用字（守護異世界 schema.sql 的函式，P3 從英文管理員頁搬過來）
  bannedWords:    () => call('admin_list_banned_words'),
  addBannedWord:  (word, whole) => call('admin_add_banned_word', { p_word: word, p_whole: whole }),
  removeBannedWord: (word) => call('admin_remove_banned_word', { p_word: word }),
  flaggedNicknames: () => call('admin_flagged_nicknames'),
  guardians:      () => call('park_admin_guardians'),                       // 哪個孩子綁了哪個家長
  staffReset:     (id, days = 7) => call('park_admin_staff_reset', { p_user: id, p_days: days }),   // 寄「設定新密碼」連結（park_staff_reset.sql）
  activity:       (days = 7) => call('park_admin_activity', { p_days: days }),   // 全站動態
  insights:       (days = 14) => call('park_admin_insights', { p_days: days }),  // 要改善的地方
  lounge:         () => call('park_lounge_admin'),                          // 公共交誼廳這週的同伴圈
};
// 樂園公告（park_news.sql）：管理員四種方式都能發；老師只能寄信給自己的班
export const news = {
  list: () => call('park_news_list'),
  post: (v) => call('park_news_post', {
    p_kinds: v.kinds, p_title: v.title, p_body: v.body, p_ends_on: v.ends_on, p_banner: v.banner || null,
    p_link: v.link || null, p_zones: v.zones ?? [], p_classes: v.classes?.length ? v.classes : null,
    p_sign: v.sign || null, p_important: !!v.important, p_starts_on: v.starts_on || null,
    p_audience: v.audience?.length ? v.audience : ['student'] }),
  hide: (id) => call('park_news_hide', { p_id: id }),
  // 後台信箱（2026-10-31）：管理員寄給老師／家長的公告
  inbox: () => call('park_news_inbox'),
  inboxSeen: (id) => call('park_news_inbox_seen', { p_id: id }),
};
// 問題回報收件匣（守護異世界 schema.sql 的函式，P3 從英文管理員頁搬過來）。
// 管理員看全部、可以分類／回覆／刪除；老師只看得到自己班學生的回報（伺服器過濾），唯讀。
export const feedback = {
  list:   (status = null, hidden = false) => call('list_feedback', { p_status: status, p_hidden: hidden }),
  triage: (id, status) => call('triage_feedback', { p_id: id, p_status: status, p_note: '' }),
  reply:  (id, text) => call('reply_feedback', { p_id: id, p_reply: text }),
  hide:   (id, hidden) => call('hide_feedback', { p_id: id, p_hidden: hidden }),
  // 大人在後台送的建議（「？」→ 功能建議），和自己送過的、管理員的回覆
  submit: (kind, text, screen, ctx) => call('submit_feedback', { p_kind: kind, p_message: text, p_screen: screen, p_context: ctx }),
  mine:   () => call('my_feedback'),
  seen:   () => call('seen_my_feedback'),
};

// 許願池（park_wish.sql）：還沒開幕的設施，大家選「多想玩」。回傳 { counts:[四段票數], mine }
export const wish = {
  counts: (facility) => call('park_wish_counts', { p_facility: facility }),
  vote:   (facility, level) => call('park_wish', { p_facility: facility, p_level: level }),
};

// ---------- 樂園護照與頭像（P4，supabase/park_passport.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，畫面會說「護照還在準備中」，其他功能照常。
async function pcall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('護照的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_passport.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const passport = {
  myProfile:    () => pcall('park_my_profile'),
  book:         () => pcall('park_passport'),
  seen:         () => pcall('park_passport_seen'),
  setAvatar:    (avatar, frame) => pcall('park_set_avatar', { p_avatar: avatar, p_frame: frame }),
  classAvatars: (code) => pcall('park_class_avatars', { p_code: code }),
  // 成就勳章（2026-10-08）：代表勳章與展示櫃（'設施/章'）、名片、一班的代表勳章（排行榜用）
  setMedals:     (featured, showcase) => pcall('park_set_medals', { p_featured: featured, p_showcase: showcase }),
  card:          (student) => pcall('park_student_card', { p_student: student }),
  classFeatured: (code) => pcall('park_class_featured', { p_code: code }),
};

// ---------- 主島桌寵（一期，supabase/park_pet.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，地圖上就不出現桌寵，其他功能照常。
async function petcall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('桌寵的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_pet.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const pet = {
  me:            () => petcall('park_pet_me'),
  adopt:         (species, name) => petcall('park_pet_adopt', { p_species: species, p_name: name }),
  swap:          (id) => petcall('park_pet_swap', { p_pet: id }),
  rest:          (id, on) => petcall('park_pet_rest', { p_pet: id, p_rest: !!on }),   // 進出休息屋
  restAll:       (on) => petcall('park_pet_rest_all', { p_rest: !!on }),               // 大家都去休息／都出來（#154）
  feed:          (item) => petcall('park_pet_feed', { p_item: item }),
  pat:           () => petcall('park_pet_pat'),
  play:          (kind) => petcall('park_pet_play', { p_kind: kind }),
  rename:        (name, id) => petcall('park_pet_rename', { p_name: name, p_pet: id ?? null }),
  bowl:          () => petcall('park_pet_bowl_fill'),
  // 寵物島 C 期小遊戲（park_pet.sql 5b 段）
  fish:          (size) => petcall('park_pet_fish', { p_size: size }),
  water:         (tree, fert) => petcall('park_pet_water', { p_tree: tree, p_fert: !!fert }),
  bait:          () => petcall('park_pet_bait'),
  sell:          (item) => petcall('park_pet_sell', { p_item: item }),    // 食材攤收購小遊戲拿到的魚、果子、點心
  harvest:       (tree) => petcall('park_pet_harvest', { p_tree: tree }),
  bake:          (recipe, good, deco, top) => petcall('park_pet_bake', { p_recipe: recipe, p_good: !!good, p_deco: !!deco, p_top: top ?? null }),      // 飼料盆放一份時光飼料（park_pet.sql）
  classQuiet:    (code) => petcall('park_pet_class_quiet', { p_code: code }),
  setClassQuiet: (code, on) => petcall('park_pet_set_class_quiet', { p_code: code, p_quiet: on }),
  limit:         () => petcall('park_pet_limit_me'),                       // 今天寵物島還能玩多久（park_console.sql）
  classConfig:   (code) => petcall('park_class_config', { p_code: code }),
  setClassLimit: (code, min) => petcall('park_class_set_pet_limit', { p_code: code, p_min: min }),
};

// ---------- 寵物島裝扮、拜訪、今日精選（supabase/park_isle.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，寵物島退回只存在這台裝置、沒有拜訪。
async function icall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('寵物島的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_isle.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const isle = {
  me:       () => icall('park_isle_me'),
  seen:     () => icall('park_isle_seen'),
  fans:     () => icall('park_isle_fans'),     // 自己的島收到的圖示明細
  save:     (theme, name, layout, stored) => icall('park_isle_save', { p_theme: theme, p_name: name, p_layout: layout, p_stored: stored }),
  mates:    () => icall('park_isle_class'),
  matesPage: (q, page) => icall('park_isle_class_page', { p_q: q ?? '', p_page: page ?? 0 }),
  featured: () => icall('park_isle_featured_today'),
  explore:  (seed) => icall('park_isle_explore', { p_seed: seed ?? 0 }),
  view:     (id) => icall('park_isle_view', { p_student: id }),
  react:    (id, kind) => icall('park_isle_react', { p_student: id, p_kind: kind }),
  gift:     (id) => icall('park_isle_gift', { p_student: id }),      // 藍鵲叼禮物回來
  find:     (id) => icall('park_isle_find', { p_student: id }),      // 找到同學島上的枯葉蝶
};

// ---------- 時空旅人換裝（supabase/park_traveller.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，換裝間退回只存在這台裝置（js/traveller.js）。
async function tcall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('換裝的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_traveller.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const traveller = {
  me:     () => tcall('park_traveller_me'),
  create: (face, hair, set) => tcall('park_traveller_create', { p_face: face ?? '', p_hair: hair, p_set: set }),
  save:   (look) => tcall('park_traveller_save', { p_look: look }),
  classLooks: (code) => tcall('park_class_looks', { p_code: code }),
};

// ---------- 時光幣、每日任務、商店（supabase/park_coins.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，畫面就不顯示時光幣。
async function ccall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('時光幣的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_coins.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
export const coins = {
  me:        () => ccall('park_coins_me'),
  seen:      () => ccall('park_coins_seen'),
  claim:     (task) => ccall('park_daily_claim', { p_task: task }),
  shop:      () => ccall('park_shop'),
  buy:       (cat, code) => ccall('park_shop_buy', { p_cat: cat, p_code: code }),
  refunds:   () => ccall('park_shop_refunds'),
  refund:    (source) => ccall('park_shop_refund', { p_source: source }),
  furniture: () => ccall('park_my_furniture'),
  board:     (code, kind) => ccall('park_class_board', { p_code: code, p_kind: kind }),
  home:      () => ccall('park_app_home'),
};

// ---------- 聖誕活動：雪花結晶、降臨月曆、滑雪（supabase/park_snow.sql） ----------
export const snow = {
  me:      () => ccall('park_snow_me'),
  ski:     (got, dist) => ccall('park_snow_ski_done', { p_snow: got, p_dist: dist }),
  advent:  (day) => ccall('park_snow_advent_open', { p_day: day }),
  buy:     (code) => ccall('park_snow_buy', { p_code: code }),
  card:    () => ccall('park_snow_card_done'),   // 第一次寄聖誕卡送 5 片（只一次）
};

// ---------- 過年活動：紅包、戳戳樂、年獸峰、大花燈、年貨大街（supabase/park_cny.sql） ----------
export const cny = {
  me:   () => ccall('park_cny_me'),
  run:  (got, dist) => ccall('park_cny_run_done', { p_hb: got, p_dist: dist }),
  poke: (hole, pay = false) => ccall('park_cny_poke', { p_hole: hole, p_pay: pay }),
  buy:  (code) => ccall('park_cny_buy', { p_code: code }),
  giftPick: (ref) => ccall('park_cny_gift_pick', { p_ref: ref }),
};

// ---------- 共用活動排行榜（supabase/park_board.sql）：成績由各活動自己的「比完了」函式寫，這裡只讀 ----------
export const boards = {
  live: () => ccall('park_boards_live'),
  get:  (board, code, period = null) => ccall('park_board', { p_board: board, p_code: code, p_period: period }),
};

// ---------- 寵物運動會（supabase/park_sports.sql） ----------
export const sports = {
  me:     () => ccall('park_sports_me'),
  ghosts: (maps) => ccall('park_sports_ghosts', { p_maps: maps, p_n: 4 }),
  rival:  (id, maps) => ccall('park_sports_rival', { p_student: id, p_maps: maps }),   // 排行榜上按「挑戰」
  done:   (cup, runs, pts, medal) => ccall('park_sports_done', { p_cup: cup, p_runs: runs, p_pts: pts, p_medal: medal }),
  // 遊戲館關卡（supabase/park_sports_levels.sql）
  lvMe:     (game) => ccall('park_sports_lv_me', { p_game: game }),
  lvGhosts: (game, level) => ccall('park_sports_lv_ghosts', { p_game: game, p_level: level, p_n: 3 }),
  lvDone:   (game, level, stars, score, species, stage, name, trace) => ccall('park_sports_lv_done', { p_game: game, p_level: level, p_stars: stars, p_score: score, p_species: species, p_stage: stage, p_name: name, p_trace: trace }),
};

// ---------- 公共交誼廳＋同伴圈（supabase/park_lounge.sql） ----------
// 孩子打開樂園時叫一次（這週第一次來就分圈）。state：{lounge, grade, no, size, real}；沒裝 SQL、不是學生是 null
export const lounge = {
  state: null,
  me: async () => { try { lounge.state = await ccall('park_lounge_me'); } catch { lounge.state = null; } return lounge.state; },
  kid:      (id) => ccall('park_lounge_kid', { p_student: id }),                         // 家長：{on, set}
  setKid:   (id, on) => ccall('park_lounge_set_kid', { p_student: id, p_on: on }),
  setClass: (code, on) => ccall('park_class_set_circle', { p_code: code, p_on: on }),   // 老師：整班
};

// ---------- 爸媽任務與監護人（supabase/park_parent.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，畫面就不顯示爸媽任務。
async function parentcall(fn, args) {
  if (!db) throw new Error('帳號功能載入失敗，重新整理再試一次');
  const { data, error } = await db.rpc(fn, args);
  if (error?.code === 'PGRST202') {
    const e = new Error('爸媽任務的資料庫還沒裝好（缺 ' + fn + '），請管理員套用 park_parent.sql');
    e.missing = true;
    throw e;
  }
  check(error);
  return data;
}
// 信裡的連結要帶回同一個站（正式站或 /dev/ 測試站）；資料庫只接受樂園自己的網址
const siteBase = () => new URL('./', location.href.split(/[?#]/)[0]).href;
// 忘記密碼：寄設新密碼的連結給爸媽（還沒登入也能叫）
export const forgot = {
  send:  (login) => call('park_forgot_password', { p_login: login.trim().toLowerCase(), p_base: siteBase() }),
  info:  (token) => call('park_reset_info', { p_token: token }),
  reset: (token, pw) => call('park_reset_with_token', { p_token: token, p_password: pw }),
};
// 老師／家長忘記密碼：寄「設定新密碼」連結到自己的 email（supabase/park_staff_reset.sql，不說帳號存不存在）
export const staffForgot = (email) => call('park_staff_forgot', { p_email: email.trim() });
// 信裡連結帶回來的 token（teacher.html?setpw=）＋新密碼 → Edge Function 在伺服器改密碼，不用先登入
export async function staffSetPassword(token, password) {
  let r, j = null;
  try {
    r = await fetch(P.url + '/functions/v1/staff-reset-link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: token, password }) });
    j = await r.json();
  } catch { throw new Error('連不上伺服器，檢查一下網路再試一次'); }
  if (!r.ok || !j?.ok) throw new Error(j?.error || '密碼沒有改成功，請再試一次');
  return j;   // { ok, email }
}
export const parent = {
  me:          () => parentcall('park_parent_me'),
  code:        () => parentcall('park_parent_code'),
  redeem:      (code) => parentcall('park_parent_redeem', { p_code: code }),
  createChild: (login, pw, nick) => parentcall('park_parent_create_child', { p_login_id: login.trim().toLowerCase(), p_password: pw, p_nickname: nick.trim() }),
  kids:        () => parentcall('park_parent_kids'),
  view:        (id) => parentcall('park_parent_view', { p_student: id }),
  sticker:     (id, s) => parentcall('park_parent_sticker', { p_student: id, p_sticker: s }),
  goal:        (id, g) => parentcall('park_parent_goal', { p_student: id, p_goal: g }),
  sign:        (id) => parentcall('park_parent_sign', { p_student: id }),
  // 雙向同意、解除（park_bind.sql）
  links:        () => parentcall('park_parent_links_me'),                                   // 孩子：等我確認的大人、已連起來的
  answer:       (guardian, yes) => parentcall('park_parent_answer', { p_guardian: guardian, p_yes: yes }),
  notMine:      (guardian, note) => parentcall('park_parent_not_mine', { p_guardian: guardian, p_note: note ?? null }),
  invite:       (email) => parentcall('park_parent_invite', { p_email: email, p_base: siteBase() }),
  inviteInfo:   (token) => parentcall('park_parent_invite_info', { p_token: token }),
  inviteAccept: (token) => parentcall('park_parent_invite_accept', { p_token: token }),
  waiting:      () => parentcall('park_parent_waiting'),                                    // 大人：等孩子確認中的
  others:       (id) => parentcall('park_parent_others', { p_student: id }),
  unbind:       (id, guardian = null) => parentcall('park_parent_unbind', { p_student: id, p_guardian: guardian }),
};

// ---------- 新手冒險手冊（supabase/park_starter.sql） ----------
// 還沒裝這份 SQL 時丟出 missing，畫面就照舊顯示每日任務。
export const starter = {
  me:    () => ccall('park_starter_me'),
  class: (code) => ccall('park_starter_class', { p_code: code }),
};

// ---------- 樂園共用問卷（supabase/park_survey.sql）：管理員看統計；孩子作答在 js/survey.js ----------
export const survey = {
  list:  () => call('park_survey_admin_list'),
  admin: (code, from = null, to = null) => call('park_survey_admin', { p_code: code, p_from: from, p_to: to }),
  mark:  (code, students, tag = null, state = null, note = null) =>
    call('park_survey_mark', { p_code: code, p_students: students, p_tag: tag, p_state: state, p_note: note }),
};

// ---------- 時光試煉島（supabase/park_quiz.sql） ----------
// 孩子：我的卷、打開、交卷、訂正、這題怪怪的。老師／家長：題庫、全班狀況、出卷、報告、推薦去玩。管理員：審題。
export const quiz = {
  mine:      () => call('park_quiz_mine'),
  open:      (paper) => call('park_quiz_open', { p_paper: paper }),
  submit:    (paper, resp) => call('park_quiz_submit', { p_paper: paper, p_resp: resp }),
  fix:       (paper, resp) => call('park_quiz_fix', { p_paper: paper, p_resp: resp }),
  flag:      (paper, pos, note) => call('park_quiz_flag', { p_paper: paper, p_pos: pos, p_note: note }),
  bank:      (code) => call('park_quiz_bank', { p_code: code }),
  klass:     (code) => call('park_quiz_class', { p_code: code }),
  create:    (code, title, plan) => call('park_quiz_create', { p_code: code, p_title: title, p_plan: plan }),
  addOwn:    (code, kp, kind, body) => call('park_quiz_add_own', { p_code: code, p_kp: kp, p_kind: kind, p_body: body }),
  papers:    (code) => call('park_quiz_papers', { p_code: code }),
  report:    (paper, via) => call('park_quiz_report', { p_paper: paper, p_via: via ?? null }),
  hide:      (paper) => call('park_quiz_hide', { p_paper: paper }),
  mark:      (code, student, kp, on = true) => call('park_quiz_mark', { p_code: code, p_student: student, p_kp: kp, p_on: on }),
  recommend: (code, student, body, zone) => call('park_quiz_recommend', { p_code: code, p_student: student, p_body: body, p_zone: zone }),
  adminBank: () => call('park_quiz_admin_bank'),
  review:    (item, status, body = null, note = null) => call('park_quiz_review', { p_item: item, p_status: status, p_body: body, p_note: note }),
  flagDone:  (id, wrong) => call('park_quiz_flag_done', { p_id: id, p_wrong: wrong }),
  adminPapers: () => call('park_quiz_admin_papers'),                       // 管理員：全站測驗卷（park_console.sql）
};

// ---------- 分享追蹤（supabase/park_ref.sql）：聖誕卡 QR 網址帶 ?q=邀請碼、分享文字帶 ?t=邀請碼 ----------
// 帶著碼進站：記住來源 60 天（這台裝置之後註冊才知道是誰帶來的）、記一筆進站，網址上的參數拿掉。
// 全部失敗也不影響任何東西。
const REF_KEY = 'park_ref', VID_KEY = 'park_ref_vid';
function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } return null; }
function visitorId() {
  let v = store(VID_KEY);
  if (!v || v.length < 8) { v = (crypto.randomUUID?.() ?? String(Math.random()).slice(2) + Date.now()).replace(/-/g, ''); store(VID_KEY, v); }
  return v;
}
function readRef() {
  try {
    const o = JSON.parse(store(REF_KEY) || 'null');
    if (!o?.r || Date.now() - o.at > 60 * 864e5) return null;
    return o;
  } catch { return null; }
}
(function catchRef() {
  try {
    const u = new URL(location.href);
    const src = u.searchParams.has('q') ? 'q' : u.searchParams.has('t') ? 't' : '';
    const r = (u.searchParams.get(src) ?? '').toLowerCase();
    if (!src || !/^[a-z0-9]{4,12}$/.test(r)) return;
    const old = readRef();
    // 已經記著同一個碼就保留第一次進站的時間；不同的碼以最新的為準
    store(REF_KEY, JSON.stringify({ r, s: src, at: old?.r === r ? old.at : Date.now() }));
    u.searchParams.delete(src);
    history.replaceState(history.state, '', u.pathname + (u.search === '?' ? '' : u.search) + u.hash);
    db?.rpc('park_ref_visit', { p_code: r, p_src: src, p_visitor: visitorId() }).then(() => {}, () => {});
  } catch { /* 不影響進站 */ }
})();
async function noteSignup() {
  const o = readRef();
  if (!o || !db) return;
  try {
    await db.rpc('park_signup_note', { p_code: o.r, p_src: o.s ?? '', p_visitor: visitorId(), p_first_seen: new Date(o.at).toISOString() });
  } catch { /* 記不到也不影響註冊 */ }
}
export const ref = {
  myCode: async () => { if (!db) return null; const { data, error } = await db.rpc('park_ref_code_me'); return error ? null : data; },
  cardSent: (mode, card) => db?.rpc('park_card_sent', { p_mode: mode, p_card: card }).then(() => {}, () => {}),
};
