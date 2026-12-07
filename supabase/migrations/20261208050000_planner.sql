-- Planner: plan entries remember their saved meal; per-person daily items.
-- All functions run as the caller (row-level security applies) and never
-- change or delete anything already marked eaten.

create table public.daily_items (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null,
  member_id       uuid not null,
  slot_id         uuid not null,
  saved_meal_id   uuid,
  recipe_id       uuid,
  food_id         uuid,
  servings        numeric(6,2) check (servings > 0 and servings <= 50),
  quantity_grams  numeric(8,2) check (quantity_grams > 0 and quantity_grams <= 10000),
  created_at      timestamptz not null default now(),
  unique (id, household_id),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade,
  foreign key (slot_id, household_id) references public.meal_slots(id, household_id) on delete cascade,
  foreign key (saved_meal_id, household_id) references public.saved_meals(id, household_id) on delete cascade,
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete restrict,
  foreign key (food_id, household_id) references public.foods(id, household_id) on delete restrict,
  constraint daily_item_one_source check (
    num_nonnulls(saved_meal_id, recipe_id, food_id) = 1
    and (servings is not null) = (recipe_id is not null)
    and (quantity_grams is not null) = (food_id is not null)
  )
);
create index daily_items_household_idx on public.daily_items (household_id);

-- Which dates each daily item has been put on, so a removed one stays removed.
create table public.daily_item_days (
  household_id   uuid not null,
  daily_item_id  uuid not null,
  plan_date      date not null,
  primary key (daily_item_id, plan_date),
  foreign key (daily_item_id, household_id) references public.daily_items(id, household_id) on delete cascade
);

alter table public.daily_items     enable row level security;
alter table public.daily_item_days enable row level security;
revoke all on public.daily_items, public.daily_item_days from anon, authenticated;
grant select, insert, delete on public.daily_items, public.daily_item_days to authenticated;
create policy daily_items_household on public.daily_items for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy daily_item_days_household on public.daily_item_days for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));

alter table public.meal_plan_entries
  add column saved_meal_id uuid,
  add column group_id      uuid,
  add column part_mode     text check (part_mode in ('linked', 'same', 'own')),
  add column portion       numeric(6,4) check (portion > 0 and portion <= 10),
  add column daily_item_id uuid,
  add foreign key (saved_meal_id, household_id) references public.saved_meals(id, household_id)
    on delete set null (saved_meal_id),
  add foreign key (daily_item_id, household_id) references public.daily_items(id, household_id)
    on delete set null (daily_item_id);
create index meal_plan_group_idx on public.meal_plan_entries (group_id);
create index meal_plan_daily_idx on public.meal_plan_entries (daily_item_id);

grant insert (saved_meal_id, group_id, part_mode, portion, daily_item_id) on public.meal_plan_entries to authenticated;
grant update (portion) on public.meal_plan_entries to authenticated;

-- One person, one day, one slot: a saved meal (at their usual portion), a recipe, or a food.
create or replace function private.plan_one(
  p_hid uuid, p_member uuid, p_date date, p_slot uuid,
  p_meal uuid, p_recipe uuid, p_food uuid, p_amount numeric, p_daily uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  mult numeric;
  gid uuid := gen_random_uuid();
begin
  if p_meal is not null then
    select coalesce((select multiplier from public.saved_meal_portions
                      where saved_meal_id = p_meal and member_id = p_member), 1) into mult;
    insert into public.meal_plan_entries
      (household_id, member_id, plan_date, slot_id, recipe_id, food_id, servings, quantity_grams,
       saved_meal_id, group_id, part_mode, portion, daily_item_id)
    select p_hid, p_member, p_date, p_slot, s.recipe_id, s.food_id,
           case when s.recipe_id is not null then
             greatest(round(s.servings * case when s.mode = 'linked' then mult else 1 end, 2), 0.01) end,
           case when s.food_id is not null then
             greatest(round(s.quantity_grams * case when s.mode = 'linked' then mult else 1 end, 2), 0.01) end,
           p_meal, gid, s.mode, mult, p_daily
      from public.saved_meal_parts s
     where s.saved_meal_id = p_meal
     order by s.position;
    if not found then
      raise exception 'Meal not found.';
    end if;
  else
    insert into public.meal_plan_entries
      (household_id, member_id, plan_date, slot_id, recipe_id, food_id, servings, quantity_grams, daily_item_id)
    values (p_hid, p_member, p_date, p_slot, p_recipe, p_food,
            case when p_recipe is not null then p_amount end,
            case when p_food is not null then p_amount end, p_daily);
  end if;
end;
$$;
revoke all on function private.plan_one(uuid, uuid, date, uuid, uuid, uuid, uuid, numeric, uuid) from public, anon;
grant execute on function private.plan_one(uuid, uuid, date, uuid, uuid, uuid, uuid, numeric, uuid) to authenticated;

-- Add to 1-7 days for some people. p_mode, when a slot already has food:
--   add = put it alongside, skip = leave that slot alone, replace = swap it.
-- Daily items don't count as "already has food" and are never replaced.
-- Returns the number of (day, person) slots filled.
create or replace function public.add_to_plan(
  p_start date, p_days int, p_slot uuid, p_member_ids uuid[],
  p_saved_meal_id uuid, p_recipe_id uuid, p_food_id uuid, p_amount numeric, p_mode text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  d date;
  m uuid;
  filled int := 0;
begin
  if hid is null then raise exception 'Join or create a household first.'; end if;
  if p_days is null or p_days < 1 or p_days > 7 then raise exception 'Days must be between 1 and 7.'; end if;
  if p_mode is null or p_mode not in ('add', 'skip', 'replace') then raise exception 'Unknown mode.'; end if;
  if num_nonnulls(p_saved_meal_id, p_recipe_id, p_food_id) <> 1 then raise exception 'Pick one thing to add.'; end if;
  if p_saved_meal_id is null and (p_amount is null or p_amount <= 0) then raise exception 'Enter an amount.'; end if;
  if coalesce(cardinality(p_member_ids), 0) = 0 then raise exception 'Pick who is eating.'; end if;

  for d in select (p_start + g)::date from generate_series(0, p_days - 1) g loop
    for m in select distinct x from unnest(p_member_ids) x loop
      if p_mode = 'replace' then
        delete from public.meal_plan_entries
         where household_id = hid and plan_date = d and member_id = m and slot_id = p_slot
           and eaten_at is null and daily_item_id is null;
      end if;
      continue when p_mode <> 'add' and exists (
        select 1 from public.meal_plan_entries
         where household_id = hid and plan_date = d and member_id = m and slot_id = p_slot
           and daily_item_id is null);
      perform private.plan_one(hid, m, d, p_slot, p_saved_meal_id, p_recipe_id, p_food_id, p_amount, null);
      filled := filled + 1;
    end loop;
  end loop;
  return filled;
end;
$$;

-- Change one person's portion of one planned meal: only scaling parts move.
create or replace function public.change_plan_portion(p_group_id uuid, p_portion numeric)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_portion is null or p_portion <= 0 or p_portion > 10 then raise exception 'Portion out of range.'; end if;
  update public.meal_plan_entries
     set servings = case when part_mode = 'linked' and servings is not null then greatest(round(servings * p_portion / portion, 2), 0.01) else servings end,
         quantity_grams = case when part_mode = 'linked' and quantity_grams is not null then greatest(round(quantity_grams * p_portion / portion, 2), 0.01) else quantity_grams end,
         portion = p_portion
   where group_id = p_group_id and eaten_at is null and portion is not null
     and household_id = private.my_household_id();
end;
$$;

-- Put daily items on any of these dates that haven't had them yet.
create or replace function public.fill_daily_items(p_start date, p_end date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  it public.daily_items;
  d date;
begin
  if hid is null or p_start is null or p_end is null then return; end if;
  for it in select * from public.daily_items where household_id = hid order by created_at loop
    for d in select (p_start + g)::date from generate_series(0, least(p_end - p_start, 30)) g loop
      insert into public.daily_item_days (household_id, daily_item_id, plan_date)
      values (hid, it.id, d) on conflict do nothing;
      if found then
        perform private.plan_one(hid, it.member_id, d, it.slot_id, it.saved_meal_id, it.recipe_id,
                                 it.food_id, coalesce(it.servings, it.quantity_grams), it.id);
      end if;
    end loop;
  end loop;
end;
$$;

-- Stop a daily item: removes it from p_from onward; earlier days are kept.
create or replace function public.remove_daily_item(p_id uuid, p_from date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.meal_plan_entries
   where daily_item_id = p_id and plan_date >= p_from and eaten_at is null
     and household_id = private.my_household_id();
  delete from public.daily_items where id = p_id and household_id = private.my_household_id();
end;
$$;

revoke all on function public.add_to_plan(date, int, uuid, uuid[], uuid, uuid, uuid, numeric, text),
  public.change_plan_portion(uuid, numeric), public.fill_daily_items(date, date),
  public.remove_daily_item(uuid, date) from public, anon;
grant execute on function public.add_to_plan(date, int, uuid, uuid[], uuid, uuid, uuid, numeric, text),
  public.change_plan_portion(uuid, numeric), public.fill_daily_items(date, date),
  public.remove_daily_item(uuid, date) to authenticated;
