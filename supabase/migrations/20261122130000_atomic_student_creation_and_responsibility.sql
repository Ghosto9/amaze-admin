-- Issue 4: atomic student creation and Admin-only staff responsibility history.
-- Additive only: existing student rows remain intact; legacy created_by values remain NULL.

begin;

alter table public.students
  add column if not exists created_by uuid references auth.users(id) on delete set null;

-- Prevent bypassing the atomic RPC with direct table inserts.
drop policy if exists students_insert_combined on public.students;
drop policy if exists staff_students_insert on public.students;
revoke insert on public.students from anon, authenticated;

create table if not exists public.student_responsibility_assignments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  staff_user_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  unassigned_at timestamptz,
  constraint student_responsibility_assignment_dates_check
    check (unassigned_at is null or unassigned_at >= assigned_at)
);

create unique index if not exists student_responsibility_one_active_assignment
  on public.student_responsibility_assignments(student_id)
  where unassigned_at is null;

create index if not exists student_responsibility_staff_history_idx
  on public.student_responsibility_assignments(staff_user_id, assigned_at desc);
create index if not exists student_responsibility_assigned_by_idx
  on public.student_responsibility_assignments(assigned_by);
create index if not exists students_created_by_idx on public.students(created_by);

alter table public.student_responsibility_assignments enable row level security;
revoke all on public.student_responsibility_assignments from anon, authenticated;
grant select on public.student_responsibility_assignments to authenticated;

drop policy if exists admin_read_student_responsibility_history
  on public.student_responsibility_assignments;
create policy admin_read_student_responsibility_history
  on public.student_responsibility_assignments
  for select to authenticated
  using (((select auth.jwt())->'app_metadata'->>'role') = 'admin');

create or replace function public.admin_list_active_staff()
returns table(user_id uuid, email text, display_name text)
language plpgsql
security definer
set search_path = pg_catalog
as $function$
begin
  if auth.uid() is null
     or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Admin access required';
  end if;

  return query
  select u.id,
         u.email::text,
         coalesce(
           nullif(pg_catalog.btrim(u.raw_user_meta_data->>'full_name'), ''),
           nullif(pg_catalog.btrim(u.raw_user_meta_data->>'name'), ''),
           u.email::text
         )
  from auth.users u
  where u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and u.raw_app_meta_data->>'role' = 'staff'
  order by 3, 2;
end;
$function$;

revoke all on function public.admin_list_active_staff() from public, anon;
grant execute on function public.admin_list_active_staff() to authenticated;

create or replace function public.admin_list_student_responsibility_history()
returns table(assignment_id uuid, student_code text, student_name text, staff_email text, staff_name text, assigned_by_email text, assigned_at timestamptz, unassigned_at timestamptz)
language plpgsql security definer set search_path = pg_catalog
as $function$
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'Admin access required';
  end if;
  return query
  select a.id, s.student_code, s.full_name, staff.email::text,
         coalesce(nullif(pg_catalog.btrim(staff.raw_user_meta_data->>'full_name'), ''), nullif(pg_catalog.btrim(staff.raw_user_meta_data->>'name'), ''), staff.email::text),
         actor.email::text, a.assigned_at, a.unassigned_at
  from public.student_responsibility_assignments a
  join public.students s on s.id = a.student_id
  join auth.users staff on staff.id = a.staff_user_id
  left join auth.users actor on actor.id = a.assigned_by
  order by a.assigned_at desc;
end;
$function$;
revoke all on function public.admin_list_student_responsibility_history() from public, anon;
grant execute on function public.admin_list_student_responsibility_history() to authenticated;

create or replace function public.admission_create_student_atomic(
  p_student_code text,
  p_full_name text,
  p_phone text default null,
  p_email text default null,
  p_staff_user_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_actor uuid := auth.uid();
  v_role text := auth.jwt()->'app_metadata'->>'role';
  v_assigned_staff uuid;
  v_student_id uuid;
  v_staff_active boolean;
begin
  if v_actor is null or v_role not in ('admin', 'staff') then
    raise exception 'Admin or Staff authentication required';
  end if;

  if nullif(pg_catalog.btrim(p_student_code), '') is null then
    raise exception 'Student code is required';
  end if;
  if nullif(pg_catalog.btrim(p_full_name), '') is null then
    raise exception 'Student name is required';
  end if;

  if v_role = 'staff' then
    if p_staff_user_id is not null and p_staff_user_id <> v_actor then
      raise exception 'Staff can assign a new student only to themselves';
    end if;
    v_assigned_staff := v_actor;
  else
    if p_staff_user_id is null then
      raise exception 'Admin must select a responsible Staff member';
    end if;
    v_assigned_staff := p_staff_user_id;
  end if;

  select exists (
    select 1 from auth.users u
    where u.id = v_assigned_staff
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
      and u.raw_app_meta_data->>'role' = 'staff'
  ) into v_staff_active;

  if not v_staff_active then
    raise exception 'Selected Staff account is not active';
  end if;

  insert into public.students(student_code, full_name, phone, email, created_by)
  values (
    pg_catalog.btrim(p_student_code),
    pg_catalog.btrim(p_full_name),
    nullif(pg_catalog.btrim(coalesce(p_phone, '')), ''),
    nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), ''),
    v_actor
  )
  returning id into v_student_id;

  insert into public.student_responsibility_assignments
    (student_id, staff_user_id, assigned_by)
  values
    (v_student_id, v_assigned_staff, v_actor);

  return v_student_id;
end;
$function$;

revoke all on function public.admission_create_student_atomic(text, text, text, text, uuid)
  from public, anon;
grant execute on function public.admission_create_student_atomic(text, text, text, text, uuid)
  to authenticated;

commit;
