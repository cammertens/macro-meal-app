-- Foods found by barcode in Open Food Facts keep their own source.
alter table public.foods drop constraint foods_source_check;
alter table public.foods add constraint foods_source_check check (source in ('usda', 'ai', 'manual', 'openfoodfacts'));
alter table public.food_portions drop constraint food_portions_source_check;
alter table public.food_portions add constraint food_portions_source_check check (source in ('usda', 'ai', 'manual', 'openfoodfacts'));
