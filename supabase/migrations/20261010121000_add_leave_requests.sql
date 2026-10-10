create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  staff_name text not null,
  leave_type text not null check (leave_type in ('annual', 'sick', 'emergency', 'other')),
  start_date date not null,
  end_date date not null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint leave_requests_valid_dates check (end_date >= start_date)
);

create index if not exists leave_requests_user_created_idx on public.leave_requests (user_id, created_at desc);
create index if not exists leave_requests_status_created_idx on public.leave_requests (status, created_at desc);
create index if not exists leave_requests_reviewed_by_idx on public.leave_requests (reviewed_by);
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
  );

drop policy if exists "Admins can review leave requests" on public.leave_requests;
create policy "Admins can review leave requests"
  on public.leave_requests for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

