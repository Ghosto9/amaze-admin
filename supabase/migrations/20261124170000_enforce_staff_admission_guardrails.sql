-- Amaze Admin: enforce Staff assignment, discount and cancellation boundaries.
-- Forward-only migration. Does not update or delete existing business records.

begin;

create or replace function public.admission_create_with_schedule(
  p_admission_number text,
  p_student_id uuid,
  p_course_id uuid,
  p_admission_date date,
  p_course_fee numeric,
  p_installments jsonb,
  p_expected_end_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_id uuid;
  v_total numeric(14,2);
  v_count integer;
  v_min_number integer;
  v_max_number integer;
  v_course_active boolean;
  v_list_fee numeric(14,2);
  v_role text := auth.jwt()->'app_metadata'->>'role';
begin
  if auth.uid() is null or coalesce(v_role, '') not in ('admin', 'staff') then
    raise exception 'admin or staff authentication required';
  end if;

  if p_student_id is null or p_course_id is null or p_admission_date is null then
    raise exception 'student, course, and admission date are required';
  end if;

  -- SECURITY DEFINER bypasses RLS; Staff assignment must be checked here.
  if v_role = 'staff' and not private.staff_is_assigned_student(p_student_id) then
    raise exception 'Staff can create an admission only for an assigned student';
  end if;

  if nullif(pg_catalog.btrim(p_admission_number),'') is null then
    raise exception 'admission number required';
  end if;
  if p_course_fee is null or p_course_fee < 0 then
    raise exception 'course fee must be zero or greater';
  end if;
  if p_expected_end_date is not null and p_expected_end_date < p_admission_date then
    raise exception 'expected end date cannot be before admission date';
  end if;
  if p_installments is null or pg_catalog.jsonb_typeof(p_installments) is distinct from 'array' then
    raise exception 'installments must be a JSON array';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
    where installment_number is null or installment_number <= 0
       or amount_due is null or amount_due <= 0 or due_date is null
  ) then
    raise exception 'each installment needs a positive number, positive amount, and due date';
  end if;

  if exists (
    select installment_number
    from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
    group by installment_number
    having pg_catalog.count(*) > 1
  ) then
    raise exception 'duplicate installment number';
  end if;

  select pg_catalog.count(*),
         coalesce(pg_catalog.sum(amount_due),0)::numeric(14,2),
         pg_catalog.min(installment_number),
         pg_catalog.max(installment_number)
    into v_count, v_total, v_min_number, v_max_number
  from pg_catalog.jsonb_to_recordset(p_installments)
    as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text);

  if v_count > 0 and (v_min_number <> 1 or v_max_number <> v_count) then
    raise exception 'installment numbers must be sequential from 1 through %', v_count;
  end if;
  if p_course_fee = 0 and v_count <> 0 then
    raise exception 'zero-fee admission must have an empty installment schedule';
  end if;
  if p_course_fee > 0 and v_count = 0 then
    raise exception 'at least one installment is required for a positive course fee';
  end if;
  if v_total <> p_course_fee then
    raise exception 'installment total (%) must equal course fee (%)', v_total, p_course_fee;
  end if;

  perform 1 from public.students where id = p_student_id for update;
  if not found then
    raise exception 'student not found';
  end if;

  select is_active, list_fee
    into v_course_active, v_list_fee
  from public.courses
  where id = p_course_id
  for share;
  if not found or not v_course_active then
    raise exception 'active course not found';
  end if;

  -- Only Admin can approve a fee below the published course list fee.
  if v_role = 'staff' and p_course_fee < coalesce(v_list_fee, 0) then
    raise exception 'discount requires Admin approval';
  end if;

  if exists (
    select 1 from public.admissions
    where student_id = p_student_id and status = 'active'
  ) then
    raise exception 'student already has an active admission';
  end if;

  perform pg_catalog.set_config('amaze.admission_create_rpc','on',true);

  insert into public.admissions (
    admission_number, student_id, course_id, admission_date,
    course_fee, status, expected_end_date
  ) values (
    pg_catalog.btrim(p_admission_number), p_student_id, p_course_id,
    p_admission_date, p_course_fee, 'active', p_expected_end_date
  )
  returning id into v_id;

  insert into public.fee_dues (
    admission_id, installment_number, installment_label, amount_due, due_date
  )
  select
    v_id, x.installment_number, x.installment_label, x.amount_due, x.due_date
  from pg_catalog.jsonb_to_recordset(p_installments)
    as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
  order by x.installment_number;

  return v_id;
end
$function$;

create or replace function public.admission_allocate_payment(
  p_payment_id uuid,
  p_fee_due_id uuid,
  p_amount numeric
)
returns uuid
language plpgsql
security definer
set search_path = 'pg_catalog'
as $function$
declare
  v_admission uuid;
  v_student_id uuid;
  v_status text;
  v_id uuid;
  v_role text := auth.jwt()->'app_metadata'->>'role';
begin
  if auth.uid() is null or coalesce(v_role, '') not in ('admin', 'staff') then
    raise exception 'admin or staff authentication required';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'allocation must be positive';
  end if;

  select admission_id, student_id
    into v_admission, v_student_id
  from public.payments
  where id = p_payment_id;
  if not found then
    raise exception 'payment not found';
  end if;

  -- SECURITY DEFINER bypasses RLS; Staff assignment must be checked here.
  if v_role = 'staff' and not private.staff_is_assigned_student(v_student_id) then
    raise exception 'Staff can allocate a payment only for an assigned student';
  end if;

  select status into v_status
  from public.admissions
  where id = v_admission
  for update;
  if not found then
    raise exception 'admission is missing';
  end if;
  if v_status = 'cancelled' then
    raise exception 'cancelled admission is not collectible';
  end if;

  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  perform 1 from public.payments where id = p_payment_id for update;
  perform 1 from public.fee_dues
  where id = p_fee_due_id and admission_id = v_admission
  for update;
  if not found then
    raise exception 'installment not found for this admission';
  end if;

  insert into public.payment_allocations(
    payment_id, fee_due_id, admission_id, entry_type, amount_allocated, created_by
  )
  values(
    p_payment_id, p_fee_due_id, v_admission, 'allocation', p_amount, auth.uid()
  )
  returning id into v_id;

  return v_id;
end
$function$;

create or replace function private.guard_staff_admission_changes()
returns trigger
language plpgsql
set search_path = 'pg_catalog'
as $function$
declare
  v_role text := auth.jwt()->'app_metadata'->>'role';
  v_list_fee numeric(14,2);
begin
  if v_role = 'staff' then
    if new.course_id is distinct from old.course_id then
      raise exception 'Only Admin can change the course on an existing admission';
    end if;

    if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
      raise exception 'Only Admin can cancel an admission';
    end if;

    if new.course_fee is distinct from old.course_fee then
      select list_fee into v_list_fee
      from public.courses
      where id = new.course_id;

      if new.course_fee < coalesce(v_list_fee, 0) then
        raise exception 'Discount requires Admin approval';
      end if;
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists guard_staff_admission_changes on public.admissions;
create trigger guard_staff_admission_changes
before update of status, course_fee on public.admissions
for each row execute function private.guard_staff_admission_changes();

commit;
