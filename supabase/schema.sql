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

drop policy if exists "Staff can view own attendance; admins can view all" on public.attendance;
create policy "Staff can view own attendance; admins can view all"
  on public.attendance for select to authenticated
  using (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "Staff can clock in for themselves" on public.attendance;
create policy "Staff can clock in for themselves"
  on public.attendance for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('admin', 'accounts', 'front_desk', 'trainer', 'staff')
  );

drop policy if exists "Staff can clock out their own entry; admins can edit all" on public.attendance;
create policy "Staff can clock out their own entry; admins can edit all"
  on public.attendance for update to authenticated
  using (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check (user_id = (select auth.uid()) or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- Set an account's app_metadata.role to "admin" in Supabase Auth > Users to
-- enable the team-wide log and Excel-compatible CSV export.

-- Leave requests: staff can submit and view their own requests; admins can
-- review every request. The app_metadata role is managed by an administrator.
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  staff_name text not null,
  leave_type text not null check (leave_type in ('annual', 'sick', 'emergency', 'other')),
  start_date date not null,
  end_date date not null,
  reason text not null check (nullif(trim(reason), '') is not null),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint leave_requests_valid_dates check (end_date >= start_date)
);

create index if not exists leave_requests_user_created_idx on public.leave_requests (user_id, created_at desc);
create index if not exists leave_requests_status_created_idx on public.leave_requests (status, created_at desc);
alter table public.leave_requests enable row level security;
grant select, insert, update on public.leave_requests to authenticated;

drop policy if exists "Staff can view own leave; admins can view all" on public.leave_requests;
create policy "Staff can view own leave; admins can view all"
  on public.leave_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists "Users can request their own leave" on public.leave_requests;
create policy "Users can request their own leave"
  on public.leave_requests for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') in ('admin', 'accounts', 'front_desk', 'trainer', 'staff')
  );

drop policy if exists "Admins can review leave requests" on public.leave_requests;
create policy "Admins can review leave requests"
  on public.leave_requests for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and user_id <> (select auth.uid())
  );

