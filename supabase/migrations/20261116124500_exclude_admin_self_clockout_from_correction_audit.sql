-- A normal Admin self clock-out is an attendance event, not an
-- administrative correction, so it must not require a correction reason.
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

  if auth.uid() is not null
     and auth.uid() = old.user_id
     and old.clock_out is null
     and new.clock_out is not null
     and current_setting('amaze.attendance_correction_id', true) is null
  then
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
