-- =====================================================================
-- Saved meals: a named plate made of parts (recipes and/or foods), plus
-- each person's usual portion. Household-private, like all planning data.
--
-- Part amounts are the BASE PLATE (usual portion 1x).
--   mode 'linked' : scales with the person's portion multiplier
--   mode 'same'   : same amount for everyone (e.g. burger patty + bun)
--   mode 'own'    : a side the planner may adjust on its own
-- is_count marks the part counted in whole items (e.g. taco shells);
-- its display_amount is the count on the base plate.
-- =====================================================================

create table public.saved_meals (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  cook_style    text not null default 'plated' check (cook_style in ('plated', 'one_pot')),
  no_cook       boolean not null default false,
  tags          text[] not null default '{}' check (cardinality(tags) <= 10 and private.tags_ok(tags)),
  archived      boolean not null default false,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, household_id)
);
create index saved_meals_household_idx on public.saved_meals (household_id);
create trigger saved_meals_updated_at before update on public.saved_meals
  for each row execute function private.set_updated_at();

create table public.saved_meal_parts (
  id              uuid primary key default gen_random_uuid(),
  household_id    uuid not null,
  saved_meal_id   uuid not null,
  position        smallint not null default 0,
  recipe_id       uuid,
  food_id         uuid,
  servings        numeric(6,2) check (servings > 0 and servings <= 50),
  quantity_grams  numeric(8,2) check (quantity_grams > 0 and quantity_grams <= 10000),
  display_amount  numeric(8,2) check (display_amount > 0),
  display_unit    text check (char_length(display_unit) <= 40),
  mode            text not null default 'linked' check (mode in ('linked', 'same', 'own')),
  is_count        boolean not null default false,
  foreign key (saved_meal_id, household_id) references public.saved_meals(id, household_id) on delete cascade,
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete restrict,
  foreign key (food_id, household_id) references public.foods(id, household_id) on delete restrict,
  constraint part_recipe_xor_food check (
    (recipe_id is not null and food_id is null and servings is not null and quantity_grams is null)
    or
    (food_id is not null and recipe_id is null and quantity_grams is not null and servings is null)
  ),
  constraint count_part_whole check (
    not is_count or (mode = 'linked' and display_amount is not null
                     and display_amount = trunc(display_amount) and display_amount <= 50)
  )
);
create index saved_meal_parts_meal_idx on public.saved_meal_parts (saved_meal_id);
create index saved_meal_parts_recipe_idx on public.saved_meal_parts (recipe_id);
create index saved_meal_parts_food_idx on public.saved_meal_parts (food_id);
create unique index saved_meal_one_count_part on public.saved_meal_parts (saved_meal_id) where is_count;

create table public.saved_meal_portions (
  household_id   uuid not null,
  saved_meal_id  uuid not null,
  member_id      uuid not null,
  multiplier     numeric(6,4) not null check (multiplier > 0 and multiplier <= 10),
  primary key (saved_meal_id, member_id),
  foreign key (saved_meal_id, household_id) references public.saved_meals(id, household_id) on delete cascade,
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade
);
create index saved_meal_portions_member_idx on public.saved_meal_portions (member_id);

alter table public.saved_meals         enable row level security;
alter table public.saved_meal_parts    enable row level security;
alter table public.saved_meal_portions enable row level security;
revoke all on public.saved_meals, public.saved_meal_parts, public.saved_meal_portions from anon, authenticated;

grant select, delete on public.saved_meals to authenticated;
grant insert (household_id, name, cook_style, no_cook, tags, archived) on public.saved_meals to authenticated;
grant update (name, cook_style, no_cook, tags, archived) on public.saved_meals to authenticated;
grant select, insert, update, delete on public.saved_meal_parts, public.saved_meal_portions to authenticated;

create policy saved_meals_household on public.saved_meals for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy saved_meal_parts_household on public.saved_meal_parts for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
create policy saved_meal_portions_household on public.saved_meal_portions for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));

-- Saves the meal, its parts and the usual portions in one transaction.
-- Runs as the caller, so row-level security applies.
create or replace function public.save_saved_meal(
  p_id uuid,
  p_name text,
  p_cook_style text,
  p_no_cook boolean,
  p_tags text[],
  p_parts jsonb,
  p_portions jsonb default '[]')
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  mid uuid;
  clean_tags text[];
begin
  if hid is null then
    raise exception 'Join or create a household first.';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) = 0 then
    raise exception 'A meal needs at least one item.';
  end if;
  if jsonb_array_length(p_parts) > 30 then
    raise exception 'A meal can have at most 30 items.';
  end if;

  select coalesce(array_agg(distinct t order by t), '{}') into clean_tags
    from (select lower(btrim(x)) as t from unnest(coalesce(p_tags, '{}')) x) s
   where t <> '';

  if p_id is null then
    insert into public.saved_meals (household_id, name, cook_style, no_cook, tags)
    values (hid, btrim(p_name), p_cook_style, coalesce(p_no_cook, false), clean_tags)
    returning id into mid;
  else
    update public.saved_meals
       set name = btrim(p_name), cook_style = p_cook_style,
           no_cook = coalesce(p_no_cook, false), tags = clean_tags
     where id = p_id
    returning id into mid;
    if mid is null then
      raise exception 'Meal not found.';
    end if;
    delete from public.saved_meal_parts where saved_meal_id = mid;
    delete from public.saved_meal_portions where saved_meal_id = mid;
  end if;

  insert into public.saved_meal_parts
    (household_id, saved_meal_id, position, recipe_id, food_id, servings, quantity_grams,
     display_amount, display_unit, mode, is_count)
  select hid, mid, (n - 1)::smallint,
         (i->>'recipe_id')::uuid, (i->>'food_id')::uuid,
         (i->>'servings')::numeric, (i->>'quantity_grams')::numeric,
         (i->>'display_amount')::numeric, nullif(btrim(i->>'display_unit'), ''),
         coalesce(i->>'mode', 'linked'), coalesce((i->>'is_count')::boolean, false)
    from jsonb_array_elements(p_parts) with ordinality e(i, n);

  insert into public.saved_meal_portions (household_id, saved_meal_id, member_id, multiplier)
  select hid, mid, (i->>'member_id')::uuid, (i->>'multiplier')::numeric
    from jsonb_array_elements(coalesce(p_portions, '[]')) e(i);

  return mid;
end;
$$;

revoke all on function public.save_saved_meal(uuid, text, text, boolean, text[], jsonb, jsonb) from public, anon;
grant execute on function public.save_saved_meal(uuid, text, text, boolean, text[], jsonb, jsonb) to authenticated;
