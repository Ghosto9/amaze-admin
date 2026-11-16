begin;

lock table public.payment_allocations in access exclusive mode;

do $preflight$
begin
  if exists (select 1 from public.payment_allocations where entry_type = 'reversal') then
    raise exception 'Cannot remove reversal metadata while reversal rows exist';
  end if;
end
$preflight$;

drop function if exists public.admission_correct_allocation(uuid, uuid, numeric, text);
drop function if exists public.admission_reverse_allocation(uuid, numeric, text);
drop function if exists public.admission_allocate_payment(uuid, uuid, numeric, text);

alter table public.payment_allocations
  drop constraint if exists payment_allocations_check,
  drop constraint if exists payment_allocations_entry_type_check,
  drop column if exists reverses_allocation_id,
  drop column if exists reversal_reason,
  drop column if exists entry_note,
  add constraint payment_allocations_entry_type_check check (entry_type = 'allocation');

create or replace function public.admission_validate_allocation_ledger()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
declare
  v_status text;
  v_admission uuid;
  v_received numeric(12,2);
  v_due numeric(12,2);
  v_receipt_allocated numeric(14,2);
  v_due_allocated numeric(14,2);
begin
  if tg_op <> 'INSERT' then raise exception 'allocation ledger is append-only'; end if;
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  if pg_catalog.current_setting('amaze.allocation_rpc',true) is distinct from 'on' then
    raise exception 'allocation ledger inserts are RPC-only';
  end if;
  if new.entry_type is distinct from 'allocation' then
    raise exception 'only allocation entries are supported';
  end if;
  new.created_by := auth.uid();

  select status into v_status from public.admissions where id = new.admission_id for update;
  if not found then raise exception 'admission not found'; end if;
  if v_status = 'cancelled' then raise exception 'cancelled admission is not collectible'; end if;

  select admission_id, amount_received into v_admission, v_received
    from public.payments where id = new.payment_id for update;
  if not found or v_admission is distinct from new.admission_id then
    raise exception 'payment/admission mismatch';
  end if;

  select amount_due into v_due from public.fee_dues
    where id = new.fee_due_id and admission_id = new.admission_id for update;
  if not found then raise exception 'installment/admission mismatch'; end if;

  select coalesce(sum(amount_allocated),0) into v_receipt_allocated
    from public.payment_allocations where payment_id = new.payment_id;
  select coalesce(sum(amount_allocated),0) into v_due_allocated
    from public.payment_allocations where fee_due_id = new.fee_due_id;

  if v_receipt_allocated + new.amount_allocated > v_received then
    raise exception 'allocation exceeds receipt amount';
  end if;
  if v_due_allocated + new.amount_allocated > v_due then
    raise exception 'allocation exceeds installment outstanding balance';
  end if;
  return new;
end
$function$;

create function public.admission_allocate_payment(
  p_payment_id uuid,
  p_fee_due_id uuid,
  p_amount numeric
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_admission uuid;
  v_status text;
  v_id uuid;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'role') is distinct from 'admin' then
    raise exception 'admin authentication required';
  end if;
  perform pg_catalog.set_config('amaze.allocation_rpc','on',true);
  if p_amount is null or p_amount <= 0 then raise exception 'allocation must be positive'; end if;

  select admission_id into v_admission from public.payments where id = p_payment_id;
  if not found then raise exception 'payment not found'; end if;
  select status into v_status from public.admissions where id = v_admission for update;
  if not found then raise exception 'admission is missing'; end if;
  if v_status = 'cancelled' then raise exception 'cancelled admission is not collectible'; end if;
  perform 1 from public.payments where id = p_payment_id for update;
  perform 1 from public.fee_dues where id = p_fee_due_id and admission_id = v_admission for update;
  if not found then raise exception 'installment not found for this admission'; end if;

  insert into public.payment_allocations(payment_id, fee_due_id, admission_id, entry_type, amount_allocated, created_by)
    values(p_payment_id, p_fee_due_id, v_admission, 'allocation', p_amount, auth.uid())
    returning id into v_id;
  return v_id;
end
$function$;

revoke all on function public.admission_allocate_payment(uuid, uuid, numeric) from public, anon;
grant execute on function public.admission_allocate_payment(uuid, uuid, numeric) to authenticated, service_role;

commit;