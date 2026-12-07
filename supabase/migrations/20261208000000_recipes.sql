-- =====================================================================
-- Phase 2b (Recipes)
--  * save_recipe(): saves a recipe and all its ingredients in one
--    transaction, so a dropped connection can't leave half a recipe.
--  * Ingredient unit text can hold a full serving name (40 chars, same
--    as food_portions.label).
--  * Sensible limits on steps; tags stored trimmed + lowercase.
-- =====================================================================

-- A serving name like "1 item (weight not listed)" is longer than 20.
alter table public.recipe_ingredients drop constraint recipe_ingredients_display_unit_check;
alter table public.recipe_ingredients
  add constraint recipe_ingredients_display_unit_check check (char_length(display_unit) <= 40);

-- At most 60 steps of up to 2,000 characters, none blank.
create or replace function private.steps_ok(p_steps text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(p_steps), 0) <= 60
     and not exists (select 1 from unnest(p_steps) s
                      where s is null or char_length(btrim(s)) = 0 or char_length(s) > 2000)
$$;

alter table public.recipes add constraint recipes_steps_check check (private.steps_ok(steps));

-- Tags: trimmed, lowercase, 1-30 chars each.
create or replace function private.tags_ok(p_tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (select 1 from unnest(p_tags) t
                      where t is null or t <> lower(btrim(t)) or char_length(t) not between 1 and 30)
$$;

alter table public.recipes add constraint recipes_tags_format_check check (private.tags_ok(tags));

-- ---------------------------------------------------------------------
-- save_recipe: insert (p_id null) or replace (p_id given) a recipe and
-- its ingredient list. Runs as the caller, so row-level security applies:
-- you can only save into your own household, only with your own foods.
-- p_ingredients: [{food_id, amount_grams, display_amount?, display_unit?,
--                  original_text?}, ...] in display order.
-- ---------------------------------------------------------------------
create or replace function public.save_recipe(
  p_id uuid,
  p_title text,
  p_base_servings numeric,
  p_serving_label text,
  p_tags text[],
  p_steps text[],
  p_source_url text,
  p_ingredients jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  rid uuid;
  clean_tags text[];
  clean_steps text[];
begin
  if hid is null then
    raise exception 'Join or create a household first.';
  end if;
  if p_ingredients is null or jsonb_typeof(p_ingredients) <> 'array' or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'A recipe needs at least one ingredient.';
  end if;
  if jsonb_array_length(p_ingredients) > 100 then
    raise exception 'A recipe can have at most 100 ingredients.';
  end if;

  select coalesce(array_agg(distinct t order by t), '{}') into clean_tags
    from (select lower(btrim(x)) as t from unnest(coalesce(p_tags, '{}')) x) s
   where t <> '';

  select coalesce(array_agg(btrim(x) order by n), '{}') into clean_steps
    from unnest(coalesce(p_steps, '{}')) with ordinality u(x, n)
   where btrim(coalesce(x, '')) <> '';

  if p_id is null then
    insert into public.recipes (household_id, title, base_servings, serving_label, tags, steps, source_url)
    values (hid, btrim(p_title), p_base_servings, coalesce(nullif(btrim(p_serving_label), ''), 'serving'),
            clean_tags, clean_steps, nullif(btrim(p_source_url), ''))
    returning id into rid;
  else
    update public.recipes
       set title = btrim(p_title),
           base_servings = p_base_servings,
           serving_label = coalesce(nullif(btrim(p_serving_label), ''), 'serving'),
           tags = clean_tags,
           steps = clean_steps,
           source_url = nullif(btrim(p_source_url), '')
     where id = p_id
    returning id into rid;
    if rid is null then
      raise exception 'Recipe not found.';
    end if;
    delete from public.recipe_ingredients where recipe_id = rid;
  end if;

  insert into public.recipe_ingredients
    (household_id, recipe_id, food_id, position, amount_grams, display_amount, display_unit, original_text)
  select hid, rid, (i->>'food_id')::uuid, (n - 1)::smallint,
         round((i->>'amount_grams')::numeric, 2),
         nullif(i->>'display_amount', '')::numeric,
         nullif(btrim(i->>'display_unit'), ''),
         nullif(btrim(i->>'original_text'), '')
    from jsonb_array_elements(p_ingredients) with ordinality e(i, n);

  return rid;
end;
$$;

revoke all on function public.save_recipe(uuid, text, numeric, text, text[], text[], text, jsonb) from public, anon;
grant execute on function public.save_recipe(uuid, text, numeric, text, text[], text[], text, jsonb) to authenticated;
