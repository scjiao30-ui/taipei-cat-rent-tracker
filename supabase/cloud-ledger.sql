begin;

create table public.rent_tracker_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'viewer'))
);
create unique index rent_tracker_one_owner
  on public.rent_tracker_access (role) where role = 'owner';

create table public.rent_tracker_ledger (
  id integer primary key check (id = 1),
  revision integer not null check (revision >= 1),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload @> '{"version":1,"mode":"private"}'
    and jsonb_typeof(payload->'rooms') = 'array'
    and jsonb_typeof(payload->'history') = 'array'
  )
);

alter table public.rent_tracker_access enable row level security;
alter table public.rent_tracker_ledger enable row level security;
revoke all on public.rent_tracker_access, public.rent_tracker_ledger from public, anon, authenticated;
grant select on public.rent_tracker_access, public.rent_tracker_ledger to authenticated;
grant insert (id, revision, payload), update (revision, payload)
  on public.rent_tracker_ledger to authenticated;

create policy rent_tracker_own_membership on public.rent_tracker_access
  for select to authenticated using (user_id = (select auth.uid()));

create policy rent_tracker_member_reads on public.rent_tracker_ledger
  for select to authenticated using (exists (
    select 1 from public.rent_tracker_access where user_id = (select auth.uid())
  ));

create policy rent_tracker_owner_initializes on public.rent_tracker_ledger
  for insert to authenticated with check (revision = 1 and exists (
    select 1 from public.rent_tracker_access where user_id = (select auth.uid()) and role = 'owner'
  ));

create policy rent_tracker_owner_updates on public.rent_tracker_ledger
  for update to authenticated using (exists (
    select 1 from public.rent_tracker_access where user_id = (select auth.uid()) and role = 'owner'
  )) with check (exists (
    select 1 from public.rent_tracker_access where user_id = (select auth.uid()) and role = 'owner'
  ));

commit;
