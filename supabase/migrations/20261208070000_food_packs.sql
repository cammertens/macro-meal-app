-- Foods sold as a thing (loaf, can, pack, dozen) instead of a size.
-- package_grams stays "how much is in one"; it is null until someone reads the label.
alter table public.foods
  add column pack_name  text check (char_length(pack_name) between 1 and 20),
  add column pack_count numeric(6,1) check (pack_count > 0),
  add column pack_item  text check (char_length(pack_item) between 1 and 20),
  add constraint foods_pack_count_needs_item
    check (pack_count is null or (pack_name is not null and pack_item is not null));
grant insert (pack_name, pack_count, pack_item), update (pack_name, pack_count, pack_item)
  on public.foods to authenticated;
