-- Row-level security and RPC tests. Run on a throwaway local Postgres:
--   psql -v ON_ERROR_STOP=1 -f local_supabase_stub.sql
--   psql -v ON_ERROR_STOP=1 -f each file in ../migrations/ in name order
--   psql -v ON_ERROR_STOP=1 -f rls_test.sql
-- Every check raises an exception on failure; the last line prints ALL PASSED.

\set ON_ERROR_STOP 1

-- Four logins: Cam + wife (household A), Eve (household B), Nobody (no household).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'cam@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'wife@example.com'),
  ('00000000-0000-0000-0000-00000000000e', 'eve@example.com'),
  ('00000000-0000-0000-0000-00000000000f', 'nobody@example.com');

create or replace function public.t_as(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid, false);
end $$;
grant execute on function public.t_as(text) to authenticated;

create or replace function public.t_expect_error(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    raise notice 'ok (blocked): % -> %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: expected error for %', label;
end $$;
grant execute on function public.t_expect_error(text, text) to authenticated;

create or replace function public.t_assert(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', label; end if;
  raise notice 'ok: %', label;
end $$;
grant execute on function public.t_assert(boolean, text) to authenticated;

create table public.t_vars (k text primary key, v text);
grant all on public.t_vars to authenticated;
alter table public.t_vars disable row level security;

set role authenticated;

-- ---------- anonymous / no-household users see nothing ----------
select t_as('00000000-0000-0000-0000-00000000000f');
select t_assert((select count(*) from activity_presets) = 34, 'presets readable by any login (34 rows)');
select t_assert((select count(met) from activity_presets) = 31 and (select count(compendium_code) from activity_presets) = 31, '31 presets carry a published MET and its code');
select t_assert((select count(*) from households) = 0, 'no household -> sees no households');

-- ---------- Cam creates household A ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into t_vars select 'hA', create_household('Mertens Kitchen', 'Cam');
select t_expect_error($$select create_household('Second', 'Cam')$$, 'cannot create a second household');
select t_assert((select count(*) from meal_slots) = 4, 'default meal slots seeded');
select t_assert((select role from members where user_id = auth.uid()) = 'owner', 'creator is owner');
insert into t_vars select 'codeA', invite_code from households;
select t_assert((select invite_code ~ '^[A-HJKMNP-Z2-9]{8}$' from households), 'invite code format');

-- ---------- Wife joins with the code (messy formatting accepted) ----------
select t_as('00000000-0000-0000-0000-00000000000b');
select t_expect_error($$select join_household('WRONGCOD', 'Wife')$$, 'bad invite code');
select join_household(lower(substr(v,1,4)) || '-' || substr(v,5), 'Wife') from t_vars where k = 'codeA';
select t_assert((select count(*) from members) = 2, 'wife sees both members');

-- ---------- Eve creates household B and adds data ----------
select t_as('00000000-0000-0000-0000-00000000000e');
insert into t_vars select 'hB', create_household('Eve House', 'Eve');
insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g)
select v::uuid, 'Eve secret food', 'manual', 100, 10, 1, 10 from t_vars where k = 'hB';
insert into t_vars select 'eveFood', id from foods;
insert into t_vars select 'eveMember', id from members;

-- ---------- Cam: isolation from household B ----------
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from households) = 1, 'Cam sees only his household');
select t_assert((select count(*) from foods) = 0, 'Cam cannot see Eve foods');
select t_assert((select count(*) from members) = 2, 'Cam cannot see Eve member');
select t_expect_error($$insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g)
  select v::uuid, 'Planted', 'manual', 1,1,1,1 from t_vars where k = 'hB'$$, 'insert into another household');
update foods set name = 'hacked' where id = (select v::uuid from t_vars where k = 'eveFood');
update members set target_kcal = 1 where id = (select v::uuid from t_vars where k = 'eveMember');
select t_expect_error($$update households set invite_code = 'AAAAAAAA'$$, 'cannot set invite code directly');
select t_expect_error($$update members set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000b'$$, 'cannot change role');
select t_expect_error($$update members set user_id = null where user_id = '00000000-0000-0000-0000-00000000000b'$$, 'cannot detach a login');
select t_expect_error($$update members set household_id = (select v::uuid from t_vars where k='hB')$$, 'cannot move member to another household');
select t_expect_error($$insert into households (name, invite_code) values ('x','ZZZZZZZZ')$$, 'cannot insert households directly');
delete from members where user_id = '00000000-0000-0000-0000-00000000000b';
select t_assert((select count(*) from members) = 2, 'login members cannot be deleted from app');

-- ---------- Cam: profile-only member + cap at 8 ----------
insert into members (household_id, display_name) select v::uuid, 'Kid' from t_vars where k = 'hA';
select t_expect_error($$insert into members (household_id, display_name, user_id)
  select v::uuid, 'Fake', '00000000-0000-0000-0000-00000000000f' from t_vars where k = 'hA'$$, 'cannot attach a login via insert');
insert into members (household_id, display_name) select v::uuid, 'P' || g from t_vars, generate_series(4, 8) g where k = 'hA';
select t_assert((select count(*) from members) = 8, 'household now has 8');
select t_expect_error($$insert into members (household_id, display_name) select v::uuid, 'Ninth' from t_vars where k = 'hA'$$, 'ninth member blocked');
delete from members where display_name like 'P%';
select t_assert((select count(*) from members) = 3, 'profile-only members deletable');

-- ---------- Targets: only you change yours; household can see them ----------
select t_as('00000000-0000-0000-0000-00000000000a');
update members set target_kcal = 2200, target_protein_g = 180 where display_name = 'Cam';
update members set target_kcal = 2100 where display_name = 'Cam';
select t_as('00000000-0000-0000-0000-00000000000b');
update members set target_kcal = 1 where display_name = 'Cam';
select t_assert((select target_kcal from members where display_name = 'Cam') = 2100, 'wife cannot change Cam''s targets, but can see them');
update members set target_kcal = 1800 where display_name = 'Wife';
update members set target_kcal = 1500 where display_name = 'Kid';
select t_assert((select target_kcal from members where display_name = 'Kid') = 1500, 'no-login profile managed by household');
select t_as('00000000-0000-0000-0000-00000000000a');
update members set display_name = 'Hacked' where display_name = 'Wife';
select t_assert((select count(*) from members where display_name = 'Wife') = 1, 'Cam cannot rename wife');
select t_assert((select count(*) from target_history where field = 'target_kcal') = 4, 'kcal changes logged (Cam x2, Wife, Kid)');
select t_assert((select old_value from target_history where field = 'target_kcal' and member_id = (select id from members where display_name='Cam') order by id desc limit 1) = '2200', 'previous value kept');
select t_assert((select changed_by from target_history where member_id = (select id from members where display_name='Kid')) = '00000000-0000-0000-0000-00000000000b', 'changer recorded');
select t_expect_error($$insert into target_history (household_id, member_id, field) select household_id, id, 'x' from members limit 1$$, 'history is read-only');
select t_expect_error($$delete from target_history$$, 'history cannot be deleted');

-- ---------- Body stats are private ----------
update member_private set height_cm = 183, formula_sex = 'male', birth_date = '1990-01-01'
 where member_id = (select id from members where display_name = 'Cam');
select t_assert((select count(*) from member_private) = 2, 'Cam sees his own + Kid stats only');
select t_assert((select height_cm from member_private where member_id = (select id from members where display_name='Cam')) = 183, 'Cam edits own stats');
select t_expect_error($$select formula_sex from members$$, 'body stats no longer on members');
select t_expect_error($$update member_private set bmr_method = 'katch_mcardle' where member_id = (select id from members where display_name='Cam')$$, 'Katch-McArdle still needs body fat');
select t_expect_error($$insert into member_private (member_id, household_id) select id, household_id from members where display_name='Wife'$$, 'cannot create private rows directly');
select t_as('00000000-0000-0000-0000-00000000000b');
select t_assert((select count(*) from member_private where member_id = (select id from members where display_name='Cam')) = 0, 'wife cannot see Cam''s body stats');
update member_private set height_cm = 100 where member_id = (select id from members where display_name = 'Cam');
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select height_cm from member_private where member_id = (select id from members where display_name='Cam')) = 183, 'wife cannot change Cam''s body stats');

-- ---------- Foods, recipe, nutrition view ----------
insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, aisle, package_grams, package_label)
select v::uuid, 'Pasta, dry', 'manual', 371, 13, 1.5, 75, 'pantry', 453.6, '1 lb box' from t_vars where k = 'hA';
insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, aisle, package_grams, package_label)
select v::uuid, 'Chicken breast, raw', 'manual', 120, 22.5, 2.6, 0, 'meat_seafood', 680, '1.5 lb pack' from t_vars where k = 'hA';
insert into foods (household_id, name, brand, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g, aisle)
select v::uuid, 'Flamin Hot Cheetos', 'Cheetos', 'manual', 570, 5, 37, 54, 'snacks' from t_vars where k = 'hA';
select t_expect_error($$insert into foods (household_id, name, brand, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g)
  select v::uuid, 'flamin hot cheetos', 'CHEETOS', 'manual', 1,1,1,1 from t_vars where k = 'hA'$$, 'duplicate food name blocked (case-insensitive)');
select t_expect_error($$insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g)
  select v::uuid, 'Impossible', 'manual', 100, 60, 30, 30 from t_vars where k = 'hA'$$, 'macros over 100 g per 100 g blocked');
select t_assert((select created_by from foods where name = 'Pasta, dry') = '00000000-0000-0000-0000-00000000000a', 'created_by filled from login');

insert into food_portions (household_id, food_id, label, grams, source, is_default)
select household_id, id, '1 bag', 28.35, 'manual', true from foods where name = 'Flamin Hot Cheetos';
select t_expect_error($$insert into food_portions (household_id, food_id, label, grams, source, is_default)
  select household_id, id, '2 bags', 56.7, 'manual', true from foods where name = 'Flamin Hot Cheetos'$$, 'only one default serving');
select t_expect_error($$insert into food_portions (household_id, food_id, label, grams, source, is_default, confirmed)
  select household_id, id, 'AI guess', 30, 'ai', true, false from foods where name = 'Flamin Hot Cheetos'$$, 'unconfirmed AI serving cannot be default');

insert into recipes (household_id, title, base_servings, steps)
select v::uuid, 'Chicken pasta', 4, array['Boil pasta', 'Cook chicken', 'Combine'] from t_vars where k = 'hA';
insert into recipe_ingredients (household_id, recipe_id, food_id, position, amount_grams)
select r.household_id, r.id, f.id, 0, 400 from recipes r, foods f where f.name = 'Pasta, dry';
insert into recipe_ingredients (household_id, recipe_id, food_id, position, amount_grams)
select r.household_id, r.id, f.id, 1, 600 from recipes r, foods f where f.name = 'Chicken breast, raw';
select t_expect_error($$insert into recipe_ingredients (household_id, recipe_id, food_id, position, amount_grams)
  select r.household_id, r.id, (select v::uuid from t_vars where k='eveFood'), 2, 10 from recipes r$$, 'cannot use another household''s food');
-- (400*3.71 + 600*1.2) / 4 = (1484 + 720) / 4 = 551
select t_assert((select serving_kcal from recipe_nutrition) = 551.0, 'recipe per-serving kcal = 551');

-- ---------- Meal plan, eaten snapshot ----------
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, recipe_id, servings)
select m.household_id, m.id, date '2027-01-04', s.id, r.id, 1.5
  from members m, meal_slots s, recipes r where m.display_name = 'Cam' and s.name = 'Dinner';
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, recipe_id, servings)
select m.household_id, m.id, date '2027-01-04', s.id, r.id, 1
  from members m, meal_slots s, recipes r where m.display_name = 'Wife' and s.name = 'Dinner';
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, food_id, quantity_grams)
select m.household_id, m.id, date '2027-01-04', s.id, f.id, 28.35
  from members m, meal_slots s, foods f where m.display_name = 'Wife' and s.name = 'Snack' and f.name = 'Flamin Hot Cheetos';
select t_expect_error($$insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, recipe_id, food_id, servings)
  select m.household_id, m.id, date '2027-01-04', s.id, r.id, f.id, 1 from members m, meal_slots s, recipes r, foods f
  where m.display_name='Cam' and s.name='Lunch' and f.name='Pasta, dry'$$, 'entry must be recipe XOR food');
select t_expect_error($$update meal_plan_entries set eaten_kcal = 5$$, 'app cannot write eaten snapshot columns');

update meal_plan_entries set eaten_at = now()
 where member_id = (select id from members where display_name = 'Cam');
select t_assert((select eaten_kcal from meal_plan_entries where eaten_at is not null) = 826.5, 'eaten snapshot = 1.5 x 551');
-- Editing the recipe afterwards must not rewrite what was eaten
update recipe_ingredients set amount_grams = 800 where position = 1;
select t_assert((select eaten_kcal from meal_plan_entries where eaten_at is not null) = 826.5, 'snapshot unchanged after recipe edit');
select t_assert((select kcal from meal_plan_nutrition where not is_eaten and member_id = (select id from members where display_name='Wife') and slot_id = (select id from meal_slots where name='Dinner')) = 611.0,
  'planned (uneaten) entry uses live recipe: (1484+960)/4 = 611');
update recipe_ingredients set amount_grams = 600 where position = 1;

-- ---------- Repeat for N days ----------
-- Pre-existing dinner on Wed for Cam (uneaten) and a lunch on Tue.
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, food_id, quantity_grams)
select m.household_id, m.id, date '2027-01-06', s.id, f.id, 200
  from members m, meal_slots s, foods f where m.display_name = 'Cam' and s.name = 'Dinner' and f.name = 'Chicken breast, raw';
select t_assert((select count(*) from plan_conflicts(date '2027-01-04', date '2027-01-05', 3)) = 1, 'one conflict (Cam dinner Wed)');

select t_assert(copy_plan_day(date '2027-01-04', date '2027-01-05', 3, 'skip') = 8, 'skip copies 3 entries x 3 days minus 1 skipped');
select t_assert((select count(*) from meal_plan_entries where plan_date = date '2027-01-06' and food_id is not null and quantity_grams = 200) = 1, 'skip kept existing Wed dinner');
select t_assert((select count(*) from meal_plan_entries where plan_date > date '2027-01-04' and eaten_at is not null) = 0, 'eaten state not copied');

-- overwrite: replaces Wed dinner; re-copies on top of copies (idempotent per cell)
select t_assert(copy_plan_day(date '2027-01-04', date '2027-01-05', 3, 'overwrite') = 9, 'overwrite copies all 9');
select t_assert((select count(*) from meal_plan_entries where plan_date between date '2027-01-05' and date '2027-01-07') = 9, 'no duplicates after overwrite');
-- overwrite never deletes eaten food
update meal_plan_entries set eaten_at = now() where plan_date = date '2027-01-05' and member_id = (select id from members where display_name='Wife') and food_id is not null;
select copy_plan_day(date '2027-01-04', date '2027-01-05', 1, 'overwrite');
select t_assert((select count(*) from meal_plan_entries where plan_date = date '2027-01-05' and eaten_at is not null) = 1, 'eaten entry survived overwrite');
select t_expect_error($$select copy_plan_day(date '2027-01-04', date '2027-01-05', 9, 'skip')$$, 'days capped at 7');
select t_expect_error($$select copy_plan_day(date '2027-01-04', date '2027-01-05', 2, 'merge')$$, 'bad mode rejected');

-- ---------- Grocery list ----------
-- Mon-Thu (4 days), per day: Cam 1.5 + Wife 1 = 2.5 servings of a 4-serving recipe;
-- Wed Cam dinner was overwritten so all 4 days are the same.
-- Pasta: 4 days * 2.5/4 * 400 g = 1000 g -> 3 boxes of 453.6 = 1360.8, leftover 360.8
select t_assert((select needed_grams from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Pasta, dry') = 1000.0, 'pasta needed 1000 g');
select t_assert((select packages from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Pasta, dry') = 3, 'pasta rounds up to 3 boxes');
select t_assert((select leftover_grams from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Pasta, dry') = 360.8, 'pasta leftover 360.8 g');
select t_assert((select needed_grams from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Flamin Hot Cheetos') = 113.4, 'cheetos 4 bags of grams');
select t_assert((select packages from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Flamin Hot Cheetos') is null, 'no package size -> no rounding');
insert into grocery_checks (household_id, list_start, food_id, status)
select household_id, date '2027-01-04', id, 'bought' from foods where name = 'Pasta, dry';
select t_assert((select status from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Pasta, dry') = 'bought', 'check-off shows on list');

-- Restaurant items (grocery_exclude) are counted in plans but never bought.
update foods set grocery_exclude = true where name = 'Flamin Hot Cheetos';
select t_assert(not exists (select 1 from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Flamin Hot Cheetos'), 'grocery_exclude food left off the list');
select t_assert(exists (select 1 from grocery_needs(date '2027-01-04', date '2027-01-07') where name = 'Pasta, dry'), 'other foods still on the list');
select t_assert((select count(*) from meal_plan_nutrition n join meal_plan_entries e on e.id = n.entry_id
                  join foods f on f.id = e.food_id where f.name = 'Flamin Hot Cheetos' and n.kcal > 0) > 0, 'excluded food still counts toward macros');
update foods set grocery_exclude = false where name = 'Flamin Hot Cheetos';

-- Recipe tags
update recipes set tags = array['dinner', 'meal prep'] where title = 'Chicken pasta';
select t_assert((select count(*) from recipes where tags @> array['dinner']) = 1, 'recipe tags filter');
select t_expect_error($$update recipes set tags = array['a','b','c','d','e','f','g','h','i','j','k'] where title = 'Chicken pasta'$$, 'more than 10 tags blocked');
select t_expect_error($$update recipes set tags = array['ok', null] where title = 'Chicken pasta'$$, 'null tag blocked');

-- ---------- Workouts ----------
select t_expect_error($$update activity_presets set met = 99 where id = 1$$, 'presets not editable by app');
reset role;
update activity_presets set met = 3.5 where name = 'Weight training (general)';  -- test value only
set role authenticated;
select t_as('00000000-0000-0000-0000-00000000000a');
insert into weight_logs (household_id, member_id, logged_on, weight_kg)
select household_id, id, date '2027-01-01', 90 from members where display_name = 'Cam';
insert into workouts (household_id, member_id, performed_on, preset_id, minutes)
select m.household_id, m.id, date '2027-01-04', p.id, 60 from members m, activity_presets p
 where m.display_name = 'Cam' and p.name = 'Weight training (general)';
select t_assert((select kcal_burned from workouts) = 315.0, 'burn = 3.5 MET x 90 kg x 1 h');
insert into workouts (household_id, member_id, performed_on, preset_id, minutes)
select m.household_id, m.id, date '2027-01-04', p.id, 30 from members m, activity_presets p
 where m.display_name = 'Cam' and p.name = 'Pickleball';
select t_assert((select kcal_burned from workouts where minutes = 30) is null, 'no published MET -> burn left empty, not guessed');
select t_expect_error($$insert into workouts (household_id, member_id, preset_id, minutes, kcal_burned)
  select household_id, id, 1, 10, 9999 from members where display_name='Cam'$$, 'app cannot write kcal_burned');

select t_as('00000000-0000-0000-0000-00000000000b');
select t_assert((select count(*) from weight_logs) = 0 and (select count(*) from workouts) = 0, 'wife cannot see Cam''s weight or workouts');
select t_expect_error($$insert into weight_logs (household_id, member_id, weight_kg) select household_id, id, 50 from members where display_name='Cam'$$, 'wife cannot log Cam''s weight');
select t_expect_error($$insert into workouts (household_id, member_id, preset_id, minutes) select household_id, id, 1, 10 from members where display_name='Cam'$$, 'wife cannot log Cam''s workout');
insert into weight_logs (household_id, member_id, weight_kg) select household_id, id, 30 from members where display_name = 'Kid';
select t_assert((select count(*) from weight_logs) = 1, 'wife can log the kid profile weight');

-- ---------- save_recipe (phase 2b), as the wife (household A) ----------
select t_assert(save_recipe(null, '  Chicken rice bowl ', 2, '', array[' Dinner', 'dinner', 'Meal Prep', ''],
  array['Cook rice.', '  ', 'Grill chicken.'], null,
  jsonb_build_array(
    jsonb_build_object('food_id', (select id from foods where name = 'Chicken breast, raw'), 'amount_grams', 340.19,
                       'display_amount', 12, 'display_unit', 'oz'),
    jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'amount_grams', 150,
                       'display_amount', 1, 'display_unit', '1 item (weight not listed) long label'))) is not null,
  'save_recipe creates a recipe');
select t_assert((select title from recipes where title like 'Chicken rice%') = 'Chicken rice bowl', 'title trimmed');
select t_assert((select tags from recipes where title = 'Chicken rice bowl') = array['dinner', 'meal prep'], 'tags lowercased, deduped, blanks dropped');
select t_assert((select steps from recipes where title = 'Chicken rice bowl') = array['Cook rice.', 'Grill chicken.'], 'blank steps dropped, order kept');
select t_assert((select serving_label from recipes where title = 'Chicken rice bowl') = 'serving', 'blank serving label -> serving');
select t_assert((select string_agg(ri.position || ':' || ri.amount_grams, ',' order by ri.position)
                   from recipe_ingredients ri join recipes r on r.id = ri.recipe_id where r.title = 'Chicken rice bowl') = '0:340.19,1:150.00',
  'ingredients saved in order');
select t_assert((select length(display_unit) from recipe_ingredients where position = 1 and amount_grams = 150) = 37, 'unit text up to 40 chars');

-- Editing replaces the whole ingredient list in one go.
select save_recipe((select id from recipes where title = 'Chicken rice bowl'), 'Chicken rice bowl', 3, 'bowl', array['dinner'],
  array['Cook everything.'], 'https://example.com/r',
  jsonb_build_array(jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'amount_grams', 300)));
select t_assert((select count(*) from recipe_ingredients ri join recipes r on r.id = ri.recipe_id where r.title = 'Chicken rice bowl') = 1,
  'edit replaces ingredient list');
select t_assert((select base_servings from recipes where title = 'Chicken rice bowl') = 3, 'edit updates servings');

-- Bad input leaves nothing half-saved.
select t_expect_error($$select save_recipe(null, 'Empty', 1, null, null, null, null, '[]'::jsonb)$$, 'recipe needs an ingredient');
select t_expect_error($$select save_recipe(null, 'Half', 1, null, null, null, null,
  jsonb_build_array(jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'amount_grams', 100),
                    jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'amount_grams', 0)))$$, 'zero grams rejected');
select t_assert((select count(*) from recipes where title in ('Empty', 'Half')) = 0, 'failed saves leave no recipe behind');
select t_expect_error($$select save_recipe((select id from recipes where title = 'Chicken rice bowl'), 'Chicken rice bowl', 3, null, null, null, null,
  jsonb_build_array(jsonb_build_object('food_id', (select v::uuid from t_vars where k = 'eveFood'), 'amount_grams', 100)))$$,
  'cannot use another household''s food via save_recipe');
select t_assert((select count(*) from recipe_ingredients ri join recipes r on r.id = ri.recipe_id where r.title = 'Chicken rice bowl') = 1,
  'failed edit keeps the old ingredients');
select t_expect_error($$update recipes set tags = array['Dinner'] where title = 'Chicken rice bowl'$$, 'uppercase tag blocked by constraint');
select t_expect_error($$update recipes set steps = array['ok', ''] where title = 'Chicken rice bowl'$$, 'blank step blocked by constraint');

-- Proteins + cuisine
select save_recipe((select id from recipes where title = 'Chicken rice bowl'), 'Chicken rice bowl', 3, 'bowl', array['dinner'],
  array['Cook everything.'], null,
  jsonb_build_array(jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'amount_grams', 300)),
  array['Chicken', ' chicken', 'eggs'], ' Greek ');
select t_assert((select proteins from recipes where title = 'Chicken rice bowl') = array['chicken', 'eggs'], 'proteins cleaned');
select t_assert((select cuisine from recipes where title = 'Chicken rice bowl') = 'greek', 'cuisine cleaned');
select t_assert((select count(*) from recipes where proteins @> array['chicken'] and cuisine = 'greek') = 1, 'protein + cuisine filter');
select t_expect_error($$update recipes set cuisine = 'Greek' where title = 'Chicken rice bowl'$$, 'uppercase cuisine blocked');

-- Favorites: your own (or a no-login profile's) only
insert into recipe_favorites (household_id, member_id, recipe_id)
select m.household_id, m.id, r.id from members m, recipes r where m.display_name = 'Wife' and r.title = 'Chicken rice bowl';
insert into recipe_favorites (household_id, member_id, recipe_id)
select m.household_id, m.id, r.id from members m, recipes r where m.display_name = 'Kid' and r.title = 'Chicken rice bowl';
select t_expect_error($$insert into recipe_favorites (household_id, member_id, recipe_id)
  select m.household_id, m.id, r.id from members m, recipes r where m.display_name = 'Cam' and r.title = 'Chicken rice bowl'$$,
  'wife cannot star for Cam');
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from recipe_favorites) = 2, 'Cam can see household stars');
delete from recipe_favorites where member_id = (select id from members where display_name = 'Wife');
select t_assert((select count(*) from recipe_favorites) = 2, 'Cam cannot remove the wife''s star');
select t_as('00000000-0000-0000-0000-00000000000b');

-- ---------- measured (liquid) foods ----------
insert into foods (household_id, name, source, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g)
select private.my_household_id(), 'Test syrup', 'manual', 'ml', 350, 0, 0, 110;
select t_assert((select measure from foods where name = 'Test syrup') = 'ml', 'member can add a measured food');
select t_expect_error($$update foods set measure = 'g' where name = 'Test syrup'$$, 'measure cannot be changed');
select t_expect_error($$insert into foods (household_id, name, source, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g) select private.my_household_id(), 'Too dense', 'manual', 350, 0, 0, 110$$, 'weighed foods keep the 100 g limit');
select t_expect_error($$insert into foods (household_id, name, source, measure, kcal_per_100g, protein_per_100g, fat_per_100g, carbs_per_100g) select private.my_household_id(), 'Bad measure', 'manual', 'cup', 1, 0, 0, 0$$, 'measure must be g or ml');

-- ---------- Eve still sees only her own data ----------
select t_as('00000000-0000-0000-0000-00000000000e');
select t_assert((select count(*) from foods) = 1 and (select name from foods) = 'Eve secret food', 'Eve data untouched by Cam');
select t_assert((select target_kcal from members) is null, 'Eve targets untouched by Cam');
select t_assert((select count(*) from recipe_favorites) = 0, 'Eve sees no favorites from A');
select t_assert((select count(*) from meal_plan_entries) = 0 and (select count(*) from target_history) = 0, 'Eve sees none of A''s plan or history');
select t_assert((select count(*) from grocery_needs(date '2027-01-01', date '2027-01-31')) = 0, 'Eve grocery list empty');
select t_assert((select count(*) from plan_conflicts(date '2027-01-04', date '2027-01-05', 3)) = 0, 'Eve sees no conflicts in A');
select t_assert(copy_plan_day(date '2027-01-04', date '2027-01-05', 3, 'overwrite') = 0, 'Eve cannot copy A''s day');

-- ---------- saved meals ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into t_vars select 'meal', save_saved_meal(null, ' Tacos ', 'plated', false, array['Dinner'],
  jsonb_build_array(
    jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'quantity_grams', 100,
      'display_amount', 4, 'display_unit', '1 shell', 'is_count', true),
    jsonb_build_object('recipe_id', (select id from recipes where title = 'Chicken rice bowl'), 'servings', 1, 'mode', 'same')),
  (select jsonb_agg(jsonb_build_object('member_id', id, 'multiplier', 0.75)) from members where display_name = 'Wife'));
select t_assert((select name = 'Tacos' and tags = array['dinner'] from saved_meals), 'saved meal stored and cleaned');
select t_assert((select count(*) from saved_meal_parts) = 2 and (select multiplier from saved_meal_portions) = 0.75, 'parts and usual portion stored');
select t_expect_error($$select save_saved_meal((select v::uuid from t_vars where k='meal'), 'Tacos', 'plated', false, '{}',
  jsonb_build_array(jsonb_build_object('food_id', (select id from foods where name = 'Pasta, dry'), 'quantity_grams', 100,
    'display_amount', 2.5, 'display_unit', '1 shell', 'is_count', true)))$$, 'counted item must be a whole number');
select t_assert((select count(*) from saved_meal_parts) = 2, 'failed edit keeps the old parts');
select t_expect_error($$select save_saved_meal(null, 'Empty', 'plated', false, '{}', '[]')$$, 'meal needs an item');
select t_expect_error($$select save_saved_meal(null, 'Stolen', 'plated', false, '{}',
  jsonb_build_array(jsonb_build_object('food_id', (select v::uuid from t_vars where k='eveFood'), 'quantity_grams', 10)))$$, 'cannot use another household food');
select t_expect_error($$delete from recipes where title = 'Chicken rice bowl'$$, 'recipe used in a saved meal cannot be deleted');
select t_expect_error($$update saved_meals set created_by = null$$, 'created_by not writable');
select t_as('00000000-0000-0000-0000-00000000000b');
select t_assert((select count(*) from saved_meals) = 1, 'wife sees the household meal');
select t_as('00000000-0000-0000-0000-00000000000e');
select t_assert((select count(*) from saved_meals) + (select count(*) from saved_meal_parts) + (select count(*) from saved_meal_portions) = 0,
  'another household sees no saved meals or portions');
select t_expect_error($$select save_saved_meal((select v::uuid from t_vars where k='meal'), 'Hijack', 'plated', false, '{}',
  jsonb_build_array(jsonb_build_object('food_id', (select id from foods limit 1), 'quantity_grams', 10)))$$, 'cannot edit another household meal');
select t_expect_error($$insert into saved_meal_portions select v::uuid, (select v::uuid from t_vars where k='meal'),
  (select v::uuid from t_vars where k='eveMember'), 1 from t_vars where k='hB'$$, 'cannot attach own portion to another household meal');

-- ---------- planner ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into t_vars select 'slot', id from meal_slots where name = 'Dinner';
insert into t_vars select 'snack', id from meal_slots where name = 'Snack';
insert into t_vars select 'wifeId', id from members where display_name = 'Wife';
insert into t_vars select 'camId', id from members where display_name = 'Cam';
create or replace function pg_temp.v(key text) returns uuid language sql as $$ select v::uuid from public.t_vars where k = key $$;

select t_assert(add_to_plan('2027-03-01', 2, pg_temp.v('slot'), array[pg_temp.v('camId'), pg_temp.v('wifeId')],
  pg_temp.v('meal'), null, null, null, 'add') = 4, 'meal added for 2 people x 2 days');
select t_assert((select quantity_grams from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('wifeId') and food_id is not null) = 75
  and (select quantity_grams from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('camId') and food_id is not null) = 100,
  'usual portion applied to scaling part');
select t_assert((select count(*) from meal_plan_entries where plan_date between '2027-03-01' and '2027-03-02' and part_mode = 'same' and servings = 1) = 4, 'same part not scaled');
select t_assert(add_to_plan('2027-03-01', 2, pg_temp.v('slot'), array[pg_temp.v('camId')], pg_temp.v('meal'), null, null, null, 'skip') = 0, 'skip leaves filled slots');
select add_to_plan('2027-03-01', 1, pg_temp.v('slot'), array[pg_temp.v('camId')], pg_temp.v('meal'), null, null, null, 'replace');
select t_assert((select count(*) from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('camId')) = 2, 'replace does not duplicate');
select change_plan_portion((select group_id from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('camId') limit 1), 0.5);
select t_assert((select quantity_grams from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('camId') and food_id is not null) = 50
  and (select servings from meal_plan_entries where plan_date = '2027-03-01' and member_id = pg_temp.v('camId') and recipe_id is not null) = 1, 'portion change moves only scaling parts');
select t_expect_error($$select add_to_plan('2027-03-01', 8, pg_temp.v('slot'), array[pg_temp.v('camId')], pg_temp.v('meal'), null, null, null, 'add')$$, '8 days blocked');

insert into daily_items (household_id, member_id, slot_id, food_id, quantity_grams)
select pg_temp.v('hA'), pg_temp.v('wifeId'), pg_temp.v('snack'), (select id from foods where name = 'Pasta, dry'), 28;
select fill_daily_items('2027-04-01', '2027-04-03');
select fill_daily_items('2027-04-01', '2027-04-03');
select t_assert((select count(*) from meal_plan_entries where daily_item_id is not null) = 3, 'daily item added once per day');
delete from meal_plan_entries where daily_item_id is not null and plan_date = '2027-04-02';
select fill_daily_items('2027-04-01', '2027-04-03');
select t_assert((select count(*) from meal_plan_entries where daily_item_id is not null) = 2, 'removed day stays removed');

select t_as('00000000-0000-0000-0000-00000000000e');
select t_assert((select count(*) from daily_items) + (select count(*) from daily_item_days) = 0, 'another household sees no daily items');
select t_expect_error($$select add_to_plan('2027-03-09', 1, pg_temp.v('slot'), array[pg_temp.v('camId')], pg_temp.v('meal'), null, null, null, 'add')$$, 'cannot plan into another household');
select fill_daily_items('2027-04-04', '2027-04-04');
select remove_daily_item((select daily_item_id from meal_plan_entries limit 1), '2027-01-01');
select change_plan_portion(gen_random_uuid(), 1);

select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from meal_plan_entries where daily_item_id is not null) = 2, 'outsider changed nothing');
select remove_daily_item((select id from daily_items), '2027-04-03');
select t_assert((select count(*) from meal_plan_entries where plan_date between '2027-04-01' and '2027-04-03') = 1
  and (select count(*) from daily_items) = 0, 'stopping a daily item keeps earlier days');
delete from saved_meals where id = pg_temp.v('meal');
select t_assert((select count(*) from meal_plan_entries where plan_date = '2027-03-02') = 4, 'deleting a meal keeps what was planned');

-- ---------- extra grocery items ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into grocery_extras (household_id, name) select private.my_household_id(), 'Paper towels';
update grocery_extras set bought = true;
select t_assert((select bought from grocery_extras where name = 'Paper towels'), 'member adds and ticks an extra item');
select t_expect_error($$insert into grocery_extras (household_id, name) select private.my_household_id(), '   '$$, 'blank item refused');
select t_as('00000000-0000-0000-0000-00000000000e');
select t_assert((select count(*) from grocery_extras) = 0, 'another household sees no extras');
select t_expect_error($$insert into grocery_extras (household_id, name) select v::uuid, 'x' from t_vars where k = 'hA'$$, 'cannot add to another household');
delete from grocery_extras;
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from grocery_extras) = 1, 'outsider cannot delete extras');

-- ---------- change what to buy for a trip ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into grocery_checks (household_id, list_start, food_id, buy_text, needed)
select private.my_household_id(), '2027-02-01', id, '1 box', 500 from foods where name = 'Pasta, dry';
select t_assert((select buy_text from grocery_checks where list_start = '2027-02-01') = '1 box', 'amount can be changed without ticking');
select t_expect_error($$update grocery_checks set buy_text = null where list_start = '2027-02-01'$$, 'an empty check row is refused');
select t_as('00000000-0000-0000-0000-00000000000e');
update grocery_checks set buy_text = '99 boxes';
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select buy_text from grocery_checks where list_start = '2027-02-01') = '1 box', 'outsider cannot change the amount');

-- ---------- tracking: confirm and skip ----------
select t_as('00000000-0000-0000-0000-00000000000a');
create temp table t_before as select food_id, needed_grams from grocery_needs(date '2027-01-04', date '2027-01-07');
select t_assert((select count(*) from t_before) > 0, 'there is something to shop for');
update meal_plan_entries set skipped_at = now() where plan_date between '2027-01-04' and '2027-01-07' and eaten_at is null;
select t_assert((select count(*) from meal_plan_nutrition where plan_date between '2027-01-04' and '2027-01-07' and not is_eaten) = 0, 'skipped meals stop counting');
select t_assert(coalesce((select sum(needed_grams) from grocery_needs(date '2027-01-04', date '2027-01-07')), 0) < (select sum(needed_grams) from t_before), 'skipped meals leave the grocery list');
select t_expect_error($$update meal_plan_entries set eaten_at = now() where skipped_at is not null$$, 'a meal cannot be both eaten and skipped');
update meal_plan_entries set skipped_at = null, eaten_at = now() where plan_date between '2027-01-04' and '2027-01-07';
select t_assert((select count(*) from meal_plan_entries where plan_date between '2027-01-04' and '2027-01-07' and eaten_kcal is null) = 0, 'confirming saves the macros');
update meal_plan_entries set eaten_at = null where plan_date between '2027-01-04' and '2027-01-07';
select t_as('00000000-0000-0000-0000-00000000000e');
update meal_plan_entries set skipped_at = now();
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from meal_plan_entries where skipped_at is not null) = 0, 'outsider cannot skip meals');
drop table t_before;

-- ---------- foods sold as a loaf, can, pack ----------
select t_as('00000000-0000-0000-0000-00000000000a');
update foods set pack_name = 'box', pack_count = 8, pack_item = 'serving' where name = 'Pasta, dry';
select t_assert((select pack_name from foods where name = 'Pasta, dry') = 'box', 'member sets how a food is sold');
select t_expect_error($$update foods set pack_item = null where name = 'Pasta, dry'$$, 'a count needs to say what is counted');
select t_as('00000000-0000-0000-0000-00000000000e');
update foods set pack_name = 'can' where name = 'Pasta, dry';
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select pack_name from foods where name = 'Pasta, dry') = 'box', 'outsider cannot change how a food is sold');

-- ---------- grocery trips ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into grocery_trips (household_id, start_date, end_date) select private.my_household_id(), '2027-01-04', '2027-01-07';
select t_assert((select count(*) from grocery_trips) = 1, 'member records a trip');
select t_expect_error($$insert into grocery_trips (household_id, start_date, end_date) select private.my_household_id(), '2027-01-07', '2027-01-04'$$, 'trip cannot end before it starts');
insert into grocery_checks (household_id, list_start, food_id, status, needed)
select private.my_household_id(), '2027-01-08', id, 'have', 500 from foods where name = 'Pasta, dry';
select t_assert((select needed from grocery_checks where list_start = '2027-01-08') = 500, 'check remembers the amount');
select t_as('00000000-0000-0000-0000-00000000000e');
select t_assert((select count(*) from grocery_trips) = 0, 'another household sees no trips');
select t_expect_error($$insert into grocery_trips (household_id, start_date, end_date) select v::uuid, '2027-01-04', '2027-01-07' from t_vars where k = 'hA'$$, 'cannot record a trip for another household');
delete from grocery_trips;
select t_as('00000000-0000-0000-0000-00000000000a');
select t_assert((select count(*) from grocery_trips) = 1, 'outsider cannot delete a trip');

-- ---------- splitting a combo recipe ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into t_vars select 'combo', save_recipe(null, 'Combo plate', 4, 'serving', '{dinner}', '{Cook A,Cook B,Plate it}', null,
  (select jsonb_agg(jsonb_build_object('food_id', id, 'amount_grams', 100)) from (select id from foods where household_id = private.my_household_id() order by name limit 2) f))::text;
select t_expect_error($$select split_recipe((select v::uuid from t_vars where k = 'combo'), '[{"name":"A","positions":[0]},{"name":"B","positions":[0]}]', '[]', true)$$, 'every ingredient goes to exactly one part');
select t_expect_error($$select split_recipe((select v::uuid from t_vars where k = 'combo'), '[{"name":"A","positions":[0]},{"name":"","positions":[1]}]', '[]', true)$$, 'a part needs a name');
select t_assert((select count(*) from recipes where title = 'A') = 0, 'a failed split saves nothing');
select t_as('00000000-0000-0000-0000-00000000000e');
select t_expect_error($$select split_recipe((select v::uuid from t_vars where k = 'combo'), '[{"name":"A","positions":[0]},{"name":"B","positions":[1]}]', '[]', true)$$, 'another household cannot split it');
select t_as('00000000-0000-0000-0000-00000000000a');
select split_recipe((select v::uuid from t_vars where k = 'combo'),
  '[{"name":"Part A","positions":[0],"steps":[0,2]},{"name":"Part B","positions":[1],"steps":[1,2]}]',
  '[{"name":"A and B","parts":[0,1]},{"name":"A only","parts":[0]}]', true);
select t_assert((select steps from recipes where title = 'Part A') = '{Cook A,Plate it}', 'part keeps its own steps');
select t_assert((select base_servings from recipes where title = 'Part B') = 4, 'part keeps the servings');
select t_assert((select count(*) from saved_meal_parts p join saved_meals m on m.id = p.saved_meal_id where m.name in ('A and B', 'A only')) = 3, 'meals combine the parts');
select t_assert((select archived from recipes where title = 'Combo plate'), 'original is hidden, not deleted');

-- ---------- Editing one planned dish ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, recipe_id, servings)
select m.household_id, m.id, date '2032-05-05', s.id, r.id, 1
  from members m, meal_slots s, recipes r where m.display_name = 'Cam' and s.name = 'Dinner' and r.title = 'Part A';
insert into t_vars select 'editId', id::text from meal_plan_entries where plan_date = date '2032-05-05';
insert into t_vars select 'editItems', jsonb_agg(jsonb_build_object('food_id', i.food_id, 'grams', 40, 'from_recipe_id', i.recipe_id)
    order by i.position)::text
  from recipe_ingredients i join recipes r on r.id = i.recipe_id where r.title = 'Part A';
select t_as('00000000-0000-0000-0000-00000000000e');
select t_expect_error($$select set_planned_items(array[(select v::uuid from t_vars where k = 'editId')], '[]')$$, 'another household cannot edit a planned dish');
select t_as('00000000-0000-0000-0000-00000000000a');
select t_expect_error($$select set_planned_items(array[(select v::uuid from t_vars where k = 'editId')],
  jsonb_build_array(jsonb_build_object('food_id', (select v from t_vars where k = 'eveFood'), 'grams', 10)))$$, 'cannot add another household''s food');
select t_assert((select count(*) from meal_plan_entries where plan_date = date '2032-05-05' and recipe_id is not null) = 1, 'a failed edit changes nothing');
select set_planned_items(array[(select v::uuid from t_vars where k = 'editId')], (select v::jsonb from t_vars where k = 'editItems'));
select t_assert((select count(*) = 1 and bool_and(quantity_grams = 40 and from_recipe_id is not null and recipe_id is null)
  from meal_plan_entries where plan_date = date '2032-05-05'), 'recipe became editable food rows');
select set_planned_items(array(select id from meal_plan_entries where plan_date = date '2032-05-05'), '[]');
select t_assert((select count(*) from meal_plan_entries where plan_date = date '2032-05-05') = 0, 'an empty list removes the dish');

-- ---------- Moving planned food to another day ----------
select t_as('00000000-0000-0000-0000-00000000000a');
insert into meal_plan_entries (household_id, member_id, plan_date, slot_id, recipe_id, servings)
select m.household_id, m.id, v.d, s.id, r.id, v.n
  from members m, meal_slots s, recipes r, (values (date '2033-03-07', 1), (date '2033-03-09', 2)) v(d, n)
 where m.display_name = 'Cam' and s.name = 'Dinner' and r.title = 'Part A';
insert into t_vars select 'cam', id::text from members where display_name = 'Cam';
select t_as('00000000-0000-0000-0000-00000000000e');
select t_expect_error($$select move_planned('2033-03-07', '2033-03-09', null, array[(select v::uuid from t_vars where k = 'cam')], 'replace')$$, 'another household cannot move our food');
select t_as('00000000-0000-0000-0000-00000000000a');
select move_planned('2033-03-07', '2033-03-09', null, array[(select v::uuid from t_vars where k = 'cam')], 'swap');
select t_assert((select servings from meal_plan_entries where plan_date = date '2033-03-09') = 1
  and (select servings from meal_plan_entries where plan_date = date '2033-03-07') = 2, 'swap trades the two days');
select move_planned('2033-03-09', '2033-03-07', null, array[(select v::uuid from t_vars where k = 'cam')], 'replace');
select t_assert((select count(*) = 1 and sum(servings) = 1 from meal_plan_entries where plan_date in (date '2033-03-07', date '2033-03-09')), 'replace removes what was there');
select t_expect_error($$select move_planned('2033-03-09', '2033-03-07', null, array[(select v::uuid from t_vars where k = 'cam')], 'swap')$$, 'an empty day has nothing to move');
delete from meal_plan_entries where plan_date = date '2033-03-07';

-- ---------- Regenerating the code locks out the old one ----------
select t_as('00000000-0000-0000-0000-00000000000a');
select regenerate_invite_code();
select t_as('00000000-0000-0000-0000-00000000000f');
select t_expect_error($$select join_household(v, 'Late') from t_vars where k = 'codeA'$$, 'old invite code no longer works');

-- ---------- anon role gets nothing ----------
reset role;
set role anon;
select t_expect_error($$select count(*) from foods$$, 'anon cannot read foods');
select t_expect_error($$select create_household('x','y')$$, 'anon cannot call RPCs');
reset role;

select 'ALL PASSED' as result;
