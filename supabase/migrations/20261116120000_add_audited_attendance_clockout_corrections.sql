-- Audited Admin clock-out corrections.
-- Staff clock-in, clock-out and lunch actions retain their existing flow.
create table public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(id) on delete restrict,
  original_clock_out timestamptz,
  corrected_clock_out timestamptz not null,
  correction_reason text not null check (btrim(correction_reason) <> ''),
  corrected_by uuid not null references auth.users(id) on delete restrict,
  corrected_at timestamptz not null default now()
);

create index attendance_corrections_attendance_id_corrected_at_idx
  on public.attendance_corrections (attendance_id, corrected_at desc);

alter table public.attendance_corrections enable row level security;
revoke all on table public.attendance_corrections from anon, authenticated;
grant select on table public.attendance_corrections to authenticated;

create policy "Admins can view attendance correction history"
  on public.attendance_corrections
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create or replace function public.reject_attendance_correction_mutation()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  raise exception 'Attendance correction history is append-only';
end
$function$;

create trigger attendance_corrections_append_only_trg
before update or delete on public.attendance_corrections
for each row execute function public.reject_attendance_correction_mutation();

create or replace function public.attendance_guard()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.clock_in    := now();
    new.created_at  := now();
    new.clock_out   := null;
    new.lunch_start := null;
    new.lunch_end   := null;
    return new;
  end if;

  if (auth.jwt()->'app_metadata'->>'role') = 'admin' then
    if new.clock_out is distinct from old.clock_out
       and (
         current_setting('amaze.attendance_correction_id', true) is distinct from old.id::text
         or nullif(btrim(current_setting('amaze.attendance_correction_reason', true)), '') is null
       )
    then
      raise exception 'Clock-out corrections must use admin_correct_attendance_clock_out';
    end if;
    return new;
  end if;

  new.id         := old.id;
  new.user_id    := old.user_id;
  new.staff_name := old.staff_name;
  new.clock_in   := old.clock_in;
  new.created_at := old.created_at;

  if old.clock_out is not null then
    new.clock_out := old.clock_out;
  elsif new.clock_out is not null then
    new.clock_out := now();
  end if;

  if old.lunch_start is not null then
    new.lunch_start := old.lunch_start;
  elsif new.lunch_start is not null then
    new.lunch_start := now();
  end if;

  if old.lunch_end is not null then
    new.lunch_end := old.lunch_end;
  elsif new.lunch_end is not null then
    if new.lunch_start is null then
      raise exception 'lunch end requires a lunch start';
    end if;
    new.lunch_end := now();
  end if;

  return new;
end
$function$;

create or replace function public.audit_attendance_clockout_correction()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_reason text;
  v_attendance_id text;
begin
  if new.clock_out is not distinct from old.clock_out then
    return new;
  end if;

  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin'
  then
    return new;
  end if;

  v_attendance_id := current_setting('amaze.attendance_correction_id', true);
  v_reason := nullif(btrim(current_setting('amaze.attendance_correction_reason', true)), '');

  if v_attendance_id is distinct from old.id::text or v_reason is null then
    raise exception 'Missing audited attendance correction context';
  end if;

  insert into public.attendance_corrections (
    attendance_id, original_clock_out, corrected_clock_out,
    correction_reason, corrected_by
  )
  values (new.id, old.clock_out, new.clock_out, v_reason, auth.uid());

  return new;
end
$function$;

create trigger attendance_clockout_correction_audit_trg
after update of clock_out on public.attendance
for each row execute function public.audit_attendance_clockout_correction();

create or replace function public.admin_correct_attendance_clock_out(
  p_attendance_id uuid,
  p_corrected_clock_out timestamptz,
  p_correction_reason text
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_clock_in timestamptz;
  v_old_clock_out timestamptz;
begin
  if auth.uid() is null
     or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin'
  then
    raise exception 'Only Admin users can correct staff clock-out times'
      using errcode = '42501';
  end if;

  if p_corrected_clock_out is null then
    raise exception 'Corrected clock-out time is required';
  end if;

  if nullif(btrim(coalesce(p_correction_reason, '')), '') is null then
    raise exception 'Correction reason is required';
  end if;

  select a.clock_in, a.clock_out
    into v_clock_in, v_old_clock_out
  from public.attendance a
  where a.id = p_attendance_id
  for update;

  if not found then
    raise exception 'Attendance record not found';
  end if;

  if p_corrected_clock_out < v_clock_in then
    raise exception 'Corrected clock-out cannot be earlier than clock-in';
  end if;

  if p_corrected_clock_out is not distinct from v_old_clock_out then
    raise exception 'Corrected clock-out is identical to the existing value';
  end if;

  perform pg_catalog.set_config('amaze.attendance_correction_id', p_attendance_id::text, true);
  perform pg_catalog.set_config('amaze.attendance_correction_reason', btrim(p_correction_reason), true);

  update public.attendance
  set clock_out = p_corrected_clock_out
  where id = p_attendance_id;

  return p_attendance_id;
end
$function$;

revoke all on function public.admin_correct_attendance_clock_out(uuid, timestamptz, text) from public, anon;
grant execute on function public.admin_correct_attendance_clock_out(uuid, timestamptz, text) to authenticated;
revoke all on function public.audit_attendance_clockout_correction() from public, anon, authenticated;
revoke all on function public.reject_attendance_correction_mutation() from public, anon, authenticated;
