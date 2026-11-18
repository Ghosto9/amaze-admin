-- Restrict the staff attendance ledger to Admin and Staff only.
-- Student attendance continues to use public.student_attendance.
drop policy if exists "Staff can clock in for themselves" on public.attendance;
drop policy if exists "Staff can clock out their own entry; admins can edit all" on public.attendance;
drop policy if exists "Staff can view own attendance; admins can view all" on public.attendance;

create policy "Admin and Staff can view staff attendance"
  on public.attendance for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or (
      user_id = (select auth.uid())
      and (select auth.jwt() -> 'app_metadata' ->> 'role') = 'staff'
    )
  );

create policy "Admin and Staff can clock in"
  on public.attendance for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin','staff')
  );

create policy "Admin and Staff can clock out own entry; Admin can edit all"
  on public.attendance for update to authenticated
  using (
    (
      user_id = (select auth.uid())
      and (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin','staff')
    )
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
  with check (
    (
      user_id = (select auth.uid())
      and (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin','staff')
    )
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );
