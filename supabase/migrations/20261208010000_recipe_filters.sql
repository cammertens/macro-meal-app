-- =====================================================================
-- Phase 2b (Recipes, part 2): protein + cuisine filters, per-person
-- favorites. save_recipe() gains proteins and cuisine.
-- =====================================================================

-- Main proteins (lowercase keys from the app's list, e.g. 'chicken') and one cuisine.
alter table public.recipes
  add column proteins text[] not null default '{}'
    check (cardinality(proteins) <= 6 and private.tags_ok(proteins)),
  add column cuisine text
    check (cuisine = lower(btrim(cuisine)) and char_length(cuisine) between 1 and 30);

grant insert (proteins, cuisine), update (proteins, cuisine) on public.recipes to authenticated;

create index recipes_proteins_idx on public.recipes using gin (proteins);

-- ---------------------------------------------------------------------
-- recipe_favorites: each person stars their own recipes. The household
-- can see who starred what (not sensitive); only you change your stars
-- (or a no-login profile's, same rule as other personal rows).
-- ---------------------------------------------------------------------
create table public.recipe_favorites (
  household_id uuid not null,
  member_id    uuid not null,
  recipe_id    uuid not null,
  created_at   timestamptz not null default now(),
  primary key (member_id, recipe_id),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade,
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete cascade
);

create index recipe_favorites_recipe_idx on public.recipe_favorites (recipe_id);

alter table public.recipe_favorites enable row level security;
revoke all on public.recipe_favorites from anon, authenticated;
grant select, delete on public.recipe_favorites to authenticated;
grant insert (household_id, member_id, recipe_id) on public.recipe_favorites to authenticated;

create policy recipe_favorites_select on public.recipe_favorites for select to authenticated
  using (household_id = (select private.my_household_id()));
create policy recipe_favorites_insert on public.recipe_favorites for insert to authenticated
  with check (household_id = (select private.my_household_id()) and private.can_manage_member(member_id));
create policy recipe_favorites_delete on public.recipe_favorites for delete to authenticated
  using (household_id = (select private.my_household_id()) and private.can_manage_member(member_id));

-- ---------------------------------------------------------------------
-- save_recipe with proteins + cuisine (old signature dropped).
-- ---------------------------------------------------------------------
drop function public.save_recipe(uuid, text, numeric, text, text[], text[], text, jsonb);

create or replace function public.save_recipe(
  p_id uuid,
  p_title text,
  p_base_servings numeric,
  p_serving_label text,
  p_tags text[],
  p_steps text[],
  p_source_url text,
  p_ingredients jsonb,
  p_proteins text[] default '{}',
  p_cuisine text default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  hid uuid := private.my_household_id();
  rid uuid;
  clean_tags text[];
  clean_proteins text[];
  clean_steps text[];
  clean_cuisine text := nullif(lower(btrim(coalesce(p_cuisine, ''))), '');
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

  select coalesce(array_agg(distinct t order by t), '{}') into clean_proteins
    from (select lower(btrim(x)) as t from unnest(coalesce(p_proteins, '{}')) x) s
   where t <> '';

  select coalesce(array_agg(btrim(x) order by n), '{}') into clean_steps
    from unnest(coalesce(p_steps, '{}')) with ordinality u(x, n)
   where btrim(coalesce(x, '')) <> '';

  if p_id is null then
    insert into public.recipes (household_id, title, base_servings, serving_label, tags, proteins, cuisine, steps, source_url)
    values (hid, btrim(p_title), p_base_servings, coalesce(nullif(btrim(p_serving_label), ''), 'serving'),
            clean_tags, clean_proteins, clean_cuisine, clean_steps, nullif(btrim(p_source_url), ''))
    returning id into rid;
  else
    update public.recipes
       set title = btrim(p_title),
           base_servings = p_base_servings,
           serving_label = coalesce(nullif(btrim(p_serving_label), ''), 'serving'),
           tags = clean_tags,
           proteins = clean_proteins,
           cuisine = clean_cuisine,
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

revoke all on function public.save_recipe(uuid, text, numeric, text, text[], text[], text, jsonb, text[], text) from public, anon;
grant execute on function public.save_recipe(uuid, text, numeric, text, text[], text[], text, jsonb, text[], text) to authenticated;
