-- Source migration retained for repository history; this timestamped file was not applied to production.
-- The equivalent RPC replacement was applied under migration history name
-- admission_schema_alignment_replace_existing_rpc (version 20261116174031).
-- Aligns admission creation with the verified 10-column public.admissions schema.
-- Cancellation is intentionally excluded until an audited cancellation workflow is designed.

begin;

drop function if exists public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text);

create or replace function public.admission_create_with_schedule(
  p_admission_number text,
  p_student_id uuid,
  p_course_id uuid,
  p_admission_date date,
  p_course_fee numeric,
  p_installments jsonb,
  p_expected_end_date date default null
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_id uuid;
  v_total numeric(14,2);
  v_count integer;
  v_min_number integer;
  v_max_number integer;
  v_course_active boolean;
begin
  if auth.uid() is null
     or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;

  perform pg_catalog.set_config('amaze.admission_create_rpc','on',true);

  if nullif(pg_catalog.btrim(p_admission_number),'') is null then
    raise exception 'admission number required';
  end if;
  if p_student_id is null or p_course_id is null or p_admission_date is null then
    raise exception 'student, course, and admission date are required';
  end if;
  if p_course_fee is null or p_course_fee < 0 then
    raise exception 'course fee must be zero or greater';
  end if;
  if p_expected_end_date is not null and p_expected_end_date < p_admission_date then
    raise exception 'expected end date cannot be before admission date';
  end if;
  if p_installments is null
     or pg_catalog.jsonb_typeof(p_installments) is distinct from 'array' then
    raise exception 'installments must be a JSON array';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
    where installment_number is null
       or installment_number <= 0
       or amount_due is null
       or amount_due <= 0
       or due_date is null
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

  -- Lock the student row so concurrent requests cannot create two active admissions.
  perform 1 from public.students where id = p_student_id for update;
  if not found then
    raise exception 'student not found';
  end if;

  if exists (
    select 1 from public.admissions
    where student_id = p_student_id and status = 'active'
  ) then
    raise exception 'student already has an active admission';
  end if;

  select is_active into v_course_active
  from public.courses
  where id = p_course_id
  for share;
  if not found or not v_course_active then
    raise exception 'active course not found';
  end if;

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

alter function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date) owner to postgres;
revoke all on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date) from public, anon, authenticated;
grant execute on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date) to authenticated;

commit;
