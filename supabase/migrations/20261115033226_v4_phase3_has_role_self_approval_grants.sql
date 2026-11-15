-- 1. Central role helper (additive; nothing calls it yet). Role comes only from trusted app_metadata.
create or replace function public.has_role(variadic p_roles text[])
returns boolean
language sql
stable
set search_path to 'pg_catalog'
as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = any (p_roles)
$$;
revoke execute on function public.has_role(text[]) from public, anon;
grant execute on function public.has_role(text[]) to authenticated;

-- 2. Nobody (Admin included) may change the status of their own leave request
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
    if old.user_id = auth.uid() then
      raise exception 'you cannot review your own leave request';
    end if;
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

-- backstop at policy level in case the trigger is ever dropped
alter policy "Admins can review leave requests" on public.leave_requests
  using ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
  with check ((((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
              and user_id <> (select auth.uid()));

-- 3. Least privilege on the two original tables (RLS only ever allowed 'authenticated';
--    anon and the destructive/structural privileges were Supabase defaults, never needed)
revoke all on public.attendance, public.leave_requests from anon;
revoke delete, truncate, references, trigger
  on public.attendance, public.leave_requests from authenticated;
