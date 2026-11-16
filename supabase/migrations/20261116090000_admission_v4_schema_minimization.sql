begin;

set local lock_timeout = '5s';

do $preflight$
declare
  v_count integer;
begin
  select count(*) into v_count
  from information_schema.columns
  where table_schema='public' and
    (table_name,column_name) in (
      ('admissions','discount_amount'),('admissions','net_fee'),
      ('admissions','cancellation_note'),('payment_allocations','reversal_reason'),
      ('courses','description')
    );
  if v_count <> 5 then
    raise exception 'expected exactly five legacy columns before minimization, found %',v_count;
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.admissions'::regclass and conname='admissions_check') then
    raise exception 'expected admissions_check discount constraint';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.payment_allocations'::regclass and conname='payment_allocations_check') then
    raise exception 'expected payment_allocations_check reversal constraint';
  end if;
end
$preflight$;

-- Replace dependencies before dropping the columns. No CASCADE is used.
alter table public.admissions drop constraint admissions_check;
alter table public.payment_allocations drop constraint payment_allocations_check;

-- Preserve historical reversal explanations before removing their legacy storage.
alter table public.payment_allocations disable trigger payment_allocations_append_only;
update public.payment_allocations
set entry_note=coalesce(entry_note,reversal_reason)
where entry_type='reversal';
alter table public.payment_allocations enable trigger payment_allocations_append_only;

alter table public.payment_allocations
  add constraint payment_allocations_check
  check (
    (entry_type='allocation' and reverses_allocation_id is null)
    or
    (entry_type='reversal' and reverses_allocation_id is not null
      and nullif(btrim(entry_note),'') is not null)
  );

drop trigger admissions_freeze_contract on public.admissions;
create trigger admissions_freeze_contract
  before update of course_fee on public.admissions
  for each row execute function public.admission_freeze_contract_after_schedule();

create or replace function public.admission_freeze_contract_after_schedule()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if new.course_fee is distinct from old.course_fee
     and exists(select 1 from public.fee_dues where admission_id=old.id) then
    raise exception 'contract amount is frozen after schedule creation';
  end if;
  return new;
end
$function$;

create or replace function public.admission_check_schedule_total()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
declare
  v_admission uuid;
  v_fee numeric(12,2);
  v_total numeric(14,2);
begin
  if tg_table_name='admissions' then
    if tg_op='DELETE' then
      v_admission:=old.id;
    else
      v_admission:=new.id;
    end if;
    select course_fee into v_fee from public.admissions where id=v_admission;
    if not found then return null; end if;
    select coalesce(sum(amount_due),0) into v_total from public.fee_dues where admission_id=v_admission;
    if v_total<>v_fee then
      raise exception 'installment schedule total (%) must equal course fee (%)',v_total,v_fee;
    end if;
    return null;
  end if;

  -- For a fee_due UPDATE that moves the row, validate both affected admissions.
  if tg_op <> 'INSERT' then
    v_admission:=old.admission_id;
    select course_fee into v_fee from public.admissions where id=v_admission;
    if found then
      select coalesce(sum(amount_due),0) into v_total from public.fee_dues where admission_id=v_admission;
      if v_total<>v_fee then
        raise exception 'installment schedule total (%) must equal course fee (%) for admission %',v_total,v_fee,v_admission;
      end if;
    end if;
  end if;

  if tg_op <> 'DELETE' then
    v_admission:=new.admission_id;
    select course_fee into v_fee from public.admissions where id=v_admission;
    if found then
      select coalesce(sum(amount_due),0) into v_total from public.fee_dues where admission_id=v_admission;
      if v_total<>v_fee then
        raise exception 'installment schedule total (%) must equal course fee (%) for admission %',v_total,v_fee,v_admission;
      end if;
    end if;
  end if;
  return null;
end
$function$;

create or replace function public.admission_validate_allocation_ledger()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
declare
  v_status text;
  v_admission uuid;
  v_student uuid;
  v_received numeric(12,2);
  v_due numeric(12,2);
  v_waived timestamptz;
  v_source public.payment_allocations%rowtype;
  v_receipt_net numeric(14,2);
  v_due_net numeric(14,2);
  v_reversed numeric(14,2);
begin
  if tg_op <> 'INSERT' then raise exception 'allocation ledger is append-only; use correction RPC'; end if;
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  if pg_catalog.current_setting('amaze.allocation_rpc',true) is distinct from 'on' then
    raise exception 'allocation ledger inserts are RPC-only';
  end if;
  new.created_by:=auth.uid();

  select status into v_status from public.admissions where id=new.admission_id for update;
  if not found then raise exception 'admission not found'; end if;
  select admission_id,student_id,amount_received into v_admission,v_student,v_received
    from public.payments where id=new.payment_id for update;
  if not found or v_admission<>new.admission_id then raise exception 'payment/admission mismatch'; end if;
  select amount_due,waived_at into v_due,v_waived from public.fee_dues
    where id=new.fee_due_id and admission_id=new.admission_id for update;
  if not found then raise exception 'installment/admission mismatch'; end if;

  if new.entry_type='allocation' then
    if new.reverses_allocation_id is not null then raise exception 'allocation row cannot reverse another entry'; end if;
    if v_status='cancelled' or v_waived is not null then raise exception 'cancelled/waived installment is not collectible'; end if;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_receipt_net from public.payment_allocations where payment_id=new.payment_id;
    select coalesce(sum(case when entry_type='allocation' then amount_allocated else -amount_allocated end),0)
      into v_due_net from public.payment_allocations where fee_due_id=new.fee_due_id;
    if v_receipt_net+new.amount_allocated>v_received then raise exception 'allocation exceeds receipt amount'; end if;
    if v_due_net+new.amount_allocated>v_due then raise exception 'allocation exceeds installment outstanding balance'; end if;
  elsif new.entry_type='reversal' then
    if nullif(pg_catalog.btrim(new.entry_note),'') is null then raise exception 'reversal reason is required in entry_note'; end if;
    select * into v_source from public.payment_allocations where id=new.reverses_allocation_id for update;
    if not found or v_source.entry_type<>'allocation'
       or v_source.payment_id<>new.payment_id or v_source.fee_due_id<>new.fee_due_id
       or v_source.admission_id<>new.admission_id then
      raise exception 'reversal must reference its matching original allocation';
    end if;
    select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations
      where entry_type='reversal' and reverses_allocation_id=v_source.id;
    if v_reversed+new.amount_allocated>v_source.amount_allocated then raise exception 'reversal exceeds unreversed original allocation'; end if;
  else
    raise exception 'unknown allocation ledger entry type';
  end if;
  return new;
end
$function$;

drop function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text);
create function public.admission_create_with_schedule(
  p_admission_number text,p_student_id uuid,p_course_id uuid,p_admission_date date,
  p_course_fee numeric(12,2),p_installments jsonb,
  p_start_date date default null,p_expected_end_date date default null,p_remarks text default null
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
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  perform pg_catalog.set_config('amaze.admission_create_rpc','on',true);
  if nullif(pg_catalog.btrim(p_admission_number),'') is null then raise exception 'admission number required'; end if;
  if p_course_fee is null or p_course_fee<0 then raise exception 'invalid course fee'; end if;
  if p_installments is null or pg_catalog.jsonb_typeof(p_installments) is distinct from 'array' then
    raise exception 'installments must be a JSON array';
  end if;
  if exists(select 1 from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
     where installment_number is null or installment_number<=0 or amount_due is null or amount_due<=0 or due_date is null) then
    raise exception 'invalid installment row';
  end if;
  if exists(select installment_number from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
     group by installment_number having pg_catalog.count(*)>1) then raise exception 'duplicate installment number'; end if;
  select pg_catalog.count(*),pg_catalog.sum(amount_due)::numeric(14,2),pg_catalog.min(installment_number),pg_catalog.max(installment_number)
    into v_count,v_total,v_min_number,v_max_number
    from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text);
  if v_count>0 and (v_min_number<>1 or v_max_number<>v_count) then
    raise exception 'installment numbers must be sequential from 1 through %',v_count;
  end if;
  if pg_catalog.jsonb_array_length(p_installments)=0 and p_course_fee<>0 then
    raise exception 'at least one installment required when course fee is positive';
  end if;
  if pg_catalog.jsonb_array_length(p_installments)>0 and p_course_fee=0 then
    raise exception 'zero-fee admission must have an empty installment schedule';
  end if;
  if coalesce(v_total,0)<>p_course_fee then
    raise exception 'installment total (%) must equal course fee (%)',coalesce(v_total,0),p_course_fee;
  end if;
  perform 1 from public.students where id=p_student_id for update;
  if not found then raise exception 'student not found'; end if;
  select is_active into v_course_active from public.courses where id=p_course_id for share;
  if not found or not v_course_active then raise exception 'active course not found'; end if;
  insert into public.admissions(admission_number,student_id,course_id,admission_date,course_fee,status,start_date,expected_end_date,created_by,remarks)
    values(pg_catalog.btrim(p_admission_number),p_student_id,p_course_id,p_admission_date,p_course_fee,'active',p_start_date,p_expected_end_date,auth.uid(),p_remarks)
    returning id into v_id;
  insert into public.fee_dues(admission_id,installment_number,installment_label,amount_due,due_date)
    select v_id,x.installment_number,x.installment_label,x.amount_due,x.due_date
    from pg_catalog.jsonb_to_recordset(p_installments) as x(installment_number integer,amount_due numeric(12,2),due_date date,installment_label text)
    order by x.installment_number;
  return v_id;
end
$function$;

create or replace function public.admission_reverse_allocation(p_allocation_id uuid,p_amount numeric,p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_source public.payment_allocations%rowtype;
  v_admission uuid;
  v_status text;
  v_reversed numeric(14,2);
  v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if p_amount is null or p_amount<=0 or nullif(pg_catalog.btrim(p_reason),'') is null then
    raise exception 'positive reversal amount and reason required';
  end if;
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation';
  if not found then raise exception 'original allocation not found'; end if;
  v_admission:=v_source.admission_id;
  select status into v_status from public.admissions where id=v_admission for update;
  if not found then raise exception 'admission not found'; end if;
  perform 1 from public.payments where id=v_source.payment_id for update;
  if not found then raise exception 'source payment not found'; end if;
  perform 1 from public.fee_dues where id=v_source.fee_due_id for update;
  if not found then raise exception 'source installment not found'; end if;
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation' for update;
  if not found then raise exception 'original allocation not found'; end if;
  if v_source.admission_id is distinct from v_admission then raise exception 'original allocation changed while acquiring locks'; end if;
  if v_source.admission_id is distinct from (select admission_id from public.fee_dues where id=v_source.fee_due_id)
     or v_source.admission_id is distinct from (select admission_id from public.payments where id=v_source.payment_id) then
    raise exception 'original allocation relationships changed while acquiring locks';
  end if;
  select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations
    where entry_type='reversal' and reverses_allocation_id=v_source.id;
  if p_amount>v_source.amount_allocated-v_reversed then raise exception 'reversal exceeds remaining original allocation'; end if;
  insert into public.payment_allocations(payment_id,fee_due_id,admission_id,entry_type,amount_allocated,reverses_allocation_id,entry_note,created_by)
    values(v_source.payment_id,v_source.fee_due_id,v_source.admission_id,'reversal',p_amount,v_source.id,pg_catalog.btrim(p_reason),auth.uid())
    returning id into v_id;
  return v_id;
end
$function$;

create or replace function public.admission_correct_allocation(
  p_allocation_id uuid,p_replacement_fee_due_id uuid,p_replacement_amount numeric,p_reason text
) returns table(reversal_id uuid,replacement_allocation_id uuid)
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  v_source public.payment_allocations%rowtype;
  v_status text;
  v_reversed numeric(14,2);
  v_remaining numeric(12,2);
  v_new uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if nullif(pg_catalog.btrim(p_reason),'') is null then raise exception 'correction reason required'; end if;
  if (p_replacement_fee_due_id is null and coalesce(p_replacement_amount,0)<>0)
     or (p_replacement_fee_due_id is not null and (p_replacement_amount is null or p_replacement_amount<=0)) then
    raise exception 'invalid replacement allocation';
  end if;
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation';
  if not found then raise exception 'original allocation not found'; end if;
  select status into v_status from public.admissions where id=v_source.admission_id for update;
  if not found or v_status='cancelled' then raise exception 'admission is missing or cancelled'; end if;
  perform 1 from public.payments where id=v_source.payment_id for update;
  if not found then raise exception 'source payment not found'; end if;
  perform 1 from public.fee_dues where id=v_source.fee_due_id for update;
  if not found then raise exception 'source installment not found'; end if;
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation' for update;
  if not found then raise exception 'original allocation not found'; end if;
  if v_source.admission_id is distinct from (select admission_id from public.fee_dues where id=v_source.fee_due_id)
     or v_source.admission_id is distinct from (select admission_id from public.payments where id=v_source.payment_id) then
    raise exception 'original allocation relationships changed while acquiring locks';
  end if;
  select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations
    where entry_type='reversal' and reverses_allocation_id=v_source.id;
  v_remaining:=v_source.amount_allocated-v_reversed;
  if v_remaining<=0 then raise exception 'allocation already fully reversed'; end if;
  insert into public.payment_allocations(payment_id,fee_due_id,admission_id,entry_type,amount_allocated,reverses_allocation_id,entry_note,created_by)
    values(v_source.payment_id,v_source.fee_due_id,v_source.admission_id,'reversal',v_remaining,v_source.id,pg_catalog.btrim(p_reason),auth.uid())
    returning id into reversal_id;
  if p_replacement_fee_due_id is not null then
    v_new:=public.admission_allocate_payment(v_source.payment_id,p_replacement_fee_due_id,p_replacement_amount,
      'Correction replacement: '||pg_catalog.btrim(p_reason));
  end if;
  replacement_allocation_id:=v_new;
  return next;
end
$function$;

alter function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date,date,text) owner to postgres;
alter function public.admission_reverse_allocation(uuid,numeric,text) owner to postgres;
alter function public.admission_correct_allocation(uuid,uuid,numeric,text) owner to postgres;
revoke all on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date,date,text) from public,anon,authenticated,service_role;
revoke all on function public.admission_reverse_allocation(uuid,numeric,text) from public,anon,authenticated,service_role;
revoke all on function public.admission_correct_allocation(uuid,uuid,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,jsonb,date,date,text) to authenticated,service_role;
grant execute on function public.admission_reverse_allocation(uuid,numeric,text) to authenticated,service_role;
grant execute on function public.admission_correct_allocation(uuid,uuid,numeric,text) to authenticated,service_role;

alter table public.admissions drop column discount_amount;
alter table public.admissions drop column net_fee;
alter table public.admissions drop column cancellation_note;
alter table public.payment_allocations drop column reversal_reason;
alter table public.courses drop column description;

commit;
