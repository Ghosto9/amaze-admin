-- Break students <-> admissions RLS recursion with a narrowly scoped helper.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.accounts_can_view_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'accounts'
    and exists (
      select 1
      from public.admissions a
      where a.student_id = p_student_id
    );
$$;

revoke all on function private.accounts_can_view_student(uuid) from public;
grant execute on function private.accounts_can_view_student(uuid) to authenticated;

drop policy if exists accounts_students_reference_select on public.students;
create policy accounts_students_reference_select
on public.students
for select
to authenticated
using (private.accounts_can_view_student(students.id));
