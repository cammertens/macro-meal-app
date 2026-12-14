-- Change what's in one planned dish (one person, one day, one meal time)
-- without touching the saved recipe or meal. Recipe rows become food rows;
-- from_recipe_id remembers which recipe they came from (name and steps).
alter table public.meal_plan_entries
  add column from_recipe_id uuid,
  add foreign key (from_recipe_id, household_id) references public.recipes(id, household_id)
    on delete set null (from_recipe_id);
create index meal_plan_from_recipe_idx on public.meal_plan_entries (from_recipe_id);
grant insert (from_recipe_id) on public.meal_plan_entries to authenticated;

-- Replace the rows p_ids with p_items: [{food_id, grams, from_recipe_id, part_mode}].
-- An empty list removes the dish. All or nothing.
create or replace function public.set_planned_items(p_ids uuid[], p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  old public.meal_plan_entries;
  gid uuid;
begin
  if hid is null then raise exception 'Join or create a household first.'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Nothing to change.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'Bad ingredient list.';
  end if;

  perform 1 from public.meal_plan_entries where id = any(p_ids) and household_id = hid for update;
  if (select count(*) from public.meal_plan_entries where id = any(p_ids) and household_id = hid)
     <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'This dish changed. Reload and try again.';
  end if;
  if (select count(distinct (member_id, plan_date, slot_id, coalesce(group_id, id)))
        from public.meal_plan_entries where id = any(p_ids)) <> 1 then
    raise exception 'Change one dish at a time.';
  end if;
  if exists (select 1 from public.meal_plan_entries
              where id = any(p_ids) and (eaten_at is not null or skipped_at is not null)) then
    raise exception 'Untick Ate it or Skipped first.';
  end if;

  select * into old from public.meal_plan_entries where id = any(p_ids) limit 1;
  if old.saved_meal_id is not null or jsonb_array_length(p_items) > 1 then
    gid := gen_random_uuid();
  end if;

  delete from public.meal_plan_entries where id = any(p_ids) and household_id = hid;
  insert into public.meal_plan_entries
    (household_id, member_id, plan_date, slot_id, food_id, quantity_grams,
     saved_meal_id, group_id, part_mode, portion, daily_item_id, from_recipe_id, batch_id)
  select hid, old.member_id, old.plan_date, old.slot_id, x.food_id, x.grams,
         old.saved_meal_id, gid,
         case when old.saved_meal_id is not null then coalesce(x.part_mode, 'own') end,
         case when old.saved_meal_id is not null then old.portion end,
         old.daily_item_id, x.from_recipe_id, old.batch_id
    from jsonb_to_recordset(p_items)
      as x(food_id uuid, grams numeric, from_recipe_id uuid, part_mode text);
end;
$$;
revoke all on function public.set_planned_items(uuid[], jsonb) from public, anon;
grant execute on function public.set_planned_items(uuid[], jsonb) to authenticated;
