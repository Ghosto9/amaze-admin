-- Restrict Staff access to students actively assigned to the signed-in Staff user.
-- Admin and Accounts access remains unchanged. Students retain access to their own linked records.
-- Course catalogue remains visible to Staff so they can create admissions for assigned students.
-- Additive policy/function change only; no student, admission, payment, or ledger rows are modified.

begin;

create or replace function private.staff_is_assigned_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'staff'
    and exists (
      select 1
      from public.student_responsibility_assignments a
      where a.student_id = p_student_id
        and a.staff_user_id = (select auth.uid())
        and a.unassigned_at is null
    );
$function$;

revoke all on function private.staff_is_assigned_student(uuid) from public, anon;
grant execute on function private.staff_is_assigned_student(uuid) to authenticated;

-- Remove the earlier broad Staff policies as well as the consolidated policies.
drop policy if exists staff_students_select on public.students;
drop policy if exists staff_students_insert on public.students;
drop policy if exists students_select_combined on public.students;
create policy students_select_combined
  on public.students for select to authenticated
  using (
    private.accounts_can_view_student(id)
    or (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or private.staff_is_assigned_student(id)
    or auth_user_id = (select auth.uid())
  );

drop policy if exists staff_admissions_select on public.admissions;
drop policy if exists staff_admissions_update on public.admissions;
drop policy if exists admissions_select_combined on public.admissions;
drop policy if exists admissions_update_combined on public.admissions;
create policy admissions_select_combined
  on public.admissions for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
    or private.staff_is_assigned_student(student_id)
    or exists (
      select 1 from public.students s
      where s.id = admissions.student_id
        and s.auth_user_id = (select auth.uid())
    )
  );
create policy admissions_update_combined
  on public.admissions for update to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or private.staff_is_assigned_student(student_id)
  )
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or private.staff_is_assigned_student(student_id)
  );

drop policy if exists staff_dues_select on public.fee_dues;
drop policy if exists staff_dues_update on public.fee_dues;
drop policy if exists fee_dues_select_combined on public.fee_dues;
drop policy if exists fee_dues_update_combined on public.fee_dues;
create policy fee_dues_select_combined
  on public.fee_dues for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
    or exists (
      select 1
      from public.admissions a
      where a.id = fee_dues.admission_id
        and private.staff_is_assigned_student(a.student_id)
    )
    or exists (
      select 1
      from public.admissions a
      join public.students s on s.id = a.student_id
      where a.id = fee_dues.admission_id
        and s.auth_user_id = (select auth.uid())
    )
  );
create policy fee_dues_update_combined
  on public.fee_dues for update to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or exists (
      select 1 from public.admissions a
      where a.id = fee_dues.admission_id
        and private.staff_is_assigned_student(a.student_id)
    )
  )
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or exists (
      select 1 from public.admissions a
      where a.id = fee_dues.admission_id
        and private.staff_is_assigned_student(a.student_id)
    )
  );

drop policy if exists staff_payments_select on public.payments;
drop policy if exists staff_payments_insert on public.payments;
drop policy if exists payments_select_combined on public.payments;
drop policy if exists payments_insert_combined on public.payments;
create policy payments_select_combined
  on public.payments for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
    or private.staff_is_assigned_student(student_id)
    or exists (
      select 1 from public.students s
      where s.id = payments.student_id
        and s.auth_user_id = (select auth.uid())
    )
  );
create policy payments_insert_combined
  on public.payments for insert to authenticated
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    or (
      (select auth.jwt() -> 'app_metadata' ->> 'role') = 'staff'
      and exists (
        select 1 from public.admissions a
        where a.id = payments.admission_id
          and a.student_id = payments.student_id
          and private.staff_is_assigned_student(a.student_id)
      )
    )
  );

drop policy if exists staff_allocations_read on public.payment_allocations;
drop policy if exists payment_allocations_select_combined on public.payment_allocations;
create policy payment_allocations_select_combined
  on public.payment_allocations for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
    or exists (
      select 1
      from public.payments p
      where p.id = payment_allocations.payment_id
        and private.staff_is_assigned_student(p.student_id)
    )
    or exists (
      select 1
      from public.payments p
      join public.students s on s.id = p.student_id
      where p.id = payment_allocations.payment_id
        and s.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists payment_receipt_corrections_select_combined on public.payment_receipt_corrections;
create policy payment_receipt_corrections_select_combined
  on public.payment_receipt_corrections for select to authenticated
  using (
    (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
    or exists (
      select 1
      from public.payments p
      join public.students s on s.id = p.student_id
      where p.id = payment_receipt_corrections.payment_id
        and s.auth_user_id = (select auth.uid())
    )
  );

commit;
