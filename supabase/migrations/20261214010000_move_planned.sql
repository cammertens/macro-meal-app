-- Move planned food from one day to another. Only food that's still open
-- (not eaten, not skipped) moves; every-day items stay where they are.
grant update (plan_date) on public.meal_plan_entries to authenticated;

-- p_slot null: every meal time. p_mode is what happens to food already on the
-- new day in the same person's meal time: 'swap' sends it back, 'replace'
-- removes it. Returns how many rows moved. All or nothing.
create or replace function public.move_planned(
  p_from date, p_to date, p_slot uuid, p_member_ids uuid[], p_mode text)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  moving uuid[];
  there uuid[];
begin
  if hid is null then raise exception 'Join or create a household first.'; end if;
  if p_from is null or p_to is null or p_from = p_to then raise exception 'Pick a different day.'; end if;
  if p_mode is null or p_mode not in ('swap', 'replace') then raise exception 'Unknown mode.'; end if;
  if coalesce(cardinality(p_member_ids), 0) = 0 then raise exception 'Pick who it moves for.'; end if;

  select array_agg(id) into moving from public.meal_plan_entries
   where household_id = hid and plan_date = p_from and member_id = any(p_member_ids)
     and (p_slot is null or slot_id = p_slot)
     and daily_item_id is null and eaten_at is null and skipped_at is null;
  if moving is null then raise exception 'Nothing to move on that day.'; end if;

  select array_agg(t.id) into there from public.meal_plan_entries t
   where t.household_id = hid and t.plan_date = p_to
     and t.daily_item_id is null and t.eaten_at is null and t.skipped_at is null
     and exists (select 1 from public.meal_plan_entries m
                  where m.id = any(moving) and m.member_id = t.member_id and m.slot_id = t.slot_id);

  if p_mode = 'replace' then
    delete from public.meal_plan_entries where id = any(there);
  end if;
  update public.meal_plan_entries set plan_date = p_to where id = any(moving);
  if p_mode = 'swap' then
    update public.meal_plan_entries set plan_date = p_from where id = any(there);
  end if;
  return cardinality(moving);
end;
$$;
revoke all on function public.move_planned(date, date, uuid, uuid[], text) from public, anon;
grant execute on function public.move_planned(date, date, uuid, uuid[], text) to authenticated;
