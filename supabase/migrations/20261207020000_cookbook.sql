-- =====================================================================
-- Phase 2 (Cookbook): restaurant items stay off the grocery list, and
-- recipes get tags (breakfast, dinner, ...).
-- =====================================================================

-- Restaurant / fast-food items: planned and counted like any food, but
-- never bought (decided in macro-open-questions.md item 17).
alter table public.foods
  add column grocery_exclude boolean not null default false;

grant insert (grocery_exclude), update (grocery_exclude) on public.foods to authenticated;

-- Short labels for filtering the cookbook ("breakfast", "dinner", "meal prep").
alter table public.recipes
  add column tags text[] not null default '{}'
    check (cardinality(tags) <= 10
           and array_position(tags, null) is null);

grant insert (tags), update (tags) on public.recipes to authenticated;

create index recipes_tags_idx on public.recipes using gin (tags);

-- Same grocery list as before, minus foods marked grocery_exclude.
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
    join public.foods f on f.id = t.food_id and not f.grocery_exclude
    left join public.pantry_staples ps on ps.household_id = f.household_id and ps.food_id = f.id
    left join public.grocery_checks gc on gc.household_id = f.household_id
                                      and gc.list_start = p_start_date and gc.food_id = f.id
   order by f.aisle, lower(f.name)
$$;
