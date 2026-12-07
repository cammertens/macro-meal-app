-- Change what to buy for one trip ("1 × 1 lb" instead of 2). A row can now
-- hold only that change, without being ticked or removed.
alter table public.grocery_checks
  add column buy_text text check (char_length(buy_text) between 1 and 60),
  alter column status drop not null,
  add constraint grocery_check_says_something check (status is not null or buy_text is not null);
