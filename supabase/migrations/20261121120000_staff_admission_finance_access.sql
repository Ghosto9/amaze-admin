-- Staff admission/fee operations: scoped permissions only.
-- Admin-only course catalogue and receipt correction/reversal operations remain unchanged.
begin;

create policy staff_students_select on public.students for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_students_insert on public.students for insert to authenticated
  with check ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_courses_select on public.courses for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_admissions_select on public.admissions for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_admissions_update on public.admissions for update to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff')
  with check ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_dues_select on public.fee_dues for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_dues_update on public.fee_dues for update to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff')
  with check ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_payments_select on public.payments for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_payments_insert on public.payments for insert to authenticated
  with check ((select auth.jwt()->'app_metadata'->>'role')='staff');
create policy staff_allocations_read on public.payment_allocations for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'role')='staff');

create or replace function public.admission_create_with_schedule(
  p_admission_number text,p_student_id uuid,p_course_id uuid,p_admission_date date,
  p_course_fee numeric(12,2),p_discount_amount numeric(12,2),p_installments jsonb,
  p_start_date date default null,p_expected_end_date date default null,p_remarks text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid; v_net numeric(12,2); v_total numeric(14,2); v_count integer; v_min_number integer; v_max_number integer; v_course_active boolean;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') not in ('admin','staff') then raise exception 'admin authentication required'; end if;
  perform pg_catalog.set_config('amaze.admission_create_rpc','on',true);
  if nullif(pg_catalog.btrim(p_admission_number),'') is null then raise exception 'admission number required'; end if;
  if p_course_fee is null or p_course_fee<0 or p_discount_amount is null or p_discount_amount<0 or p_discount_amount>p_course_fee then raise exception 'invalid course fee/discount'; end if;
  if p_installments is null or pg_catalog.jsonb_typeof(p_installments) is distinct from 'array' then raise exception 'installments must be a JSON array'; end if;
  if exists(select 1 from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
     where installment_number is null or installment_number<=0 or amount_due is null or amount_due<=0 or due_date is null) then raise exception 'invalid installment row'; end if;
  if exists(select installment_number from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
     group by installment_number having pg_catalog.count(*)>1) then raise exception 'duplicate installment number'; end if;
  select pg_catalog.count(*),pg_catalog.sum(amount_due)::numeric(14,2),pg_catalog.min(installment_number),pg_catalog.max(installment_number)
    into v_count,v_total,v_min_number,v_max_number
    from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text);
  if v_min_number<>1 or v_max_number<>v_count then raise exception 'installment numbers must be sequential from 1 through %',v_count; end if;
  v_net:=p_course_fee-p_discount_amount;
  if pg_catalog.jsonb_array_length(p_installments)=0 and v_net<>0 then raise exception 'at least one installment required when net fee is positive'; end if;
  if pg_catalog.jsonb_array_length(p_installments)>0 and v_net=0 then raise exception 'zero-fee admission must have an empty installment schedule'; end if;
  if v_total<>v_net then raise exception 'installment total (%) must equal net fee (%)',v_total,v_net; end if;
  perform 1 from public.students where id=p_student_id for update;
  if not found then raise exception 'student not found'; end if;
  select is_active into v_course_active from public.courses where id=p_course_id for share;
  if not found or not v_course_active then raise exception 'active course not found'; end if;
  insert into public.admissions(admission_number,student_id,course_id,admission_date,course_fee,discount_amount,status,start_date,expected_end_date,created_by,remarks)
    values(pg_catalog.btrim(p_admission_number),p_student_id,p_course_id,p_admission_date,p_course_fee,p_discount_amount,'active',p_start_date,p_expected_end_date,auth.uid(),p_remarks)
    returning id into v_id;
  insert into public.fee_dues(admission_id,installment_number,installment_label,amount_due,due_date)
    select v_id,x.installment_number,x.installment_label,x.amount_due,x.due_date
    from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
    order by x.installment_number;
  return v_id;
end $$;

create or replace function public.admission_allocate_payment(p_payment_id uuid,p_fee_due_id uuid,p_amount numeric,p_note text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_admission uuid; v_status text; v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') not in ('admin','staff') then raise exception 'admin authentication required'; end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if p_amount is null or p_amount<=0 then raise exception 'allocation must be positive'; end if;
  select admission_id into v_admission from public.payments where id=p_payment_id;
  if not found then raise exception 'payment not found'; end if;
  select status into v_status from public.admissions where id=v_admission for update;
  if not found then raise exception 'admission is missing'; end if;
  perform 1 from public.payments where id=p_payment_id for update;
  perform 1 from public.fee_dues where id=p_fee_due_id and admission_id=v_admission for update;
  if not found then raise exception 'installment not found for this admission'; end if;
  insert into public.payment_allocations(payment_id,fee_due_id,admission_id,entry_type,amount_allocated,entry_note,created_by)
    values(p_payment_id,p_fee_due_id,v_admission,'allocation',p_amount,p_note,auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.admission_stamp_payment_actor() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_status text;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') not in ('admin','staff') then
    raise exception 'admin authentication required';
  end if;
  select status into v_status from public.admissions where id=new.admission_id for update;
  if not found or v_status='cancelled' then raise exception 'cannot record a receipt for a missing or cancelled admission'; end if;
  new.received_by:=auth.uid();
  return new;
end $$;

create or replace function public.admission_require_atomic_schedule_rpc() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if auth.uid() is null
     or (auth.jwt()->'app_metadata'->>'role') not in ('admin','staff')
     or pg_catalog.current_setting('amaze.admission_create_rpc',true) is distinct from 'on' then
    raise exception 'admission and fee schedule inserts are RPC-only';
  end if;
  return new;
end $$;

create or replace function public.admission_validate_allocation_ledger() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_status text; v_admission uuid; v_student uuid; v_received numeric(12,2);
        v_due numeric(12,2); v_waived timestamptz; v_source public.payment_allocations%rowtype;
        v_receipt_net numeric(14,2); v_due_net numeric(14,2); v_reversed numeric(14,2);
begin
  if tg_op <> 'INSERT' then raise exception 'allocation ledger is append-only; use correction RPC'; end if;
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') not in ('admin','staff') then
    raise exception 'admin authentication required';
  end if;
  if pg_catalog.current_setting('amaze.allocation_rpc',true) is distinct from 'on' then
    raise exception 'allocation ledger inserts are RPC-only';
  end if;
  new.created_by:=auth.uid();

  -- Serialize all money changes for an admission. Lock order is Admission -> Payment -> Fee Due.
  select status into v_status from public.admissions where id=new.admission_id for update;
  if not found then raise exception 'admission not found'; end if;
  select admission_id,student_id,amount_received into v_admission,v_student,v_received
    from public.payments where id=new.payment_id for update;
  if not found or v_admission<>new.admission_id then raise exception 'payment/admission mismatch'; end if;
  select amount_due,waived_at into v_due,v_waived from public.fee_dues
    where id=new.fee_due_id and admission_id=new.admission_id for update;
  if not found then raise exception 'installment/admission mismatch'; end if;

  if new.entry_type='allocation' then
    if new.reverses_allocation_id is not null or new.reversal_reason is not null then raise exception 'allocation row cannot carry reversal fields'; end if;
    if v_status='cancelled' or v_waived is not null then raise exception 'cancelled/waived installment is not collectible'; end if;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_receipt_net from public.payment_allocations where payment_id=new.payment_id;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_due_net from public.payment_allocations where fee_due_id=new.fee_due_id;
    if v_receipt_net+new.amount_allocated>v_received then raise exception 'allocation exceeds receipt amount'; end if;
    if v_due_net+new.amount_allocated>v_due then raise exception 'allocation exceeds installment outstanding balance'; end if;
  elsif new.entry_type='reversal' then
    if nullif(pg_catalog.btrim(new.reversal_reason),'') is null then raise exception 'reversal reason is required'; end if;
    select * into v_source from public.payment_allocations where id=new.reverses_allocation_id for update;
    if not found or v_source.entry_type<>'allocation'
       or v_source.payment_id<>new.payment_id or v_source.fee_due_id<>new.fee_due_id
       or v_source.admission_id<>new.admission_id then raise exception 'reversal must reference its matching original allocation'; end if;
    select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations
      where entry_type='reversal' and reverses_allocation_id=v_source.id;
    if v_reversed+new.amount_allocated>v_source.amount_allocated then raise exception 'reversal exceeds unreversed original allocation'; end if;
  else
    raise exception 'unknown allocation ledger entry type';
  end if;
  return new;
end $$;

commit;
