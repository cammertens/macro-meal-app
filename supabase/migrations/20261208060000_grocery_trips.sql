-- "Done shopping": a record of what dates a trip covered, so the next list
-- starts after it. Check-offs also remember how much was needed when ticked,
-- so the list can warn when the plan has grown since.

create table public.grocery_trips (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  start_date    date not null,
  end_date      date not null check (end_date >= start_date),
  completed_at  timestamptz not null default now()
);
create index grocery_trips_household_idx on public.grocery_trips (household_id, completed_at desc);

alter table public.grocery_trips enable row level security;
revoke all on public.grocery_trips from anon, authenticated;
grant select, delete on public.grocery_trips to authenticated;
grant insert (household_id, start_date, end_date) on public.grocery_trips to authenticated;
create policy grocery_trips_household on public.grocery_trips for all to authenticated
  using (household_id = (select private.my_household_id()))
  with check (household_id = (select private.my_household_id()));

alter table public.grocery_checks add column needed numeric(10,1) check (needed >= 0);
