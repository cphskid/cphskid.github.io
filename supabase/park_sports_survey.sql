-- 寵物運動會留言本（2026-12-16 Chuck：運動會 Beta 先上跑酷，發問卷收集怎麼優化；第 8 題除了選項也能自己寫）
-- 用樂園共用問卷（park_survey.sql）；套在 park_survey.sql、park_sports_levels.sql 之後。重跑沒關係。
-- 誰能寫：跑酷過了 2 關以上。facility 掛「樂園活動」（events）。

create or replace function public.sports_survey_gate(p_student uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.park_sports_levels l where l.student_id = p_student and l.stars >= 1) >= 2;
$$;
revoke all on function public.sports_survey_gate(uuid) from public;

insert into public.park_surveys (code, facility, kind, title, thanks, reward, stamp, gate_fn, locked, questions) values
  ('sports-v1', 'events', 'test', '運動會留言本', '謝謝你！運動會會照大家說的越改越好玩。', 30, null, 'sports_survey_gate',
   '先帶夥伴跑過 2 關跑酷，再回來跟我說好不好玩！',
   $j$[
     {"id": "fun", "type": "face", "q": "跑酷衝刺好玩嗎？", "goal": "點一個表情"},
     {"id": "level", "type": "pick", "q": "關卡對你來說……", "goal": "點一個",
      "options": [{"id": "easy", "label": "太簡單", "icon": "😎"}, {"id": "ok", "label": "剛剛好", "icon": "👍"},
                  {"id": "hard", "label": "有點難", "icon": "😅"}, {"id": "toohard", "label": "太難了", "icon": "😵"}]},
     {"id": "stuck", "type": "yesno", "q": "有沒有哪一關一直過不去？", "goal": "點「有」或「沒有」",
      "then": {"type": "pick", "multi": true, "q": "是哪幾關？可以點好幾個", "goal": "點完按「好了」",
               "options": [{"id": "l1", "label": "第 1 關", "icon": "1️⃣"}, {"id": "l2", "label": "第 2 關", "icon": "2️⃣"},
                           {"id": "l3", "label": "第 3 關", "icon": "3️⃣"}, {"id": "l4", "label": "第 4 關", "icon": "4️⃣"},
                           {"id": "l5", "label": "第 5 關 冠軍賽", "icon": "🏆"}, {"id": "l6", "label": "第 6 關", "icon": "6️⃣"},
                           {"id": "l7", "label": "第 7 關", "icon": "7️⃣"}, {"id": "l8", "label": "第 8 關", "icon": "8️⃣"},
                           {"id": "l9", "label": "第 9 關", "icon": "9️⃣"}, {"id": "l10", "label": "第 10 關 冠軍賽", "icon": "🏆"}]}},
     {"id": "move", "type": "pick", "multi": true, "max": 2, "q": "哪個動作最難？", "goal": "最多點 2 個，再按「好了」",
      "options": [{"id": "lane", "label": "換跑道", "icon": "↔️"}, {"id": "hurdle", "label": "跳過欄架", "icon": "⬆️"},
                  {"id": "arch", "label": "蹲過拱門", "icon": "⬇️"}, {"id": "gold", "label": "撿金胡蘿蔔", "icon": "🥕"},
                  {"id": "puddle", "label": "踩到水窪", "icon": "💧"}, {"id": "champ", "label": "跑不贏冠軍", "icon": "🏆"},
                  {"id": "none", "label": "都還好", "icon": "👌"}]},
     {"id": "touch", "type": "yesno", "q": "手指滑一滑的時候，有沒有不聽話？", "goal": "點「有」或「沒有」",
      "then": {"type": "pick", "multi": true, "q": "是怎麼不聽話？可以點好幾個", "goal": "點完按「好了」",
               "options": [{"id": "nojump", "label": "往上滑跳不起來", "icon": "⬆️"}, {"id": "noduck", "label": "往下滑蹲不下去", "icon": "⬇️"},
                           {"id": "slow", "label": "換跑道慢半拍", "icon": "🐢"}, {"id": "finger", "label": "手指擋住畫面", "icon": "☝️"},
                           {"id": "small", "label": "東西太小看不清楚", "icon": "🔍"}]}},
     {"id": "pal", "type": "pick", "q": "換不同夥伴上場，跑起來感覺……", "goal": "點一個",
      "options": [{"id": "big", "label": "差很多", "icon": "🤩"}, {"id": "some", "label": "有一點不一樣", "icon": "🙂"},
                  {"id": "same", "label": "都一樣", "icon": "😐"}, {"id": "one", "label": "我只用過一隻", "icon": "🐾"}]},
     {"id": "power", "type": "pick", "q": "你有用過夥伴的招牌技能，或吃點心再上場嗎？", "goal": "點一個",
      "options": [{"id": "skill", "label": "技能有用過", "icon": "💨"}, {"id": "snack", "label": "點心有吃過", "icon": "🍰"},
                  {"id": "both", "label": "兩個都有", "icon": "✨"}, {"id": "neither", "label": "都沒有", "icon": "🤔"}]},
     {"id": "want", "type": "pick", "multi": true, "max": 2, "q": "你最想運動會多什麼？", "goal": "最多點 2 個，再按「好了」",
      "options": [{"id": "jump", "label": "跳高", "icon": "🦘"}, {"id": "boat", "label": "划龍舟", "icon": "🚣"},
                  {"id": "frisbee", "label": "接飛盤", "icon": "🥏"}, {"id": "cup", "label": "比賽拿獎盃", "icon": "🏆"},
                  {"id": "board", "label": "跟同學比排行", "icon": "📊"}, {"id": "more", "label": "更多關卡", "icon": "🗺️"},
                  {"id": "wear", "label": "幫夥伴穿運動服", "icon": "👕"}, {"id": "own", "label": "我有別的想法", "icon": "✏️", "write": 30}]},
     {"id": "say", "type": "text", "q": "還有什麼想跟運動會說的嗎？", "goal": "可以打字，也可以跳過", "max": 100, "optional": true}
   ]$j$::jsonb)
on conflict (code) do update set facility = excluded.facility, kind = excluded.kind, title = excluded.title, thanks = excluded.thanks,
  reward = excluded.reward, stamp = excluded.stamp, gate_fn = excluded.gate_fn, locked = excluded.locked, questions = excluded.questions;
