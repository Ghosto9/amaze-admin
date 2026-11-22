-- Amaze Admin archive and recovery.
-- Isolated branch only. This migration has NOT been applied to Supabase.
-- Only unused ordinary records may be archived. Financial/admission records are excluded.
create table if not exists public.archived_records (
  id uuid primary key default gen_random_uuid(),
  source_table text not null check (
    source_table = any (array[
      'students','courses','admissions','student_attendance','leave_requests',
      'attendance','bank_statement_entries','expenses'
    ]::text[] )
  ),
  source_record_id uuid not null,
  record_snapshot jsonb not null check (jsonb_typeof(record_snapshot) = 'object'),
  archive_reason text not null check (nullif(btrim(archive_reason), '') is not null),
  archived_by uuid not null references auth.users(id),
  archived_at timestamptz not null default now(),
  restored_by uuid references auth.users(id),
  restored_at timestamptz,
  constraint archived_records_restore_pair check (
    (restored_by is null and restored_at is null)
    or (restored_by is not null and restored_at is not null)
  )
);

create unique index if not exists archived_records_one_active_archive
  on public.archived_records (source_table, source_record_id)
  where restored_at is null;
create index if not exists archived_records_source_lookup
  on public.archived_records (source_table, source_record_id, archived_at desc);

alter table public.archived_records enable row level security;
revoke all on public.archived_records from anon, authenticated;
grant select, insert on public.archived_records to authenticated;
grant update (restored_by, restored_at) on public.archived_records to authenticated;

drop policy if exists archived_records_admin_select on public.archived_records;
create policy archived_records_admin_select on public.archived_records
  for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists archived_records_admin_insert on public.archived_records;
create policy archived_records_admin_insert on public.archived_records
  for insert to authenticated
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and archived_by = auth.uid()
    and restored_by is null and restored_at is null
  );

drop policy if exists archived_records_admin_update on public.archived_records;
create policy archived_records_admin_update on public.archived_records
  for update to authenticated
  using (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and restored_at is null
  )
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and restored_by = auth.uid()
    and restored_at is not null
  );

create or replace function public.admin_archive_record(
  p_source_table text,
  p_source_record_id uuid,
  p_archive_reason text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_snapshot jsonb;
  v_archive_id uuid;
begin
  if auth.uid() is null
     or (auth.jwt() -> 'app_metadata' ->> 'role') is distinct from 'admin' then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_source_table is null or p_source_record_id is null
     or p_source_table not in ('students','courses','student_attendance','leave_requests','attendance') then
    raise exception 'This record type cannot be archived. Use its correction or reversal workflow.';
  end if;
  if nullif(btrim(coalesce(p_archive_reason,'')), '') is null then
    raise exception 'Archive reason is required';
  end if;

  if p_source_table = 'students' then
    if exists (select 1 from public.students s where s.id=p_source_record_id and s.auth_user_id is not null)
       or exists (select 1 from public.admissions a where a.student_id=p_source_record_id)
       or exists (select 1 from public.student_attendance sa where sa.student_id=p_source_record_id)
       or exists (select 1 from public.student_responsibility_assignments ra where ra.student_id=p_source_record_id) then
      raise exception 'Student has a login, admission, attendance or assignment history. Archive is blocked; use the correction workflow.';
    end if;
  elsif p_source_table = 'courses' then
    if exists (select 1 from public.admissions a where a.course_id=p_source_record_id) then
      raise exception 'Course has admission history. Deactivate it instead of archiving.';
    end if;
  elsif p_source_table = 'attendance' then
    if exists (select 1 from public.attendance_corrections ac where ac.attendance_id=p_source_record_id) then
      raise exception 'Attendance has correction history and cannot be archived.';
    end if;
  end if;

  execute format('select to_jsonb(t) from public.%I t where id = $1 for update', p_source_table)
    into v_snapshot using p_source_record_id;
  if v_snapshot is null then
    raise exception 'Record not found or already archived';
  end if;

  insert into public.archived_records
    (source_table, source_record_id, record_snapshot, archive_reason, archived_by)
  values
    (p_source_table, p_source_record_id, v_snapshot, btrim(p_archive_reason), auth.uid())
  returning id into v_archive_id;

  execute format('delete from public.%I where id = $1', p_source_table)
    using p_source_record_id;

  return v_archive_id;
end;
$function$;

create or replace function public.admin_restore_record(p_archive_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_archive public.archived_records%rowtype;
begin
  if auth.uid() is null
     or (auth.jwt() -> 'app_metadata' ->> 'role') is distinct from 'admin' then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select * into v_archive
  from public.archived_records
  where id = p_archive_id and restored_at is null
  for update;
  if not found then
    raise exception 'Active archive entry not found';
  end if;
  if v_archive.source_table not in ('students','courses','student_attendance','leave_requests','attendance') then
    raise exception 'This record type is not eligible for restoration through this workflow.';
  end if;

  execute format(
    'insert into public.%1$I select (jsonb_populate_record(null::public.%1$I, $1)).*',
    v_archive.source_table
  ) using v_archive.record_snapshot;

  update public.archived_records
  set restored_by = auth.uid(), restored_at = now()
  where id = p_archive_id and restored_at is null;

  return v_archive.source_record_id;
end;
$function$;

revoke all on function public.admin_archive_record(text,uuid,text) from public, anon;
revoke all on function public.admin_restore_record(uuid) from public, anon;
grant execute on function public.admin_archive_record(text,uuid,text) to authenticated;
grant execute on function public.admin_restore_record(uuid) to authenticated;

comment on table public.archived_records is
  'Admin-only archive ledger. Retains full record snapshots and recovery metadata. Only dependency-free ordinary records are eligible.';
