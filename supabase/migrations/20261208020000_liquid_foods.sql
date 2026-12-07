-- =====================================================================
-- Liquids are measured by volume. USDA lists many bottled products per
-- 100 ml, and we never guess a density to turn that into grams.
--
-- foods.measure = 'g'  : weighed (the default, everything so far)
-- foods.measure = 'ml' : measured. For these foods every "grams" /
--   "per_100g" column that refers to the food (nutrition, portions,
--   package size, recipe and plan amounts) holds MILLILITRES instead.
--   The arithmetic is unchanged: amount * per-100 value / 100.
--
-- measure is set when the food is created and can't be changed, because
-- changing it would silently reinterpret every saved amount.
-- =====================================================================

alter table public.foods
  add column measure text not null default 'g' check (measure in ('g', 'ml'));

grant insert (measure) on public.foods to authenticated;

-- 100 ml of syrup or honey holds more than 100 g, so the per-100 limits
-- are wider for measured foods. Weighed foods keep the old limits.
alter table public.foods
  drop constraint foods_protein_per_100g_check,
  drop constraint foods_fat_per_100g_check,
  drop constraint foods_carbs_per_100g_check,
  drop constraint foods_fiber_per_100g_check,
  drop constraint macro_grams_fit,
  add constraint foods_protein_per_100g_check check (protein_per_100g between 0 and case when measure = 'ml' then 150 else 100 end),
  add constraint foods_fat_per_100g_check     check (fat_per_100g     between 0 and 100),
  add constraint foods_carbs_per_100g_check   check (carbs_per_100g   between 0 and case when measure = 'ml' then 150 else 100 end),
  add constraint foods_fiber_per_100g_check   check (fiber_per_100g   between 0 and case when measure = 'ml' then 150 else 100 end),
  add constraint macro_grams_fit check (protein_per_100g + fat_per_100g + carbs_per_100g
                                        <= case when measure = 'ml' then 151 else 101 end);
