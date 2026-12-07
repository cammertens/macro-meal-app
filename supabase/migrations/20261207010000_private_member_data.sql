-- =====================================================================
-- Private member data (replaces "anyone edits anyone's targets").
--
-- Household can SEE:   names, targets, goal label, target history,
--                      meal plans and what was eaten (needed to plan
--                      and scale shared meals).
-- Only YOU can see:    body stats (sex for formula, birth date, height,
--                      body fat %, activity, BMR method), weight log,
--                      workouts (burn reveals body weight).
-- Only YOU can change: your own name, targets and the above.
--
-- Exception: a profile with no login (e.g. a kid) has nobody to own it,
-- so any household member can manage it.
-- =====================================================================

-- True if the signed-in user may manage this member's private data.
create or replace function private.can_manage_member(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
     where m.id = p_member_id
       and m.household_id = private.my_household_id()
       and (m.user_id = auth.uid() or m.user_id is null)
  )
$$;

grant execute on function private.can_manage_member(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- member_private: one row per member, body stats only
-- ---------------------------------------------------------------------

create table public.member_private (
  member_id         uuid primary key,
  household_id      uuid not null,
  formula_sex       text check (formula_sex in ('male', 'female')),
  birth_date        date check (birth_date > date '1900-01-01'),
  height_cm         numeric(5,1) check (height_cm between 50 and 272),
  activity_level    text not null default 'sedentary'
                      check (activity_level in ('sedentary', 'light', 'moderate', 'very', 'extra')),
  body_fat_pct      numeric(4,1) check (body_fat_pct > 2 and body_fat_pct < 75),
  bmr_method        text not null default 'mifflin'
                      check (bmr_method in ('mifflin', 'harris_benedict', 'katch_mcardle', 'manual')),
  manual_bmr_kcal   integer check (manual_bmr_kcal between 500 and 5000),
  updated_at        timestamptz not null default now(),
  foreign key (member_id, household_id) references public.members(id, household_id) on delete cascade,
  constraint katch_needs_body_fat check (bmr_method <> 'katch_mcardle' or body_fat_pct is not null),
  constraint manual_needs_bmr     check (bmr_method <> 'manual' or manual_bmr_kcal is not null)
);

create trigger member_private_updated_at before update on public.member_private
  for each row execute function private.set_updated_at();

-- Move any existing values, then drop them from members.
insert into public.member_private
  (member_id, household_id, formula_sex, birth_date, height_cm, activity_level,
   body_fat_pct, bmr_method, manual_bmr_kcal)
select id, household_id, formula_sex, birth_date, height_cm, activity_level,
       body_fat_pct, bmr_method, manual_bmr_kcal
  from public.members;

alter table public.members
  drop constraint katch_needs_body_fat,
  drop constraint manual_needs_bmr,
  drop column formula_sex,
  drop column birth_date,
  drop column height_cm,
  drop column activity_level,
  drop column body_fat_pct,
  drop column bmr_method,
  drop column manual_bmr_kcal;

-- Every new member gets an empty private row.
create or replace function private.create_member_private()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.member_private (member_id, household_id) values (new.id, new.household_id);
  return null;
end;
$$;

create trigger members_create_private after insert on public.members
  for each row execute function private.create_member_private();

alter table public.member_private enable row level security;
revoke all on public.member_private from anon, authenticated;
grant select on public.member_private to authenticated;
grant update (formula_sex, birth_date, height_cm, activity_level, body_fat_pct, bmr_method, manual_bmr_kcal)
  on public.member_private to authenticated;

create policy member_private_select on public.member_private for select to authenticated
  using ((select private.can_manage_member(member_id)));
create policy member_private_update on public.member_private for update to authenticated
  using ((select private.can_manage_member(member_id)))
  with check ((select private.can_manage_member(member_id)));

-- ---------------------------------------------------------------------
-- members: household still sees everyone; you edit only yourself
-- (or a no-login profile).
-- ---------------------------------------------------------------------

revoke insert, update on public.members from authenticated;
grant insert (household_id, display_name, sort_order,
              target_kcal, target_protein_g, target_fat_g, target_carbs_g, goal_label)
  on public.members to authenticated;
grant update (display_name, sort_order,
              target_kcal, target_protein_g, target_fat_g, target_carbs_g, goal_label)
  on public.members to authenticated;

drop policy members_update on public.members;
create policy members_update on public.members for update to authenticated
  using ((select private.can_manage_member(id)))
  with check (household_id = (select private.my_household_id()));

-- ---------------------------------------------------------------------
-- weight_logs and workouts: private to the person
-- ---------------------------------------------------------------------

drop policy weight_logs_household on public.weight_logs;
create policy weight_logs_own on public.weight_logs for all to authenticated
  using ((select private.can_manage_member(member_id)))
  with check (household_id = (select private.my_household_id())
              and (select private.can_manage_member(member_id)));

drop policy workouts_household on public.workouts;
create policy workouts_own on public.workouts for all to authenticated
  using ((select private.can_manage_member(member_id)))
  with check (household_id = (select private.my_household_id())
              and (select private.can_manage_member(member_id)));
