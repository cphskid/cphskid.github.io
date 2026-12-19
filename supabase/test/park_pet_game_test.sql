-- 寵物島 C 期：釣魚、澆果樹、烤點心。只在本機跑（tools/test/db.sh），接在 park_pet_egg_test.sql 後面（沿用小蛋、小殼）。
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\echo '── 釣魚'
reset role;
delete from public.park_pets where student_id = 'e7100000-0000-0000-0000-000000000012' and species = 'leopard-cat';
set role authenticated;
select test_as('e7000000-0000-0000-0000-000000000012', true);
select test_ok(public.park_pet_fish(0) ->> 'item' is null, '沒釣到：什麼都沒有');
reset role; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select public.park_pet_fish(3) as f \gset
select test_ok(:'f'::jsonb ->> 'item' = 'fish-l' and (:'f'::jsonb -> 'inventory' ->> 'fish-l')::int = 1, '大魚進背包');
select test_ok((:'f'::jsonb ->> 'coins')::int = 2, '大魚 +2 幣');
select test_denied($$select public.park_pet_fish(1)$$, '連點太快會擋');
select test_denied($$select public.park_pet_fish(9)$$, '沒有這種魚');
reset role; update public.park_pet_game_log set coins = 9, last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok((public.park_pet_fish(3) ->> 'coins')::int = 1, '一天最多 10 幣');

\echo '── 澆果樹'
select test_denied($$select public.park_pet_water('orange')$$, '島上沒有果樹不能澆');
reset role;
insert into public.park_isle (student_id, layout, placed) values ('e7100000-0000-0000-0000-000000000012',
  '{"v":2,"items":[["tree-orange",5,5,0],["oven",9,9,0]]}', 2)
on conflict (student_id) do update set layout = excluded.layout;
set role authenticated;
select public.park_pet_water('orange') as w \gset
select test_ok((:'w'::jsonb ->> 'grow')::int = 1 and (:'w'::jsonb -> 'trees' -> 'orange' ->> 'watered')::boolean, '澆一次長一階');
reset role; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_denied($$select public.park_pet_water('orange')$$, '一天只能澆一次');
reset role; update public.park_pet_trees set last_water = last_water - 1, grow = 2; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok((public.park_pet_water('orange') ->> 'grow')::int = 3, '澆滿 3 天結果');
select public.park_pet_harvest('orange') as h \gset
select test_ok((:'h'::jsonb -> 'reap' ->> 'n')::int = 3 and (:'h'::jsonb -> 'inventory' ->> 'fruit-orange')::int = 3, '收成 3 顆橘子');
select test_denied($$select public.park_pet_harvest('orange')$$, '收過了要再等');

\echo '── 夥伴的本事：小獨角獸、小蟻公主、黑熊'
reset role;
insert into public.park_pets (student_id, species, name, active) values
  ('e7100000-0000-0000-0000-000000000012', 'unicorn', '獨角', false),
  ('e7100000-0000-0000-0000-000000000012', 'ant-princess', '小蟻', false),
  ('e7100000-0000-0000-0000-000000000012', 'bear', '熊熊', false);
update public.park_pet_trees set last_water = last_water - 2, grow = 1; update public.park_pet_game_log set last_at = now() - interval '5 seconds';
set role authenticated;
select public.park_pet_water('orange') as w \gset
select test_ok((:'w'::jsonb ->> 'magic')::boolean and (:'w'::jsonb ->> 'grow')::int = 3, '小獨角獸讓果樹多長一階');
select test_ok((:'w'::jsonb -> 'reap' ->> 'n')::int = 4 and (:'w'::jsonb -> 'trees' -> 'orange' ->> 'grow')::int = 0, '小蟻公主自動收成，黑熊多一顆');

\echo '── 烤點心'
select test_denied($$select public.park_pet_bake('bake-apple', true)$$, '材料不夠不能烤');
select public.park_pet_bake('bake-orange', true) as b \gset
select test_ok((:'b'::jsonb -> 'inventory' ->> 'bake-orange')::int = 2 and (:'b'::jsonb -> 'inventory' ->> 'fruit-orange')::int = 5, '烤得剛剛好出兩個，用掉兩顆橘子');
reset role; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok((public.park_pet_bake('bake-orange', false) -> 'inventory' ->> 'bake-orange')::int = 3, '太早太晚也出一個');
select test_denied($$select public.park_pet_bake('bake-cake', true)$$, '沒有這個食譜');
reset role; update public.park_pets set fed_at = now() - interval '20 hours' where student_id = 'e7100000-0000-0000-0000-000000000012' and active; set role authenticated;
select public.park_pet_feed('bake-orange') as e \gset
select test_ok(exists (select 1 from jsonb_array_elements(:'e'::jsonb -> 'pets') p where (p ->> 'active')::boolean and p ->> 'buff' = 'run'), '吃了橘子小蛋糕跑得快');

\echo '── 裝飾、配料、魚餌、肥料（食材攤）'
reset role; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok((public.park_pet_bake('bake-orange', true, true) -> 'inventory' ->> 'bake-orange-deco')::int = 2, '裝飾過的點心是 -deco');
reset role; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_denied($$select public.park_pet_bake('bake-orange', true, true, 'cook-honey')$$, '沒買配料不能加');
reset role; insert into public.park_pet_inventory (student_id, item, qty) values ('e7100000-0000-0000-0000-000000000012', 'cook-honey', 1), ('e7100000-0000-0000-0000-000000000012', 'cook-bait', 1), ('e7100000-0000-0000-0000-000000000012', 'cook-fert', 1), ('e7100000-0000-0000-0000-000000000012', 'fruit-orange', 4)
  on conflict (student_id, item) do update set qty = excluded.qty;
update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select public.park_pet_bake('bake-orange', false, true, 'cook-honey') as g \gset
select test_ok((:'g'::jsonb -> 'inventory' ->> 'bake-orange-gold')::int = 1 and :'g'::jsonb -> 'inventory' -> 'cook-honey' is null, '加蜂蜜變豪華點心，蜂蜜用掉');
select test_denied($$select public.park_pet_feed('cook-bait')$$, '材料不能直接餵');
reset role; update public.park_pets set fed_at = now() - interval '20 hours' where student_id = 'e7100000-0000-0000-0000-000000000012' and active; set role authenticated;
select public.park_pet_feed('bake-orange-gold') as e \gset
select test_ok(exists (select 1 from jsonb_array_elements(:'e'::jsonb -> 'pets') p where (p ->> 'active')::boolean and (p ->> 'buff_until')::timestamptz > now() + interval '3 hours 50 minutes'), '豪華點心效果 4 小時');
\echo '── 新食譜、食譜書、小烘焙師'
select test_ok((select count(*) from jsonb_array_elements(public.park_pet_state('e7100000-0000-0000-0000-000000000012') -> 'recipes')) = 11, '食譜書有 11 道');
select test_ok((public.park_pet_state('e7100000-0000-0000-0000-000000000012') -> 'baked' ->> 'bake-orange')::int >= 1, '做過的食譜記起來');
reset role; insert into public.park_pet_inventory (student_id, item, qty) values ('e7100000-0000-0000-0000-000000000012', 'fish-l', 1), ('e7100000-0000-0000-0000-000000000012', 'fruit-orange', 1)
  on conflict (student_id, item) do update set qty = excluded.qty;
update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select public.park_pet_bake('bake-carppie', true, true) as c \gset
select test_ok((:'c'::jsonb -> 'inventory' ->> 'bake-carppie-deco')::int = 2 and :'c'::jsonb -> 'inventory' -> 'fish-l' is null and (:'c'::jsonb ->> 'first')::boolean, '大鯉魚派：一條大鯉魚＋一顆橘子，第一次做');
select test_ok((select (i ->> 'buff_hours')::int from jsonb_array_elements(:'c'::jsonb -> 'items') i where i ->> 'code' = 'bake-carppie-deco') = 4, '稀有魚點心裝飾後 4 小時');
reset role;
select test_ok(public.park_pet_sell_price('bake-carppie-gold') = 8 and public.park_pet_sell_price('bake-starlight') = 5, '新點心食材攤也收');
insert into public.park_pet_baked (student_id, recipe) select 'e7100000-0000-0000-0000-000000000012', r.code from public.park_pet_recipes r where r.code <> 'bake-seedbar' on conflict do nothing;
insert into public.park_pet_inventory (student_id, item, qty) values ('e7100000-0000-0000-0000-000000000012', 'seeds', 2)
  on conflict (student_id, item) do update set qty = excluded.qty;
update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select public.park_pet_bake('bake-seedbar', false) as m \gset
select test_ok((:'m'::jsonb ->> 'medal')::boolean, '11 道都做過拿小烘焙師');
reset role;
select test_ok(exists (select 1 from public.park_student_stamps where student_id = 'e7100000-0000-0000-0000-000000000012' and facility = 'events' and stamp = 'pet-baker'), '勳章蓋上');
insert into public.park_pet_inventory (student_id, item, qty) values ('e7100000-0000-0000-0000-000000000012', 'seeds', 2)
  on conflict (student_id, item) do update set qty = excluded.qty;
update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok(not (public.park_pet_bake('bake-seedbar', false) ->> 'medal')::boolean, '再做一次不會再給一次');
\echo '── 時光食譜'
select test_denied($$select public.park_pet_bake('bake-syrup', true)$$, '時光食譜沒解鎖不能烤');
select test_ok((select (x ->> 'open')::boolean from jsonb_array_elements(public.park_pet_state('e7100000-0000-0000-0000-000000000012') -> 'recipes') x where x ->> 'code' = 'bake-tart'), '第一批一開始就開');
select test_ok((public.park_pet_bait() ->> 'bait')::int = 5, '用魚餌');
select test_denied($$select public.park_pet_bait()$$, '魚餌用完了');
reset role; update public.park_pet_trees set last_water = last_water - 1, grow = 0 where student_id = 'e7100000-0000-0000-0000-000000000012'; update public.park_pet_game_log set last_at = now() - interval '5 seconds'; set role authenticated;
select test_ok((public.park_pet_water('orange', true) ->> 'grow')::int >= 2, '加肥料多長一階');
reset role;
