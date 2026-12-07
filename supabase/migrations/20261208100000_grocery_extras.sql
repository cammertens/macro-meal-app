-- Things to buy that aren't from a meal (paper towels, dish soap).
create table public.grocery_extras (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  bought        boolean not null default false,
  created_at    timestamptz not null default now()
);
create index grocery_extras_household_idx on public.grocery_extras (household_id, created_at);

alter table public.grocery_extras enable row level security;
revoke all on public.grocery_extras from anon, authenticated;
grant select, delete on public.grocery_extras to authenticated;
grant insert (household_id, name) on public.grocery_extras to authenticated;
grant update (name, bought) on public.grocery_extras to authenticated;
create policy grocery_extras_household on public.grocery_extras for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));
