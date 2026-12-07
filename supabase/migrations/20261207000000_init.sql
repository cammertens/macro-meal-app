-- =====================================================================
-- Macro Meal App: initial schema, row-level security, and RPCs
-- Target: Supabase (Postgres 15+). Paste into the SQL editor, or run
-- `supabase db push` with the Supabase CLI.
--
-- Rules this file enforces:
--   * Every row of household data carries household_id.
--   * A login belongs to at most one household (members.user_id unique).
--   * Row-level security: you can read and write only rows of your own
--     household. Cross-household references are impossible because child
--     rows use composite foreign keys (id, household_id).
--   * Storage is always grams. Display units are converted in the app.
--   * Up to 8 members per household.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- households
-- ---------------------------------------------------------------------

create table public.households (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (char_length(name) between 1 and 80),
  -- Never expires. Any member can replace it with regenerate_invite_code().
  invite_code         text not null unique,
  week_start_day      smallint not null default 0 check (week_start_day in (0, 1)), -- 0 = Sunday, 1 = Monday
  unit_system         text not null default 'us' check (unit_system in ('us', 'metric')),
  -- Solver acceptance band (decided: +/-5% kcal, +/-10 g per macro).
  kcal_tolerance_pct  numeric(4,1) not null default 5  check (kcal_tolerance_pct > 0 and kcal_tolerance_pct <= 50),
  macro_tolerance_g   numeric(5,1) not null default 10 check (macro_tolerance_g > 0 and macro_tolerance_g <= 100),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger households_updated_at before update on public.households
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- members (people in a household; a member may or may not have a login)
-- ---------------------------------------------------------------------

create table public.members (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households(id) on delete cascade,
  user_id           uuid unique references auth.users(id) on delete set null,
  role              text not null default 'member' check (role in ('owner', 'member')),
  display_name      text not null check (char_length(display_name) between 1 and 40),
  sort_order        smallint not null default 0,

  -- Calculator inputs (estimates only; see macro-calculators.md)
  formula_sex       text check (formula_sex in ('male', 'female')),
  birth_date        date check (birth_date > date '1900-01-01'),
  height_cm         numeric(5,1) check (height_cm between 50 and 272),
  activity_level    text not null default 'sedentary'
                      check (activity_level in ('sedentary', 'light', 'moderate', 'very', 'extra')),
  body_fat_pct      numeric(4,1) check (body_fat_pct > 2 and body_fat_pct < 75),
  bmr_method        text not null default 'mifflin'
                      check (bmr_method in ('mifflin', 'harris_benedict', 'katch_mcardle', 'manual')),
  manual_bmr_kcal   integer check (manual_bmr_kcal between 500 and 5000),

  -- Targets (user-set; the app never infers cut/bulk)
  target_kcal       integer check (target_kcal between 0 and 10000),
  target_protein_g  integer check (target_protein_g between 0 and 1000),
  target_fat_g      integer check (target_fat_g between 0 and 1000),
  target_carbs_g    integer check (target_carbs_g between 0 and 2000),
  goal_label        text check (char_length(goal_label) <= 40),

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  unique (id, household_id),
  constraint katch_needs_body_fat check (bmr_method <> 'katch_mcardle' or body_fat_pct is not null),
  constraint manual_needs_bmr     check (bmr_method <> 'manual' or manual_bmr_kcal is not null),
  constraint login_member_role    check (role = 'member' or user_id is not null)
);

create index members_household_idx on public.members (household_id);

create trigger members_updated_at before update on public.members
  for each row execute function private.set_updated_at();

-- Cap a household at 8 members. Locks the household row so two
-- simultaneous inserts can't both slip past the count.
create or replace function private.enforce_member_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform 1 from public.households where id = new.household_id for update;
  select count(*) into n from public.members where household_id = new.household_id;
  if n >= 8 then
    raise exception 'A household can have at most 8 members' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger members_cap before insert on public.members
  for each row execute function private.enforce_member_cap();

-- The household the signed-in user belongs to (or null).
-- SECURITY DEFINER so policies on members don't recurse into themselves.
create or replace function private.my_household_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select household_id from public.members where user_id = auth.uid()
$$;

grant execute on function private.my_household_id() to authenticated;

-- ---------------------------------------------------------------------
-- target_history (append-only, written by trigger)
-- ---------------------------------------------------------------------

create table public.target_history (
  id            bigint generated always as identity primary key,
  household_id  uuid not null,
  member_id     uuid not null,
  field         text not null,
  old_value     text,
  new_value     text,
  changed_by    uuid references auth.users(id) on delete set null,
  changed_at    timestamptz not null default now(),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);

create index target_history_member_idx on public.target_history (member_id, changed_at desc);

create or replace function private.log_target_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  n jsonb := to_jsonb(new);
  f text;
begin
  foreach f in array array['target_kcal', 'target_protein_g', 'target_fat_g', 'target_carbs_g', 'goal_label'] loop
    if (o -> f) is distinct from (n -> f) and not (tg_op = 'INSERT' and n ->> f is null) then
      insert into public.target_history (household_id, member_id, field, old_value, new_value, changed_by)
      values (new.household_id, new.id, f, o ->> f, n ->> f, auth.uid());
    end if;
  end loop;
  return null;
end;
$$;

create trigger members_target_history after insert or update on public.members
  for each row execute function private.log_target_changes();

-- ---------------------------------------------------------------------
-- weight_logs (powers the weekly weight trend and workout burn)
-- ---------------------------------------------------------------------

create table public.weight_logs (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null,
  member_id     uuid not null,
  logged_on     date not null default current_date,
  weight_kg     numeric(5,2) not null check (weight_kg between 20 and 400),
  created_at    timestamptz not null default now(),
  unique (member_id, logged_on),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);

create index weight_logs_household_idx on public.weight_logs (household_id, logged_on);

-- ---------------------------------------------------------------------
-- foods + food_portions
-- ---------------------------------------------------------------------

create table public.foods (
  id                 uuid primary key default gen_random_uuid(),
  household_id       uuid not null references public.households(id) on delete cascade,
  name               text not null check (char_length(name) between 1 and 120),
  brand              text check (char_length(brand) <= 80),
  fdc_id             integer,                      -- USDA FoodData Central id
  source             text not null check (source in ('usda', 'ai', 'manual')),
  kcal_per_100g      numeric(6,1) not null check (kcal_per_100g between 0 and 900),
  protein_per_100g   numeric(5,2) not null check (protein_per_100g between 0 and 100),
  fat_per_100g       numeric(5,2) not null check (fat_per_100g between 0 and 100),
  carbs_per_100g     numeric(5,2) not null check (carbs_per_100g between 0 and 100),
  fiber_per_100g     numeric(5,2) check (fiber_per_100g between 0 and 100),
  aisle              text not null default 'other' check (aisle in (
                       'produce', 'meat_seafood', 'dairy_eggs', 'bakery', 'deli', 'frozen',
                       'pantry', 'canned', 'baking_spices', 'snacks', 'beverages',
                       'condiments', 'breakfast', 'international', 'household', 'other')),
  -- What a store sells it in, for grocery rounding (e.g. 453.6 g, "1 lb pack")
  package_grams      numeric(8,1) check (package_grams > 0),
  package_label      text check (char_length(package_label) <= 40),
  archived           boolean not null default false,
  created_by         uuid default auth.uid() references auth.users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, household_id),
  unique (household_id, fdc_id),
  constraint macro_grams_fit check (protein_per_100g + fat_per_100g + carbs_per_100g <= 101)
);

-- "Hot Cheetos is entered once": one food per name+brand per household.
create unique index foods_name_unique
  on public.foods (household_id, lower(name), lower(coalesce(brand, '')));

create trigger foods_updated_at before update on public.foods
  for each row execute function private.set_updated_at();

-- Named portions: the standard serving ("1 bag"), plus volume measures
-- ("1 cup" = 128 g) that let the app show cups/tbsp for this food.
create table public.food_portions (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null,
  food_id       uuid not null,
  label         text not null check (char_length(label) between 1 and 40),
  grams         numeric(8,2) not null check (grams > 0),
  source        text not null check (source in ('usda', 'ai', 'manual')),
  is_default    boolean not null default false,  -- the food's standard serving
  confirmed     boolean not null default true,   -- AI suggestions start unconfirmed
  created_at    timestamptz not null default now(),
  unique (food_id, label),
  foreign key (food_id, household_id) references public.foods(id, household_id) on delete cascade,
  constraint default_must_be_confirmed check (not (is_default and not confirmed))
);

create unique index food_portions_one_default on public.food_portions (food_id) where is_default;

-- ---------------------------------------------------------------------
-- recipes + recipe_ingredients
-- ---------------------------------------------------------------------

create table public.recipes (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households(id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 120),
  base_servings  numeric(5,2) not null check (base_servings > 0 and base_servings <= 100),
  serving_label  text not null default 'serving' check (char_length(serving_label) <= 40),
  steps          text[] not null default '{}',
  source_url     text check (source_url ~* '^https?://'),
  archived       boolean not null default false,
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, household_id)
);

create index recipes_household_idx on public.recipes (household_id, lower(title));

create trigger recipes_updated_at before update on public.recipes
  for each row execute function private.set_updated_at();

-- Every ingredient must resolve to a food with an amount, otherwise it
-- can't be counted or put on the grocery list (import asks for amounts).
create table public.recipe_ingredients (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null,
  recipe_id       uuid not null,
  food_id         uuid not null,
  position        smallint not null check (position >= 0),
  amount_grams    numeric(8,2) not null check (amount_grams > 0),
  display_amount  numeric(8,3) check (display_amount > 0),  -- what the recipe said, e.g. 2
  display_unit    text check (char_length(display_unit) <= 20), -- e.g. 'cup'
  original_text   text check (char_length(original_text) <= 300),
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete cascade,
  foreign key (food_id, household_id)   references public.foods(id, household_id) on delete restrict
);

create index recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_id, position);
create index recipe_ingredients_food_idx on public.recipe_ingredients (food_id);

-- ---------------------------------------------------------------------
-- meal_slots (Breakfast, Lunch, Dinner, Snack by default)
-- ---------------------------------------------------------------------

create table public.meal_slots (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 30),
  position      smallint not null default 0,
  unique (household_id, name),
  unique (id, household_id)
);

-- ---------------------------------------------------------------------
-- meal_plan_entries: one row per person per item per slot per day.
-- A recipe entry stores servings; a single-food entry stores grams.
-- When marked eaten, macros are snapshotted so later recipe edits don't
-- rewrite history.
-- ---------------------------------------------------------------------

create table public.meal_plan_entries (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid not null,
  member_id        uuid not null,
  plan_date        date not null,
  slot_id          uuid not null,
  recipe_id        uuid,
  food_id          uuid,
  servings         numeric(6,2) check (servings > 0 and servings <= 50),
  quantity_grams   numeric(8,2) check (quantity_grams > 0 and quantity_grams <= 10000),
  eaten_at         timestamptz,
  eaten_kcal       numeric(7,1),
  eaten_protein_g  numeric(6,1),
  eaten_fat_g      numeric(6,1),
  eaten_carbs_g    numeric(6,1),
  batch_id         uuid,  -- set when created by "repeat for N days"
  created_by       uuid default auth.uid() references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade,
  foreign key (slot_id, household_id)   references public.meal_slots(id, household_id) on delete restrict,
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete restrict,
  foreign key (food_id, household_id)   references public.foods(id, household_id) on delete restrict,
  constraint recipe_xor_food check (
    (recipe_id is not null and food_id is null and servings is not null and quantity_grams is null)
    or
    (food_id is not null and recipe_id is null and quantity_grams is not null and servings is null)
  ),
  constraint eaten_snapshot_consistent check ((eaten_at is null) = (eaten_kcal is null))
);

create index meal_plan_household_date_idx on public.meal_plan_entries (household_id, plan_date);
create index meal_plan_member_date_idx on public.meal_plan_entries (member_id, plan_date);

create trigger meal_plan_updated_at before update on public.meal_plan_entries
  for each row execute function private.set_updated_at();

-- Live macros for a recipe entry or food entry. Runs as the caller, so
-- row-level security still applies.
create or replace function private.entry_macros(
  p_recipe_id uuid, p_servings numeric, p_food_id uuid, p_grams numeric,
  out kcal numeric, out protein_g numeric, out fat_g numeric, out carbs_g numeric)
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_food_id is not null then
    select f.kcal_per_100g * p_grams / 100, f.protein_per_100g * p_grams / 100,
           f.fat_per_100g * p_grams / 100,  f.carbs_per_100g * p_grams / 100
      into kcal, protein_g, fat_g, carbs_g
      from public.foods f where f.id = p_food_id;
  else
    select coalesce(sum(ri.amount_grams * f.kcal_per_100g / 100), 0)    / r.base_servings * p_servings,
           coalesce(sum(ri.amount_grams * f.protein_per_100g / 100), 0) / r.base_servings * p_servings,
           coalesce(sum(ri.amount_grams * f.fat_per_100g / 100), 0)     / r.base_servings * p_servings,
           coalesce(sum(ri.amount_grams * f.carbs_per_100g / 100), 0)   / r.base_servings * p_servings
      into kcal, protein_g, fat_g, carbs_g
      from public.recipes r
      left join public.recipe_ingredients ri on ri.recipe_id = r.id
      left join public.foods f on f.id = ri.food_id
     where r.id = p_recipe_id
     group by r.base_servings;
  end if;
end;
$$;

grant execute on function private.entry_macros(uuid, numeric, uuid, numeric) to authenticated;

create or replace function private.snapshot_eaten()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  m record;
begin
  if new.eaten_at is null then
    new.eaten_kcal := null; new.eaten_protein_g := null; new.eaten_fat_g := null; new.eaten_carbs_g := null;
  elsif tg_op = 'INSERT'
     or old.eaten_at is null
     or new.servings is distinct from old.servings
     or new.quantity_grams is distinct from old.quantity_grams
     or new.recipe_id is distinct from old.recipe_id
     or new.food_id is distinct from old.food_id then
    select * into m from private.entry_macros(new.recipe_id, new.servings, new.food_id, new.quantity_grams);
    new.eaten_kcal := round(coalesce(m.kcal, 0), 1);
    new.eaten_protein_g := round(coalesce(m.protein_g, 0), 1);
    new.eaten_fat_g := round(coalesce(m.fat_g, 0), 1);
    new.eaten_carbs_g := round(coalesce(m.carbs_g, 0), 1);
  end if;
  return new;
end;
$$;

create trigger meal_plan_snapshot before insert or update on public.meal_plan_entries
  for each row execute function private.snapshot_eaten();

-- ---------------------------------------------------------------------
-- activity_presets (global, read-only) + workouts
-- ---------------------------------------------------------------------

create table public.activity_presets (
  id               smallint generated always as identity primary key,
  name             text not null unique,
  category         text not null check (category in ('cardio', 'strength_mobility', 'sports', 'daily')),
  -- NULL until filled from the Compendium of Physical Activities. Do not guess.
  met              numeric(4,1) check (met > 0 and met < 25),
  compendium_code  text,
  sort_order       smallint not null default 0
);

create table public.workouts (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null,
  member_id       uuid not null,
  performed_on    date not null default current_date,
  preset_id       smallint not null references public.activity_presets(id),
  minutes         integer not null check (minutes between 1 and 600),
  -- Filled by trigger: MET x latest body weight (kg) x minutes / 60.
  met_used        numeric(4,1),
  weight_kg_used  numeric(5,2),
  kcal_burned     numeric(6,1),
  notes           text check (char_length(notes) <= 200),
  created_at      timestamptz not null default now(),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);

create index workouts_member_date_idx on public.workouts (member_id, performed_on);

create or replace function private.compute_workout_burn()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select p.met into new.met_used from public.activity_presets p where p.id = new.preset_id;

  -- Latest weight on or before the workout date; else the earliest after it.
  select w.weight_kg into new.weight_kg_used
    from public.weight_logs w
   where w.member_id = new.member_id
   order by (w.logged_on > new.performed_on), abs(w.logged_on - new.performed_on)
   limit 1;

  if new.met_used is not null and new.weight_kg_used is not null then
    new.kcal_burned := round(new.met_used * new.weight_kg_used * new.minutes / 60.0, 1);
  else
    new.kcal_burned := null;  -- app shows "add your weight" / "MET not set yet"
  end if;
  return new;
end;
$$;

create trigger workouts_burn before insert or update of preset_id, minutes, member_id, performed_on
  on public.workouts for each row execute function private.compute_workout_burn();

-- ---------------------------------------------------------------------
-- Grocery state. The list itself is computed (grocery_needs) so it can
-- never go stale; only pantry staples and check-offs are stored.
-- ---------------------------------------------------------------------

create table public.pantry_staples (
  household_id  uuid not null,
  food_id       uuid not null,
  primary key (household_id, food_id),
  foreign key (food_id, household_id) references public.foods(id, household_id) on delete cascade
);

create table public.grocery_checks (
  household_id  uuid not null,
  list_start    date not null,
  food_id       uuid not null,
  status        text not null check (status in ('have', 'bought')),
  updated_by    uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  primary key (household_id, list_start, food_id),
  foreign key (food_id, household_id) references public.foods(id, household_id) on delete cascade
);

-- =====================================================================
-- Views (security_invoker so row-level security applies to the caller)
-- =====================================================================

create view public.recipe_nutrition with (security_invoker = true) as
select r.id as recipe_id,
       r.household_id,
       r.base_servings,
       coalesce(sum(ri.amount_grams), 0)                               as total_grams,
       round(coalesce(sum(ri.amount_grams * f.kcal_per_100g / 100), 0), 1)    as total_kcal,
       round(coalesce(sum(ri.amount_grams * f.protein_per_100g / 100), 0), 1) as total_protein_g,
       round(coalesce(sum(ri.amount_grams * f.fat_per_100g / 100), 0), 1)     as total_fat_g,
       round(coalesce(sum(ri.amount_grams * f.carbs_per_100g / 100), 0), 1)   as total_carbs_g,
       round(coalesce(sum(ri.amount_grams * f.kcal_per_100g / 100), 0) / r.base_servings, 1)    as serving_kcal,
       round(coalesce(sum(ri.amount_grams * f.protein_per_100g / 100), 0) / r.base_servings, 1) as serving_protein_g,
       round(coalesce(sum(ri.amount_grams * f.fat_per_100g / 100), 0) / r.base_servings, 1)     as serving_fat_g,
       round(coalesce(sum(ri.amount_grams * f.carbs_per_100g / 100), 0) / r.base_servings, 1)   as serving_carbs_g
  from public.recipes r
  left join public.recipe_ingredients ri on ri.recipe_id = r.id
  left join public.foods f on f.id = ri.food_id
 group by r.id;

-- Per-entry macros: eaten snapshot if eaten, otherwise live values.
create view public.meal_plan_nutrition with (security_invoker = true) as
select e.id as entry_id, e.household_id, e.member_id, e.plan_date, e.slot_id,
       e.eaten_at is not null as is_eaten,
       coalesce(e.eaten_kcal,      round(m.kcal, 1))      as kcal,
       coalesce(e.eaten_protein_g, round(m.protein_g, 1)) as protein_g,
       coalesce(e.eaten_fat_g,     round(m.fat_g, 1))     as fat_g,
       coalesce(e.eaten_carbs_g,   round(m.carbs_g, 1))   as carbs_g
  from public.meal_plan_entries e
  cross join lateral private.entry_macros(e.recipe_id, e.servings, e.food_id, e.quantity_grams) m;

-- =====================================================================
-- Row-level security
-- =====================================================================

alter table public.households         enable row level security;
alter table public.members            enable row level security;
alter table public.target_history     enable row level security;
alter table public.weight_logs        enable row level security;
alter table public.foods              enable row level security;
alter table public.food_portions      enable row level security;
alter table public.recipes            enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.meal_slots         enable row level security;
alter table public.meal_plan_entries  enable row level security;
alter table public.activity_presets   enable row level security;
alter table public.workouts           enable row level security;
alter table public.pantry_staples     enable row level security;
alter table public.grocery_checks     enable row level security;

-- Start from nothing, then grant exactly what the app needs.
revoke all on all tables in schema public from anon, authenticated;

-- households: read and edit settings; create/join only through RPCs.
grant select on public.households to authenticated;
grant update (name, week_start_day, unit_system, kcal_tolerance_pct, macro_tolerance_g)
  on public.households to authenticated;

create policy households_select on public.households for select to authenticated
  using (id = (select private.my_household_id()));
create policy households_update on public.households for update to authenticated
  using (id = (select private.my_household_id()))
  with check (id = (select private.my_household_id()));

-- members: everyone in the household can see and edit everyone (decided).
-- user_id, role and household_id can't be changed from the app.
-- New rows from the app are profile-only members (no login), e.g. a kid.
grant select, delete on public.members to authenticated;
grant insert (household_id, display_name, sort_order, formula_sex, birth_date, height_cm,
              activity_level, body_fat_pct, bmr_method, manual_bmr_kcal,
              target_kcal, target_protein_g, target_fat_g, target_carbs_g, goal_label)
  on public.members to authenticated;
grant update (display_name, sort_order, formula_sex, birth_date, height_cm,
              activity_level, body_fat_pct, bmr_method, manual_bmr_kcal,
              target_kcal, target_protein_g, target_fat_g, target_carbs_g, goal_label)
  on public.members to authenticated;

create policy members_select on public.members for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy members_insert on public.members for insert to authenticated
  with check (household_id = (select private.my_household_id()) and user_id is null and role = 'member');
create policy members_update on public.members for update to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
-- Only profile-only members can be deleted from the app; logins leave via a future RPC.
create policy members_delete on public.members for delete to authenticated
  using (household_id = (select private.my_household_id()) and user_id is null);

-- target_history: read-only (the trigger writes it).
grant select on public.target_history to authenticated;
create policy target_history_select on public.target_history for select to authenticated
  using (household_id = (select private.my_household_id()));

-- activity_presets: global read-only list.
grant select on public.activity_presets to authenticated;
create policy activity_presets_select on public.activity_presets for select to authenticated
  using (true);

-- Everything else: full access inside your own household.
do $$
declare
  t text;
begin
  foreach t in array array['weight_logs', 'foods', 'food_portions', 'recipes', 'recipe_ingredients',
                           'meal_slots', 'meal_plan_entries', 'workouts', 'pantry_staples', 'grocery_checks'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (household_id = (select private.my_household_id()))
         with check (household_id = (select private.my_household_id()))',
      t || '_household', t);
  end loop;
end;
$$;

-- created_by is filled from the login; the app can't set it.
revoke insert, update on public.foods, public.recipes from authenticated;
grant insert (household_id, name, brand, fdc_id, source, kcal_per_100g, protein_per_100g, fat_per_100g,
              carbs_per_100g, fiber_per_100g, aisle, package_grams, package_label, archived)
  on public.foods to authenticated;
grant update (name, brand, fdc_id, source, kcal_per_100g, protein_per_100g, fat_per_100g,
              carbs_per_100g, fiber_per_100g, aisle, package_grams, package_label, archived)
  on public.foods to authenticated;
grant insert (household_id, title, base_servings, serving_label, steps, source_url, archived)
  on public.recipes to authenticated;
grant update (title, base_servings, serving_label, steps, source_url, archived)
  on public.recipes to authenticated;

-- Computed columns on workouts are trigger-owned; the app can't set them.
revoke insert, update on public.workouts from authenticated;
grant insert (household_id, member_id, performed_on, preset_id, minutes, notes) on public.workouts to authenticated;
grant update (performed_on, preset_id, minutes, notes) on public.workouts to authenticated;

-- Eaten snapshot columns are trigger-owned too.
revoke insert, update on public.meal_plan_entries from authenticated;
grant insert (household_id, member_id, plan_date, slot_id, recipe_id, food_id, servings,
              quantity_grams, eaten_at, batch_id)
  on public.meal_plan_entries to authenticated;
grant update (plan_date, slot_id, recipe_id, food_id, servings, quantity_grams, eaten_at)
  on public.meal_plan_entries to authenticated;

grant select on public.recipe_nutrition, public.meal_plan_nutrition to authenticated;

-- =====================================================================
-- RPCs (callable from the app with supabase.rpc)
-- =====================================================================

-- 8 characters from an alphabet without look-alikes (no I, L, O, 0, 1).
create or replace function private.new_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea;
  code text;
  i int;
begin
  loop
    bytes := extensions.gen_random_bytes(8);
    code := '';
    for i in 0..7 loop
      code := code || substr(alphabet, (get_byte(bytes, i) % 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.households where invite_code = code);
  end loop;
  return code;
end;
$$;

create or replace function public.create_household(p_household_name text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hid uuid;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.members where user_id = uid) then
    raise exception 'You already belong to a household' using errcode = 'unique_violation';
  end if;

  insert into public.households (name, invite_code)
  values (trim(p_household_name), private.new_invite_code())
  returning id into hid;

  insert into public.members (household_id, user_id, role, display_name)
  values (hid, uid, 'owner', trim(p_display_name));

  insert into public.meal_slots (household_id, name, position)
  values (hid, 'Breakfast', 0), (hid, 'Lunch', 1), (hid, 'Dinner', 2), (hid, 'Snack', 3);

  return hid;
end;
$$;

create or replace function public.join_household(p_invite_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hid uuid;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if exists (select 1 from public.members where user_id = uid) then
    raise exception 'You already belong to a household' using errcode = 'unique_violation';
  end if;

  select id into hid from public.households
   where invite_code = upper(regexp_replace(coalesce(p_invite_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if hid is null then
    raise exception 'That invite code did not match a household' using errcode = 'no_data_found';
  end if;

  insert into public.members (household_id, user_id, role, display_name)
  values (hid, uid, 'member', trim(p_display_name));  -- cap trigger enforces 8

  return hid;
end;
$$;

create or replace function public.regenerate_invite_code()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  code text;
begin
  if hid is null then
    raise exception 'You are not in a household' using errcode = '42501';
  end if;
  code := private.new_invite_code();
  update public.households set invite_code = code where id = hid;
  return code;
end;
$$;

-- Which target (date, member, slot) cells already have food, so the UI can
-- ask "skip or overwrite?" before copying.
create or replace function public.plan_conflicts(
  p_source_date date, p_start_date date, p_days int, p_member_ids uuid[] default null)
returns table (plan_date date, member_id uuid, slot_id uuid, entry_count int, eaten_count int)
language sql
stable
set search_path = ''
as $$
  with src as (
    select distinct e.member_id, e.slot_id
      from public.meal_plan_entries e
     where e.household_id = private.my_household_id()
       and e.plan_date = p_source_date
       and (p_member_ids is null or e.member_id = any (p_member_ids))
  ), targets as (
    select (p_start_date + g)::date as d
      from generate_series(0, least(greatest(p_days, 1), 7) - 1) g
     where (p_start_date + g)::date <> p_source_date
  )
  select t.d, s.member_id, s.slot_id, count(*)::int,
         count(*) filter (where e.eaten_at is not null)::int
    from targets t
    cross join src s
    join public.meal_plan_entries e
      on e.household_id = private.my_household_id()
     and e.plan_date = t.d and e.member_id = s.member_id and e.slot_id = s.slot_id
   group by t.d, s.member_id, s.slot_id
   order by 1, 2, 3
$$;

-- "Repeat for N days". Works per (day, person, slot):
--   skip      -> a slot that already has anything is left alone
--   overwrite -> the slot is replaced, unless something in it is already
--                marked eaten (history is never deleted by a copy)
-- The source day itself is never touched. Eaten state is not copied.
create or replace function public.copy_plan_day(
  p_source_date date, p_start_date date, p_days int, p_mode text, p_member_ids uuid[] default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  batch uuid := gen_random_uuid();
  inserted int;
begin
  if hid is null then
    raise exception 'You are not in a household' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 7 then
    raise exception 'Days must be between 1 and 7' using errcode = 'check_violation';
  end if;
  if p_mode not in ('skip', 'overwrite') then
    raise exception 'Mode must be skip or overwrite' using errcode = 'check_violation';
  end if;

  create temp table _cells on commit drop as
  select t.d as plan_date, s.member_id, s.slot_id
    from (select (p_start_date + g)::date as d from generate_series(0, p_days - 1) g) t
    cross join (select distinct e.member_id, e.slot_id
                  from public.meal_plan_entries e
                 where e.household_id = hid and e.plan_date = p_source_date
                   and (p_member_ids is null or e.member_id = any (p_member_ids))) s
   where t.d <> p_source_date;

  if p_mode = 'skip' then
    delete from _cells c using public.meal_plan_entries e
     where e.household_id = hid and e.plan_date = c.plan_date
       and e.member_id = c.member_id and e.slot_id = c.slot_id;
  else
    delete from _cells c using public.meal_plan_entries e
     where e.household_id = hid and e.plan_date = c.plan_date
       and e.member_id = c.member_id and e.slot_id = c.slot_id
       and e.eaten_at is not null;
    delete from public.meal_plan_entries e using _cells c
     where e.household_id = hid and e.plan_date = c.plan_date
       and e.member_id = c.member_id and e.slot_id = c.slot_id;
  end if;

  insert into public.meal_plan_entries
    (household_id, member_id, plan_date, slot_id, recipe_id, food_id, servings, quantity_grams, batch_id)
  select hid, e.member_id, c.plan_date, e.slot_id, e.recipe_id, e.food_id, e.servings, e.quantity_grams, batch
    from _cells c
    join public.meal_plan_entries e
      on e.household_id = hid and e.plan_date = p_source_date
     and e.member_id = c.member_id and e.slot_id = c.slot_id;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

-- The grocery list for a date range: every planned ingredient for every
-- household member, summed per food, rounded up to whole packages.
create or replace function public.grocery_needs(p_start_date date, p_end_date date)
returns table (
  food_id uuid, name text, aisle text,
  needed_grams numeric, package_grams numeric, package_label text,
  packages int, purchase_grams numeric, leftover_grams numeric,
  is_staple boolean, status text)
language sql
stable
set search_path = ''
as $$
  with hid as (select private.my_household_id() as id),
  entries as (
    select e.* from public.meal_plan_entries e, hid
     where e.household_id = hid.id
       and e.plan_date between p_start_date and least(p_end_date, p_start_date + 31)
  ),
  needs as (
    select ri.food_id, sum(ri.amount_grams * e.servings / r.base_servings) as grams
      from entries e
      join public.recipes r on r.id = e.recipe_id
      join public.recipe_ingredients ri on ri.recipe_id = r.id
     group by ri.food_id
    union all
    select e.food_id, sum(e.quantity_grams)
      from entries e where e.food_id is not null
     group by e.food_id
  ),
  totals as (
    select n.food_id, sum(n.grams) as grams from needs n group by n.food_id
  )
  select f.id, f.name, f.aisle,
         round(t.grams, 1),
         f.package_grams, f.package_label,
         case when f.package_grams is null then null else ceil(t.grams / f.package_grams)::int end,
         case when f.package_grams is null then round(t.grams, 1)
              else ceil(t.grams / f.package_grams) * f.package_grams end,
         case when f.package_grams is null then 0
              else round(ceil(t.grams / f.package_grams) * f.package_grams - t.grams, 1) end,
         (ps.food_id is not null),
         gc.status
    from totals t
    join public.foods f on f.id = t.food_id
    left join public.pantry_staples ps on ps.household_id = f.household_id and ps.food_id = f.id
    left join public.grocery_checks gc on gc.household_id = f.household_id
                                      and gc.list_start = p_start_date and gc.food_id = f.id
   order by f.aisle, lower(f.name)
$$;

revoke execute on function public.create_household(text, text)        from public, anon;
revoke execute on function public.join_household(text, text)          from public, anon;
revoke execute on function public.regenerate_invite_code()            from public, anon;
revoke execute on function public.plan_conflicts(date, date, int, uuid[]) from public, anon;
revoke execute on function public.copy_plan_day(date, date, int, text, uuid[]) from public, anon;
revoke execute on function public.grocery_needs(date, date)           from public, anon;
grant execute on function public.create_household(text, text)         to authenticated;
grant execute on function public.join_household(text, text)           to authenticated;
grant execute on function public.regenerate_invite_code()             to authenticated;
grant execute on function public.plan_conflicts(date, date, int, uuid[]) to authenticated;
grant execute on function public.copy_plan_day(date, date, int, text, uuid[]) to authenticated;
grant execute on function public.grocery_needs(date, date)            to authenticated;

-- =====================================================================
-- Seed: the locked v1 workout list. MET values are deliberately NULL;
-- fill them from the Compendium of Physical Activities (with codes).
-- =====================================================================

insert into public.activity_presets (name, category, sort_order) values
  ('Walking (brisk)', 'cardio', 1),
  ('Incline walking', 'cardio', 2),
  ('Running', 'cardio', 3),
  ('Treadmill walking', 'cardio', 4),
  ('Cycling (outdoor)', 'cardio', 5),
  ('Stationary bike', 'cardio', 6),
  ('Indoor cycling class', 'cardio', 7),
  ('Swimming (laps)', 'cardio', 8),
  ('Elliptical', 'cardio', 9),
  ('Rowing machine', 'cardio', 10),
  ('Stair climbing', 'cardio', 11),
  ('Jump rope', 'cardio', 12),
  ('Hiking', 'cardio', 13),
  ('Aerobic dancing', 'cardio', 14),
  ('Step aerobics', 'cardio', 15),
  ('Cardio kickboxing', 'cardio', 16),
  ('Boxing (heavy bag)', 'cardio', 17),
  ('HIIT', 'cardio', 18),
  ('Weight training (general)', 'strength_mobility', 19),
  ('Bodyweight circuit', 'strength_mobility', 20),
  ('Functional fitness (CrossFit-style)', 'strength_mobility', 21),
  ('Resistance bands', 'strength_mobility', 22),
  ('Pilates', 'strength_mobility', 23),
  ('Yoga (hatha)', 'strength_mobility', 24),
  ('Stretching', 'strength_mobility', 25),
  ('Basketball (game)', 'sports', 26),
  ('Soccer', 'sports', 27),
  ('Tennis (singles)', 'sports', 28),
  ('Pickleball', 'sports', 29),
  ('Volleyball (recreational)', 'sports', 30),
  ('Flag or touch football', 'sports', 31),
  ('Golf (walking)', 'sports', 32),
  ('Yard work (mowing, raking)', 'daily', 33),
  ('Gardening', 'daily', 34);
