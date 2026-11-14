BEGIN;

-- AMAZE Admission V4 additive migration. Never drops or recreates existing attendance/leave tables.
-- Full baseline assertions run before any DDL. Apply only to isolated staging after review.
DO $preflight$
DECLARE v_missing text;
BEGIN
  IF to_regclass('public.attendance') IS NULL OR to_regclass('public.leave_requests') IS NULL THEN
    RAISE EXCEPTION 'V4 preflight: expected existing attendance and leave_requests tables';
  END IF;
  SELECT string_agg(format('%s.%s',x.table_name,x.column_name),', ')
    INTO v_missing
  FROM (VALUES
    ('attendance','id'),('attendance','user_id'),('attendance','staff_name'),('attendance','clock_in'),('attendance','clock_out'),('attendance','created_at'),('attendance','lunch_start'),('attendance','lunch_end'),
    ('leave_requests','id'),('leave_requests','user_id'),('leave_requests','staff_name'),('leave_requests','leave_type'),('leave_requests','start_date'),('leave_requests','end_date'),('leave_requests','reason'),('leave_requests','status'),('leave_requests','reviewed_by'),('leave_requests','reviewed_at'),('leave_requests','created_at')
  ) AS x(table_name,column_name)
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=x.table_name AND c.column_name=x.column_name);
  IF v_missing IS NOT NULL THEN RAISE EXCEPTION 'V4 preflight: missing required existing columns: %',v_missing; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.attendance'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.leave_requests'::regclass) THEN
    RAISE EXCEPTION 'V4 preflight: RLS must remain enabled on existing staff tables';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES
      ('attendance','Staff can view own attendance; admins can view all'),
      ('attendance','Staff can clock in for themselves'),
      ('attendance','Staff can clock out their own entry; admins can edit all'),
      ('leave_requests','Staff can view own leave; admins can view all'),
      ('leave_requests','Users can request their own leave'),
      ('leave_requests','Admins can review leave requests')
    ) expected(tablename,policyname)
    WHERE NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=expected.tablename AND p.policyname=expected.policyname)) THEN
    RAISE EXCEPTION 'V4 preflight: expected staff attendance/leave RLS policies are missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('students','courses','admissions','fee_dues','payments','payment_allocations','student_attendance','payment_receipt_corrections','v_fee_due_balances','v_payment_unallocated')) THEN
    RAISE EXCEPTION 'V4 preflight: an Admission object already exists; inspect schema and prepare a reviewed upgrade instead';
  END IF;
  IF to_regprocedure('public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text)') IS NOT NULL
     OR to_regprocedure('public.admission_allocate_payment(uuid,uuid,numeric,text)') IS NOT NULL
     OR to_regprocedure('public.admission_reverse_allocation(uuid,numeric,text)') IS NOT NULL
     OR to_regprocedure('public.admission_correct_allocation(uuid,uuid,numeric,text)') IS NOT NULL
     OR to_regprocedure('public.admission_record_receipt_correction(uuid,text,text,jsonb,uuid)') IS NOT NULL
     OR to_regprocedure('public.admission_reject_receipt_correction_mutation()') IS NOT NULL
     OR to_regprocedure('public.admission_stamp_receipt_correction()') IS NOT NULL THEN
    RAISE EXCEPTION 'V4 preflight: Admission RPC collision; inspect before migration';
  END IF;
END
$preflight$;

create table public.students (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  student_code text not null unique,
  full_name text not null,
  email text,
  phone text not null,
  alternate_phone text,
  date_of_birth date,
  address text,
  guardian_name text,
  guardian_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (nullif(trim(student_code),'') is not null),
  check (nullif(trim(full_name),'') is not null),
  check (nullif(trim(phone),'') is not null)
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  course_code text not null unique,
  course_name text not null,
  duration_days integer check (duration_days is null or duration_days > 0),
  list_fee numeric(12,2) not null check (list_fee >= 0),
  is_active boolean not null default true,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (nullif(trim(course_code),'') is not null),
  check (nullif(trim(course_name),'') is not null)
);

create table public.admissions (
  id uuid primary key default gen_random_uuid(),
  admission_number text not null unique,
  student_id uuid not null references public.students(id) on delete restrict,
  course_id uuid not null references public.courses(id) on delete restrict,
  admission_date date not null default current_date,
  course_fee numeric(12,2) not null check (course_fee >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0 and discount_amount <= course_fee),
  net_fee numeric(12,2) generated always as (course_fee-discount_amount) stored,
  status text not null default 'active' check (status in ('active','completed','cancelled','on_hold')),
  start_date date,
  expected_end_date date,
  actual_end_date date,
  cancelled_at timestamptz,
  cancellation_reason text,
  cancellation_note text,
  created_by uuid references auth.users(id) on delete set null,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,student_id),
  check (expected_end_date is null or start_date is null or expected_end_date >= start_date),
  check (status <> 'cancelled' or (cancelled_at is not null and nullif(trim(cancellation_reason),'') is not null))
);
create unique index admissions_one_active_per_student on public.admissions(student_id) where status='active';
create index admissions_student_history_idx on public.admissions(student_id,admission_date desc);

create table public.fee_dues (
  id uuid primary key default gen_random_uuid(),
  admission_id uuid not null references public.admissions(id) on delete restrict,
  installment_number integer not null check (installment_number > 0),
  installment_label text,
  amount_due numeric(12,2) not null check (amount_due > 0),
  due_date date not null,
  waived_at timestamptz,
  waived_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (admission_id,installment_number),
  unique (id,admission_id),
  check ((waived_at is null)=(waived_reason is null)),
  check (waived_reason is null or nullif(trim(waived_reason),'') is not null)
);
create index fee_dues_admission_due_date_idx on public.fee_dues(admission_id,due_date);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique,
  admission_id uuid not null,
  student_id uuid not null,
  payment_date timestamptz not null default now(),
  amount_received numeric(12,2) not null check (amount_received > 0),
  payment_mode text not null check (payment_mode in ('cash','upi','bank_transfer','card','cheque','other')),
  transaction_reference text,
  received_by uuid not null,
  remarks text,
  created_at timestamptz not null default now(),
  unique (id,admission_id),
  foreign key (admission_id,student_id) references public.admissions(id,student_id) on delete restrict
);
create index payments_admission_date_idx on public.payments(admission_id,payment_date desc);
create index payments_student_date_idx on public.payments(student_id,payment_date desc);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null,
  fee_due_id uuid not null,
  admission_id uuid not null,
  entry_type text not null default 'allocation' check (entry_type in ('allocation','reversal')),
  amount_allocated numeric(12,2) not null check (amount_allocated > 0),
  reverses_allocation_id uuid references public.payment_allocations(id) on delete restrict,
  reversal_reason text,
  entry_note text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (payment_id,admission_id) references public.payments(id,admission_id) on delete restrict,
  foreign key (fee_due_id,admission_id) references public.fee_dues(id,admission_id) on delete restrict,
  check ((entry_type='allocation' and reverses_allocation_id is null and reversal_reason is null)
      or (entry_type='reversal' and reverses_allocation_id is not null and nullif(trim(reversal_reason),'') is not null))
);
create index payment_allocations_payment_idx on public.payment_allocations(payment_id,created_at);
create index payment_allocations_fee_due_idx on public.payment_allocations(fee_due_id,created_at);
create index payment_allocations_reversal_idx on public.payment_allocations(reverses_allocation_id) where entry_type='reversal';

create table public.student_attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  attendance_date date not null,
  check_in timestamptz,
  check_out timestamptz,
  attendance_status text not null default 'present' check (attendance_status in ('present','absent','late','half_day','leave')),
  remarks text,
  marked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id,attendance_date),
  check (check_out is null or check_in is not null),
  check (check_out is null or check_out >= check_in)
);
create index student_attendance_student_date_idx on public.student_attendance(student_id,attendance_date desc);

-- Lightweight audit timestamps; immutable ledgers intentionally have no updated_at column.
create or replace function public.admission_touch_updated_at() returns trigger
language plpgsql set search_path=pg_catalog as $$ begin new.updated_at=pg_catalog.now(); return new; end $$;
create trigger students_touch_updated before update on public.students for each row execute function public.admission_touch_updated_at();
create trigger courses_touch_updated before update on public.courses for each row execute function public.admission_touch_updated_at();
create trigger admissions_touch_updated before update on public.admissions for each row execute function public.admission_touch_updated_at();
create trigger fee_dues_touch_updated before update on public.fee_dues for each row execute function public.admission_touch_updated_at();
create trigger student_attendance_touch_updated before update on public.student_attendance for each row execute function public.admission_touch_updated_at();

create or replace function public.admission_freeze_contract_after_schedule() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if (new.course_fee is distinct from old.course_fee or new.discount_amount is distinct from old.discount_amount)
     and exists(select 1 from public.fee_dues where admission_id=old.id) then
    raise exception 'contract amount is frozen after schedule creation';
  end if;
  return new;
end $$;
create trigger admissions_freeze_contract before update of course_fee,discount_amount on public.admissions
for each row execute function public.admission_freeze_contract_after_schedule();

create or replace function public.admission_freeze_cancellation_history() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if old.status='cancelled' and (new.status is distinct from old.status
      or new.cancelled_at is distinct from old.cancelled_at
      or new.cancellation_reason is distinct from old.cancellation_reason) then
    raise exception 'cancellation status and audit reason are immutable';
  end if;
  return new;
end $$;
create trigger admissions_cancellation_immutable before update on public.admissions
for each row execute function public.admission_freeze_cancellation_history();

create or replace function public.admission_freeze_paid_installment() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_status text;
begin
  if old.waived_at is not null and (new.waived_at is distinct from old.waived_at or new.waived_reason is distinct from old.waived_reason) then
    raise exception 'waiver history is immutable';
  end if;
  if old.waived_at is null and new.waived_at is not null then
    select status into v_status from public.admissions where id=new.admission_id;
    if v_status is distinct from 'cancelled' then raise exception 'only cancellation may waive a due'; end if;
  end if;
  if (new.amount_due is distinct from old.amount_due or new.admission_id is distinct from old.admission_id
      or new.installment_number is distinct from old.installment_number)
     and exists(select 1 from public.payment_allocations where fee_due_id=old.id and entry_type='allocation') then
    raise exception 'installment with allocation history cannot be restructured';
  end if;
  return new;
end $$;
create trigger fee_due_freeze_paid before update on public.fee_dues
for each row execute function public.admission_freeze_paid_installment();

-- Deferred total checks see the whole transaction, including every schedule row from the creator RPC.
create or replace function public.admission_check_schedule_total() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_admission uuid; v_net numeric(12,2); v_total numeric(14,2);
begin
  if tg_table_name='admissions' then
    if tg_op='DELETE' then v_admission:=old.id; else v_admission:=new.id; end if;
  else
    if tg_op='DELETE' then v_admission:=old.admission_id; else v_admission:=new.admission_id; end if;
  end if;
  select net_fee into v_net from public.admissions where id=v_admission;
  if not found then return null; end if;
  select coalesce(sum(amount_due),0) into v_total from public.fee_dues where admission_id=v_admission;
  if v_total<>v_net then raise exception 'installment schedule total (%) must equal admission net fee (%)',v_total,v_net; end if;
  return null;
end $$;
create constraint trigger fee_dues_schedule_total after insert or update or delete on public.fee_dues
deferrable initially deferred for each row execute function public.admission_check_schedule_total();
create constraint trigger admissions_schedule_total after insert or update on public.admissions
deferrable initially deferred for each row execute function public.admission_check_schedule_total();

-- Cancellation keeps every receipt/ledger row and waives only uncollected amounts.
create or replace function public.admission_waive_cancelled_due() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if new.status='cancelled' and old.status is distinct from 'cancelled' then
    update public.fee_dues d set waived_at=coalesce(new.cancelled_at,pg_catalog.now()),
      waived_reason=coalesce(nullif(pg_catalog.btrim(new.cancellation_reason),''),'admission cancelled'),updated_at=pg_catalog.now()
    where d.admission_id=new.id and d.waived_at is null
      and d.amount_due>coalesce((select sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end)
        from public.payment_allocations a where a.fee_due_id=d.id),0);
  end if;
  return new;
end $$;
create trigger admissions_waive_remaining_due after update of status on public.admissions
for each row execute function public.admission_waive_cancelled_due();

-- Receipts are append-only for every application role, even if a future grant is widened.
create or replace function public.admission_reject_payment_mutation() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin raise exception 'payment receipts are append-only; record a separate audited correction'; return null; end $$;
create trigger payments_append_only before update or delete on public.payments
for each row execute function public.admission_reject_payment_mutation();

create or replace function public.admission_stamp_payment_actor() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_status text;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  select status into v_status from public.admissions where id=new.admission_id for update;
  if not found or v_status='cancelled' then raise exception 'cannot record a receipt for a missing or cancelled admission'; end if;
  new.received_by:=auth.uid();
  return new;
end $$;
create trigger payments_stamp_actor before insert on public.payments
for each row execute function public.admission_stamp_payment_actor();

create or replace function public.admission_require_atomic_schedule_rpc() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if auth.uid() is null
     or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin'
     or pg_catalog.current_setting('amaze.admission_create_rpc',true) is distinct from 'on' then
    raise exception 'admission and fee schedule inserts are RPC-only';
  end if;
  return new;
end $$;
create trigger admissions_require_create_rpc before insert on public.admissions
for each row execute function public.admission_require_atomic_schedule_rpc();
create trigger fee_dues_require_create_rpc before insert on public.fee_dues
for each row execute function public.admission_require_atomic_schedule_rpc();

-- Ledger rows are append-only; a correction is a new reversal row linked to its original.
create or replace function public.admission_validate_allocation_ledger() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare v_status text; v_admission uuid; v_student uuid; v_received numeric(12,2);
        v_due numeric(12,2); v_waived timestamptz; v_source public.payment_allocations%rowtype;
        v_receipt_net numeric(14,2); v_due_net numeric(14,2); v_reversed numeric(14,2);
begin
  if tg_op <> 'INSERT' then raise exception 'allocation ledger is append-only; use correction RPC'; end if;
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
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
create trigger payment_allocations_append_only before insert or update or delete on public.payment_allocations
for each row execute function public.admission_validate_allocation_ledger();

create view public.v_fee_due_balances with (security_invoker=true) as
select d.id fee_due_id,d.admission_id,d.installment_number,d.installment_label,d.amount_due,
       coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)::numeric(12,2) paid_amount,
       case when d.waived_at is not null then 0::numeric(12,2) else
         (d.amount_due-coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0))::numeric(12,2) end balance_amount,
       d.waived_at,d.waived_reason,d.due_date,
       case when d.waived_at is not null then 'waived'
            when coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)=0 then 'pending'
            when coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)<d.amount_due then 'partial'
            else 'paid' end as status
from public.fee_dues d left join public.payment_allocations a on a.fee_due_id=d.id group by d.id;

create view public.v_payment_unallocated with (security_invoker=true) as
select p.id payment_id,p.receipt_number,p.admission_id,p.student_id,p.amount_received,
       coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0)::numeric(12,2) allocated_amount,
       (p.amount_received-coalesce(sum(case when a.entry_type='allocation' then a.amount_allocated else -a.amount_allocated end),0))::numeric(12,2) unallocated_amount
from public.payments p left join public.payment_allocations a on a.payment_id=p.id group by p.id;

-- Atomic creator: admission + complete schedule are inserted in this one statement/transaction.
create or replace function public.admission_create_with_schedule(
  p_admission_number text,p_student_id uuid,p_course_id uuid,p_admission_date date,
  p_course_fee numeric(12,2),p_discount_amount numeric(12,2),p_installments jsonb,
  p_start_date date default null,p_expected_end_date date default null,p_remarks text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_id uuid; v_net numeric(12,2); v_total numeric(14,2); v_count integer; v_min_number integer; v_max_number integer; v_course_active boolean;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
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

-- Receipt insert may use the authenticated admin grant; actor is stamped by a trigger.
create or replace function public.admission_allocate_payment(p_payment_id uuid,p_fee_due_id uuid,p_amount numeric,p_note text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_admission uuid; v_status text; v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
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

-- Append a full or partial reversal. The original allocation row is never updated/deleted.
create or replace function public.admission_reverse_allocation(p_allocation_id uuid,p_amount numeric,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_source public.payment_allocations%rowtype; v_admission uuid; v_status text; v_reversed numeric(14,2); v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if p_amount is null or p_amount<=0 or nullif(pg_catalog.btrim(p_reason),'') is null then raise exception 'positive reversal amount and reason required'; end if;
  -- Read source keys first, then lock in Admission -> Payment -> Fee Due -> Allocation order.
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation';
  if not found then raise exception 'original allocation not found'; end if;
  v_admission:=v_source.admission_id;
  select status into v_status from public.admissions where id=v_admission for update;
  if not found or (v_status='cancelled' and p_replacement_fee_due_id is not null) then raise exception 'after cancellation only reversal-only correction is allowed'; end if;
  perform 1 from public.payments where id=v_source.payment_id for update;
  if not found then raise exception 'source payment not found'; end if;
  perform 1 from public.fee_dues where id=v_source.fee_due_id for update;
  if not found then raise exception 'source installment not found'; end if;
  -- Re-read under row locks before deriving the reversal amount or relationship.
  select * into v_source from public.payment_allocations where id=p_allocation_id and entry_type='allocation' for update;
  if not found then raise exception 'original allocation not found'; end if;
  if v_source.admission_id is distinct from v_admission then raise exception 'original allocation changed while acquiring locks'; end if;
  if v_source.admission_id is distinct from (select admission_id from public.fee_dues where id=v_source.fee_due_id)
     or v_source.admission_id is distinct from (select admission_id from public.payments where id=v_source.payment_id) then
    raise exception 'original allocation relationships changed while acquiring locks';
  end if;
  select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations where entry_type='reversal' and reverses_allocation_id=v_source.id;
  if p_amount>v_source.amount_allocated-v_reversed then raise exception 'reversal exceeds remaining original allocation'; end if;
  insert into public.payment_allocations(payment_id,fee_due_id,admission_id,entry_type,amount_allocated,reverses_allocation_id,reversal_reason,created_by)
    values(v_source.payment_id,v_source.fee_due_id,v_source.admission_id,'reversal',p_amount,v_source.id,pg_catalog.btrim(p_reason),auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- Correct an allocation atomically: reverse its remaining value, then add a replacement.
-- Pass NULL replacement due and NULL/0 amount to make a pure full reversal.
create or replace function public.admission_correct_allocation(
  p_allocation_id uuid,p_replacement_fee_due_id uuid,p_replacement_amount numeric,p_reason text
) returns table(reversal_id uuid,replacement_allocation_id uuid)
language plpgsql security definer set search_path=pg_catalog as $$
declare v_source public.payment_allocations%rowtype; v_status text; v_reversed numeric(14,2); v_remaining numeric(12,2); v_new uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if nullif(pg_catalog.btrim(p_reason),'') is null then raise exception 'correction reason required'; end if;
  if (p_replacement_fee_due_id is null and coalesce(p_replacement_amount,0)<>0)
     or (p_replacement_fee_due_id is not null and (p_replacement_amount is null or p_replacement_amount<=0)) then raise exception 'invalid replacement allocation'; end if;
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
  select coalesce(sum(amount_allocated),0) into v_reversed from public.payment_allocations where entry_type='reversal' and reverses_allocation_id=v_source.id;
  v_remaining:=v_source.amount_allocated-v_reversed;
  if v_remaining<=0 then raise exception 'allocation already fully reversed'; end if;
  insert into public.payment_allocations(payment_id,fee_due_id,admission_id,entry_type,amount_allocated,reverses_allocation_id,reversal_reason,created_by)
    values(v_source.payment_id,v_source.fee_due_id,v_source.admission_id,'reversal',v_remaining,v_source.id,pg_catalog.btrim(p_reason),auth.uid()) returning id into reversal_id;
  if p_replacement_fee_due_id is not null then
    v_new:=public.admission_allocate_payment(v_source.payment_id,p_replacement_fee_due_id,p_replacement_amount,'Correction replacement: '||pg_catalog.btrim(p_reason));
  end if;
  replacement_allocation_id:=v_new;
  return next;
end $$;

-- Audited correction events preserve the original receipt row. Events document correction metadata
-- and external void/refund evidence; they do not edit the receipt or create a cash movement.
create table public.payment_receipt_corrections (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id) on delete restrict,
  correction_type text not null check (correction_type in ('data_correction','void_evidence','refund_evidence')),
  reason text not null check (nullif(trim(reason),'') is not null),
  correction_details jsonb not null default '{}'::jsonb check (jsonb_typeof(correction_details)='object'),
  replacement_payment_id uuid references public.payments(id) on delete restrict,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  check (replacement_payment_id is null or replacement_payment_id<>payment_id)
);
create index payment_receipt_corrections_payment_idx on public.payment_receipt_corrections(payment_id,created_at desc);

create or replace function public.admission_reject_receipt_correction_mutation() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin raise exception 'receipt correction events are append-only'; return null; end $$;
create trigger payment_receipt_corrections_append_only before update or delete on public.payment_receipt_corrections
for each row execute function public.admission_reject_receipt_correction_mutation();

create or replace function public.admission_stamp_receipt_correction() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
  new.created_by:=auth.uid();
  return new;
end $$;
create trigger payment_receipt_corrections_stamp before insert on public.payment_receipt_corrections
for each row execute function public.admission_stamp_receipt_correction();

create or replace function public.admission_record_receipt_correction(
  p_payment_id uuid,p_correction_type text,p_reason text,p_correction_details jsonb default '{}'::jsonb,p_replacement_payment_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare v_admission uuid; v_student uuid; v_replacement_admission uuid; v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then raise exception 'admin authentication required'; end if;
  if nullif(pg_catalog.btrim(p_reason),'') is null or p_correction_type not in ('data_correction','void_evidence','refund_evidence')
     or p_correction_details is null or pg_catalog.jsonb_typeof(p_correction_details) is distinct from 'object' then
    raise exception 'valid correction type, reason, and JSON object required';
  end if;
  select admission_id,student_id into v_admission,v_student from public.payments where id=p_payment_id for update;
  if not found then raise exception 'original receipt not found'; end if;
  if p_replacement_payment_id is not null then
    select admission_id into v_replacement_admission from public.payments where id=p_replacement_payment_id;
    if not found or v_replacement_admission is distinct from v_admission then raise exception 'replacement receipt must belong to the same admission'; end if;
  end if;
  insert into public.payment_receipt_corrections(payment_id,correction_type,reason,correction_details,replacement_payment_id,created_by)
  values(p_payment_id,p_correction_type,pg_catalog.btrim(p_reason),p_correction_details,p_replacement_payment_id,auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- RLS and least-privilege grants. No application role can INSERT/UPDATE/DELETE ledger rows.
alter table public.students enable row level security;
alter table public.courses enable row level security;
alter table public.admissions enable row level security;
alter table public.fee_dues enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.payment_receipt_corrections enable row level security;
alter table public.student_attendance enable row level security;

revoke all on public.students,public.courses,public.admissions,public.fee_dues,public.payments,public.payment_allocations,public.student_attendance,public.payment_receipt_corrections from public,anon,authenticated;
revoke all on public.v_fee_due_balances,public.v_payment_unallocated from public,anon,authenticated;
grant select,insert on public.students,public.courses,public.student_attendance to authenticated;
grant update (student_code,full_name,email,phone,alternate_phone,date_of_birth,address,guardian_name,guardian_phone) on public.students to authenticated;
grant update (course_code,course_name,duration_days,list_fee,is_active,description) on public.courses to authenticated;
grant select on public.admissions,public.fee_dues to authenticated;
grant update (status,start_date,expected_end_date,actual_end_date,cancelled_at,cancellation_reason,cancellation_note,remarks) on public.admissions to authenticated;
grant update (installment_label,due_date) on public.fee_dues to authenticated;
grant update (attendance_date,check_in,check_out,attendance_status,remarks) on public.student_attendance to authenticated;
grant select,insert on public.payments to authenticated;
grant select on public.payment_allocations,public.payment_receipt_corrections,public.v_fee_due_balances,public.v_payment_unallocated to authenticated;

create policy admin_students_select on public.students for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_students_insert on public.students for insert to authenticated with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_students_update on public.students for update to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin') with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_self_read on public.students for select to authenticated using (auth_user_id=(select auth.uid()));

create policy admin_courses_select on public.courses for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_courses_insert on public.courses for insert to authenticated with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_courses_update on public.courses for update to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin') with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_courses_read on public.courses for select to authenticated using (exists(select 1 from public.admissions a join public.students s on s.id=a.student_id where a.course_id=courses.id and s.auth_user_id=(select auth.uid())));

create policy admin_admissions_select on public.admissions for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_admissions_update on public.admissions for update to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin') with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_admissions_read on public.admissions for select to authenticated using (exists(select 1 from public.students s where s.id=admissions.student_id and s.auth_user_id=(select auth.uid())));

create policy admin_dues_select on public.fee_dues for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_dues_update on public.fee_dues for update to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin') with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_dues_read on public.fee_dues for select to authenticated using (exists(select 1 from public.admissions a join public.students s on s.id=a.student_id where a.id=fee_dues.admission_id and s.auth_user_id=(select auth.uid())));

create policy admin_payments_select on public.payments for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_payments_insert on public.payments for insert to authenticated with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_payments_read on public.payments for select to authenticated using (exists(select 1 from public.students s where s.id=payments.student_id and s.auth_user_id=(select auth.uid())));

create policy admin_allocations_read on public.payment_allocations for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_allocations_read on public.payment_allocations for select to authenticated using (exists(select 1 from public.payments p join public.students s on s.id=p.student_id where p.id=payment_allocations.payment_id and s.auth_user_id=(select auth.uid())));
create policy admin_receipt_corrections_read on public.payment_receipt_corrections for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_receipt_corrections_read on public.payment_receipt_corrections for select to authenticated using (exists(select 1 from public.payments p join public.students s on s.id=p.student_id where p.id=payment_receipt_corrections.payment_id and s.auth_user_id=(select auth.uid())));

create policy admin_student_attendance_select on public.student_attendance for select to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_student_attendance_insert on public.student_attendance for insert to authenticated with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy admin_student_attendance_update on public.student_attendance for update to authenticated using ((select auth.jwt()->'app_metadata'->>'role')='admin') with check ((select auth.jwt()->'app_metadata'->>'role')='admin');
create policy student_attendance_read on public.student_attendance for select to authenticated using (exists(select 1 from public.students s where s.id=student_attendance.student_id and s.auth_user_id=(select auth.uid())));

-- Definer RPCs must be owned by postgres in the intended Supabase migration context.
-- Explicit ownership makes this assumption reviewable; installation requires a migration role allowed to SET ROLE postgres.
alter function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text) owner to postgres;
alter function public.admission_allocate_payment(uuid,uuid,numeric,text) owner to postgres;
alter function public.admission_reverse_allocation(uuid,numeric,text) owner to postgres;
alter function public.admission_correct_allocation(uuid,uuid,numeric,text) owner to postgres;
-- Trigger functions remain SECURITY INVOKER by design; when invoked inside a definer RPC,
-- PostgreSQL executes them with that caller's effective (trusted RPC-owner) privileges.
-- Every definer function uses pg_catalog-only search_path and fully qualified relations/auth helpers.
revoke all on function public.admission_touch_updated_at() from public,anon,authenticated;
revoke all on function public.admission_reject_receipt_correction_mutation() from public,anon,authenticated;
revoke all on function public.admission_stamp_receipt_correction() from public,anon,authenticated;
revoke all on function public.admission_freeze_contract_after_schedule() from public,anon,authenticated;
revoke all on function public.admission_freeze_cancellation_history() from public,anon,authenticated;
revoke all on function public.admission_freeze_paid_installment() from public,anon,authenticated;
revoke all on function public.admission_check_schedule_total() from public,anon,authenticated;
revoke all on function public.admission_waive_cancelled_due() from public,anon,authenticated;
revoke all on function public.admission_reject_payment_mutation() from public,anon,authenticated;
revoke all on function public.admission_stamp_payment_actor() from public,anon,authenticated;
revoke all on function public.admission_require_atomic_schedule_rpc() from public,anon,authenticated;
revoke all on function public.admission_validate_allocation_ledger() from public,anon,authenticated;
revoke all on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text) from public,anon,authenticated;
revoke all on function public.admission_allocate_payment(uuid,uuid,numeric,text) from public,anon,authenticated;
revoke all on function public.admission_reverse_allocation(uuid,numeric,text) from public,anon,authenticated;
revoke all on function public.admission_correct_allocation(uuid,uuid,numeric,text) from public,anon,authenticated;
revoke all on function public.admission_record_receipt_correction(uuid,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.admission_create_with_schedule(text,uuid,uuid,date,numeric,numeric,jsonb,date,date,text) to authenticated;
grant execute on function public.admission_allocate_payment(uuid,uuid,numeric,text) to authenticated;
grant execute on function public.admission_reverse_allocation(uuid,numeric,text) to authenticated;
grant execute on function public.admission_correct_allocation(uuid,uuid,numeric,text) to authenticated;
grant execute on function public.admission_record_receipt_correction(uuid,text,text,jsonb,uuid) to authenticated;
alter function public.admission_record_receipt_correction(uuid,text,text,jsonb,uuid) owner to postgres;


-- History semantics: student_attendance belongs to a student, not an admission. One student/date
-- remains one row across re-enrollment. No verified business requirement currently justifies a
-- course/admission FK; add it only if attendance must be attributed to concurrent enrollments.
-- app roles never update/delete receipts or ledger rows; corrections append reversal + replacement.

COMMIT;
