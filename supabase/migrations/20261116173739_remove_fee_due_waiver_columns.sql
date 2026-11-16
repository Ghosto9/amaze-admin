begin;

drop view public.v_fee_due_balances;

alter table public.fee_dues
  drop column if exists waived_at,
  drop column if exists waived_reason;

create or replace function public.admission_freeze_paid_installment()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  if (new.amount_due is distinct from old.amount_due or new.admission_id is distinct from old.admission_id
      or new.installment_number is distinct from old.installment_number)
     and exists(select 1 from public.payment_allocations where fee_due_id=old.id and entry_type='allocation') then
    raise exception 'installment with allocation history cannot be restructured';
  end if;
  return new;
end
$function$;

create or replace function public.admission_validate_allocation_ledger()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
declare
  v_status text;
  v_admission uuid;
  v_student uuid;
  v_received numeric(12,2);
  v_due numeric(12,2);
  v_source public.payment_allocations%rowtype;
  v_receipt_net numeric(14,2);
  v_due_net numeric(14,2);
  v_reversed numeric(14,2);
begin
  if tg_op <> 'INSERT' then
    raise exception 'allocation ledger is append-only; use correction RPC';
  end if;
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  if pg_catalog.current_setting('amaze.allocation_rpc',true) is distinct from 'on' then
    raise exception 'allocation ledger inserts are RPC-only';
  end if;
  new.created_by := auth.uid();

  select status into v_status from public.admissions where id=new.admission_id for update;
  if not found then raise exception 'admission not found'; end if;
  select admission_id, student_id, amount_received into v_admission, v_student, v_received
    from public.payments where id=new.payment_id for update;
  if not found or v_admission <> new.admission_id then raise exception 'payment/admission mismatch'; end if;
  select amount_due into v_due from public.fee_dues
    where id=new.fee_due_id and admission_id=new.admission_id for update;
  if not found then raise exception 'installment/admission mismatch'; end if;

  if new.entry_type='allocation' then
    if new.reverses_allocation_id is not null or new.reversal_reason is not null then
      raise exception 'allocation row cannot carry reversal fields';
    end if;
    if v_status='cancelled' then raise exception 'cancelled installment is not collectible'; end if;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_receipt_net from public.payment_allocations where payment_id=new.payment_id;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_due_net from public.payment_allocations where fee_due_id=new.fee_due_id;
    if v_receipt_net + new.amount_allocated > v_received then raise exception 'allocation exceeds receipt amount'; end if;
    if v_due_net + new.amount_allocated > v_due then raise exception 'allocation exceeds installment outstanding balance'; end if;
  elsif new.entry_type='reversal' then
    if nullif(pg_catalog.btrim(new.reversal_reason),'') is null then raise exception 'reversal reason is required'; end if;
    select * into v_source from public.payment_allocations where id=new.reverses_allocation_id for update;
    if not found or v_source.entry_type <> 'allocation'
       or v_source.payment_id <> new.payment_id or v_source.fee_due_id <> new.fee_due_id
       or v_source.admission_id <> new.admission_id then
      raise exception 'reversal must reference its matching original allocation';
    end if;
    select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations
      where entry_type='reversal' and reverses_allocation_id=v_source.id;
    if v_reversed + new.amount_allocated > v_source.amount_allocated then
      raise exception 'reversal exceeds unreversed original allocation';
    end if;
  else
    raise exception 'unknown allocation ledger entry type';
  end if;
  return new;
end
$function$;

drop function if exists public.admission_create_with_schedule(text, uuid, uuid, date, numeric, numeric, jsonb, date, date, text);

create or replace function public.admission_create_with_schedule(
  p_admission_number text,
  p_student_id uuid,
  p_course_id uuid,
  p_admission_date date,
  p_course_fee numeric,
  p_installments jsonb,
  p_expected_end_date date default null::date
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_id uuid;
  v_total numeric(14,2);
  v_count integer;
  v_min_number integer;
  v_max_number integer;
  v_course_active boolean;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  perform pg_catalog.set_config('amaze.admission_create_rpc','on',true);

  if nullif(pg_catalog.btrim(p_admission_number),'') is null then raise exception 'admission number required'; end if;
  if p_admission_date is null or p_course_fee is null or p_course_fee < 0 then
    raise exception 'invalid admission date or course fee';
  end if;
  if p_installments is null or pg_catalog.jsonb_typeof(p_installments) is distinct from 'array' then
    raise exception 'installments must be a JSON array';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
    where installment_number is null or installment_number <= 0 or amount_due is null or amount_due <= 0 or due_date is null
  ) then raise exception 'invalid installment row'; end if;
  if exists (
    select installment_number from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text)
    group by installment_number having pg_catalog.count(*) > 1
  ) then raise exception 'duplicate installment number'; end if;

  select pg_catalog.count(*), pg_catalog.sum(amount_due)::numeric(14,2),
         pg_catalog.min(installment_number), pg_catalog.max(installment_number)
    into v_count, v_total, v_min_number, v_max_number
    from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer, amount_due numeric(12,2), due_date date, installment_label text);
  if v_count > 0 and (v_min_number <> 1 or v_max_number <> v_count) then
    raise exception 'installment numbers must be sequential from 1 through %', v_count;
  end if;
  if v_count=0 and p_course_fee <> 0 then raise exception 'at least one installment required when course fee is positive'; end if;
  if v_count>0 and p_course_fee=0 then raise exception 'zero-fee admission must have an empty installment schedule'; end if;
  if v_count>0 and v_total <> p_course_fee then
    raise exception 'installment total (%) must equal course fee (%)', v_total, p_course_fee;
  end if;

  perform 1 from public.students where id=p_student_id for update;
  if not found then raise exception 'student not found'; end if;
  select is_active into v_course_active from public.courses where id=p_course_id for share;
  if not found or not v_course_active then raise exception 'active course not found'; end if;

  insert into public.admissions(admission_number,student_id,course_id,admission_date,course_fee,status,expected_end_date)
    values(pg_catalog.btrim(p_admission_number),p_student_id,p_course_id,p_admission_date,p_course_fee,'active',p_expected_end_date)
    returning id into v_id;
  insert into public.fee_dues(admission_id,installment_number,installment_label,amount_due,due_date)
    select v_id,x.installment_number,x.installment_label,x.amount_due,x.due_date
    from pg_catalog.jsonb_to_recordset(p_installments)
      as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
    order by x.installment_number;
  return v_id;
end
$function$;

revoke all on function public.admission_create_with_schedule(text, uuid, uuid, date, numeric, jsonb, date) from public, anon;
grant execute on function public.admission_create_with_schedule(text, uuid, uuid, date, numeric, jsonb, date) to authenticated, service_role;

create view public.v_fee_due_balances as
select
  d.id as fee_due_id,
  d.admission_id,
  d.installment_number,
  d.installment_label,
  d.amount_due,
  coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)::numeric(12,2) as paid_amount,
  (d.amount_due - coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0))::numeric(12,2) as balance_amount,
  d.due_date,
  case
    when coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)=0 then 'pending'::text
    when coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)<d.amount_due then 'partial'::text
    else 'paid'::text
  end as status
from public.fee_dues d
left join public.payment_allocations a on a.fee_due_id=d.id
group by d.id;

grant select on public.v_fee_due_balances to authenticated, service_role;

commit;