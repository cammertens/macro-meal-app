-- Tracking: planned meals count unless skipped; confirming (eaten_at) is optional.
alter table public.meal_plan_entries
  add column skipped_at timestamptz,
  add constraint eaten_or_skipped check (eaten_at is null or skipped_at is null);
grant update (skipped_at) on public.meal_plan_entries to authenticated;

create or replace view public.meal_plan_nutrition with (security_invoker = true) as
select e.id as entry_id, e.household_id, e.member_id, e.plan_date, e.slot_id,
       e.eaten_at is not null as is_eaten,
       coalesce(e.eaten_kcal,      round(m.kcal, 1))      as kcal,
       coalesce(e.eaten_protein_g, round(m.protein_g, 1)) as protein_g,
       coalesce(e.eaten_fat_g,     round(m.fat_g, 1))     as fat_g,
       coalesce(e.eaten_carbs_g,   round(m.carbs_g, 1))   as carbs_g
  from public.meal_plan_entries e
  cross join lateral private.entry_macros(e.recipe_id, e.servings, e.food_id, e.quantity_grams) m
 where e.skipped_at is null;

-- Skipped meals are not shopped for.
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
       and e.skipped_at is null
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
