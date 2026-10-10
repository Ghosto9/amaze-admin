-- Run in the Supabase SQL Editor after creating a project.
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  staff_name text not null,
  clock_in timestamptz not null default now(),
  clock_out timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists attendance_user_clock_in_idx on public.attendance (user_id, clock_in desc);
alter table public.attendance enable row level security;
grant select, insert, update on public.attendance to authenticated;

create policy "Staff can view own attendance; admins can view all"
  on public.attendance for select to authenticated
  using (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy "Staff can clock in for themselves"
  on public.attendance for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Staff can clock out their own entry; admins can edit all"
  on public.attendance for update to authenticated
  using (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- Set an account's app_metadata.role to "admin" in Supabase Auth > Users to
-- enable the team-wide log and Excel-compatible CSV export.
