-- Split a combo recipe (e.g. a plate with rice, salad and two meats) into one
-- recipe per part, plus saved meals that combine them. All or nothing. Runs as
-- the caller, so row-level security applies. The original is kept (hidden if asked).
-- p_parts: [{name, positions: [ingredient position], steps: [0-based step]}]
-- p_meals: [{name, parts: [0-based part]}]
create or replace function public.split_recipe(p_id uuid, p_parts jsonb, p_meals jsonb, p_hide boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r public.recipes;
  part jsonb;
  meal jsonb;
  ids uuid[] := '{}';
  rid uuid;
  wanted int[];
begin
  select * into r from public.recipes where id = p_id;
  if r.id is null then raise exception 'Recipe not found.'; end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) not between 2 and 8 then
    raise exception 'Split into 2 to 8 parts.';
  end if;
  if p_meals is null or jsonb_typeof(p_meals) <> 'array' or jsonb_array_length(p_meals) > 12 then
    raise exception 'Too many meals.';
  end if;

  -- Every ingredient goes to exactly one part, so nothing is lost or counted twice.
  select coalesce(array_agg(x::int order by x::int), '{}') into wanted
    from jsonb_array_elements(p_parts) p, jsonb_array_elements_text(p->'positions') x;
  if wanted is distinct from (select coalesce(array_agg(position::int order by position), '{}')
                                from public.recipe_ingredients where recipe_id = p_id) then
    raise exception 'Put every ingredient in exactly one part.';
  end if;

  for part in select value from jsonb_array_elements(p_parts) loop
    rid := public.save_recipe(
      null, part->>'name', r.base_servings, r.serving_label, r.tags,
      array(select r.steps[s::int + 1] from jsonb_array_elements_text(coalesce(part->'steps', '[]')) s order by s::int),
      r.source_url,
      (select jsonb_agg(jsonb_build_object(
                'food_id', i.food_id, 'amount_grams', i.amount_grams, 'display_amount', i.display_amount,
                'display_unit', i.display_unit, 'original_text', i.original_text) order by i.position)
         from public.recipe_ingredients i
        where i.recipe_id = p_id
          and i.position in (select x::int from jsonb_array_elements_text(part->'positions') x)));
    update public.recipes set cuisine = r.cuisine where id = rid;
    ids := ids || rid;
  end loop;

  for meal in select value from jsonb_array_elements(p_meals) loop
    perform public.save_saved_meal(
      null, meal->>'name', 'plated', false, r.tags,
      (select jsonb_agg(jsonb_build_object('recipe_id', ids[x::int + 1], 'servings', 1, 'mode', 'linked') order by x::int)
         from jsonb_array_elements_text(meal->'parts') x),
      '[]'::jsonb);
  end loop;

  if p_hide then
    update public.recipes set archived = true where id = p_id;
  end if;
end;
$$;

revoke all on function public.split_recipe(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.split_recipe(uuid, jsonb, jsonb, boolean) to authenticated;
