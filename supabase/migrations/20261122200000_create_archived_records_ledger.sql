-- Amaze Admin: central archive ledger.
-- Prepared on the isolated Git branch only; NOT applied to Supabase.
-- This migration does not modify or delete existing application rows.
create table if not exists public.archived_records (
  id uuid primary key default gen_random_uuid(),
  source_table text not null check (
    source_table = any (array[
      'students',
      'courses',
      'admissions',
      'student_attendance',
      'leave_requests',
      'attendance',
      'bank_statement_entries',
      'expenses'
    ]::text[])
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
-- Admin may only mark a record as restored; original snapshot and archive metadata stay immutable.
grant update (restored_by, restored_at) on public.archived_records to authenticated;

create policy archived_records_admin_select
  on public.archived_records
  for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy archived_records_admin_insert
  on public.archived_records
  for insert to authenticated
  with check (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and archived_by = auth.uid()
    and restored_by is null
    and restored_at is null
  );

create policy archived_records_admin_update
  on public.archived_records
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

comment on table public.archived_records is
  'Admin-only archive ledger. Stores snapshots and recovery metadata; source records are not physically deleted by this table.';
