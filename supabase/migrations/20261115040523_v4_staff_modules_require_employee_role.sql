-- Staff attendance and leave are employee features: admin, accounts, front_desk, trainer, staff.
-- Students and users with no approved role can no longer create or change these rows.
-- Reading your own history is unchanged.
alter policy "Staff can clock in for themselves" on public.attendance
  with check (user_id = (select auth.uid())
              and (select public.has_role('admin','accounts','front_desk','trainer','staff')));

alter policy "Staff can clock out their own entry; admins can edit all" on public.attendance
  using ((user_id = (select auth.uid())
          and (select public.has_role('admin','accounts','front_desk','trainer','staff')))
         or (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((user_id = (select auth.uid())
          and (select public.has_role('admin','accounts','front_desk','trainer','staff')))
         or (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

alter policy "Users can request their own leave" on public.leave_requests
  with check (user_id = (select auth.uid())
              and status = 'pending' and reviewed_by is null and reviewed_at is null
              and (select public.has_role('admin','accounts','front_desk','trainer','staff')));
