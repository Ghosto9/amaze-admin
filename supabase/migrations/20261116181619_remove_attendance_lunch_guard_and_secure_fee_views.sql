begin;

create or replace function public.attendance_guard()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  -- Trusted backend/SQL sessions remain governed by database privileges.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.clock_in := now();
    new.created_at := now();
    new.clock_out := null;
    return new;
  end if;

  if (auth.jwt()->'app_metadata'->>'role') = 'admin' then
    if new.clock_out is distinct from old.clock_out then
      -- An Admin clocking out of their own active shift uses the server timestamp.
      if auth.uid() = old.user_id
         and old.clock_out is null
         and new.clock_out is not null
         and current_setting('amaze.attendance_correction_id', true) is null
      then
        new.clock_out := now();
        return new;
      end if;

      -- Other clock-out corrections must use the audited correction RPC.
      if current_setting('amaze.attendance_correction_id', true) is distinct from old.id::text
         or nullif(btrim(current_setting('amaze.attendance_correction_reason', true)), '') is null
      then
        raise exception 'Clock-out corrections must use admin_correct_attendance_clock_out';
      end if;
    end if;
    return new;
  end if;

  new.id := old.id;
  new.user_id := old.user_id;
  new.staff_name := old.staff_name;
  new.clock_in := old.clock_in;
  new.created_at := old.created_at;

  if old.clock_out is not null then
    new.clock_out := old.clock_out;
  elsif new.clock_out is not null then
    new.clock_out := now();
  end if;

  return new;
end
$function$;

alter view public.v_fee_due_balances set (security_invoker = true);
revoke all on public.v_fee_due_balances from anon, public;
grant select on public.v_fee_due_balances to authenticated, service_role;

create or replace view public.v_payment_unallocated as
select
  p.id as payment_id,
  p.receipt_number,
  p.admission_id,
  p.student_id,
  p.amount_received,
  coalesce(sum(a.amount_allocated), 0)::numeric(12, 2) as allocated_amount,
  (p.amount_received - coalesce(sum(a.amount_allocated), 0))::numeric(12, 2) as unallocated_amount
from public.payments p
left join public.payment_allocations a on a.payment_id = p.id
group by p.id;

alter view public.v_payment_unallocated set (security_invoker = true);

create or replace function public.admission_freeze_contract_after_schedule()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  if new.course_fee is distinct from old.course_fee
     and exists (
       select 1 from public.fee_dues where admission_id = old.id
     ) then
    raise exception 'contract amount is frozen after schedule creation';
  end if;
  return new;
end
$function$;

commit;