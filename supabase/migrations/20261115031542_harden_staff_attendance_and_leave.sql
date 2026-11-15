-- 1. attendance: server-stamped times, tamper-proof identity fields
create or replace function public.attendance_guard()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  -- Service-role / SQL sessions have no end-user JWT and are trusted; RLS governs app users.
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

  -- UPDATE: admins may correct entries (table CHECKs still apply)
  if (auth.jwt()->'app_metadata'->>'role') = 'admin' then
    return new;
  end if;

  -- Staff: identity and clock-in are read-only (silently restored, so full-row updates from the app keep working)
  new.id         := old.id;
  new.user_id    := old.user_id;
  new.staff_name := old.staff_name;
  new.clock_in   := old.clock_in;
  new.created_at := old.created_at;

  -- Each timestamp can be set once, and is stamped with server time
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

revoke execute on function public.attendance_guard() from public, anon, authenticated;

create trigger attendance_guard_trg
  before insert or update on public.attendance
  for each row execute function public.attendance_guard();

-- 2. attendance: sanity checks
-- clock order is NOT VALID because 3 legacy rows (2026-10-22) predate server stamping
alter table public.attendance
  add constraint attendance_clock_order_chk
    check (clock_out is null or clock_out >= clock_in) not valid;

alter table public.attendance
  add constraint attendance_lunch_order_chk
    check (lunch_end is null or (lunch_start is not null and lunch_end >= lunch_start)),
  add constraint attendance_lunch_in_shift_chk
    check (lunch_start is null
           or (lunch_start >= clock_in and (clock_out is null or lunch_start <= clock_out)));

-- 3. leave_requests: valid dates, consistent review state, server-stamped reviewer
alter table public.leave_requests
  add constraint leave_dates_chk check (end_date >= start_date),
  add constraint leave_review_state_chk check (
    (status = 'pending' and reviewed_by is null and reviewed_at is null)
    or (status <> 'pending' and reviewed_by is not null and reviewed_at is not null));

create or replace function public.leave_requests_guard()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  if auth.uid() is null then
    return new;
  end if;

  -- request details are frozen after submission; only the review outcome may change
  new.id         := old.id;
  new.user_id    := old.user_id;
  new.staff_name := old.staff_name;
  new.leave_type := old.leave_type;
  new.start_date := old.start_date;
  new.end_date   := old.end_date;
  new.reason     := old.reason;
  new.created_at := old.created_at;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.reviewed_by := null;
      new.reviewed_at := null;
    else
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    end if;
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;

  return new;
end
$function$;

revoke execute on function public.leave_requests_guard() from public, anon, authenticated;

create trigger leave_requests_guard_trg
  before update on public.leave_requests
  for each row execute function public.leave_requests_guard();

-- 4. attendance policies: evaluate the JWT role once per statement, not per row
alter policy "Staff can view own attendance; admins can view all" on public.attendance
  using ((user_id = (select auth.uid()))
         or ((select (auth.jwt()->'app_metadata'->>'role')) = 'admin'));

alter policy "Staff can clock out their own entry; admins can edit all" on public.attendance
  using ((user_id = (select auth.uid()))
         or ((select (auth.jwt()->'app_metadata'->>'role')) = 'admin'))
  with check ((user_id = (select auth.uid()))
         or ((select (auth.jwt()->'app_metadata'->>'role')) = 'admin'));
