-- Preserve normal Admin self clock-out while requiring the audited RPC
-- for all administrative clock-out corrections to attendance records.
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
    if new.clock_out is distinct from old.clock_out then
      if auth.uid() = old.user_id
         and old.clock_out is null
         and new.clock_out is not null
         and current_setting('amaze.attendance_correction_id', true) is null
      then
        new.clock_out := now();
        return new;
      end if;

      if current_setting('amaze.attendance_correction_id', true) is distinct from old.id::text
         or nullif(btrim(current_setting('amaze.attendance_correction_reason', true)), '') is null
      then
        raise exception 'Clock-out corrections must use admin_correct_attendance_clock_out';
      end if;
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
