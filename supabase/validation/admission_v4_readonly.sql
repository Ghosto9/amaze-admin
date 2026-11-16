-- AMAZE Admission V4 post-migration validation queries.
-- READ ONLY. Do not use this file to apply a migration or perform negative DML probes.
select c.relname,c.relrowsecurity,c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('students','courses','admissions','fee_dues','payments','payment_allocations','payment_receipt_corrections','student_attendance')
order by c.relname;

-- Effective application privileges. Every direct ledger DML privilege for anon and authenticated must be false.
select r.role_name,t.table_name,
 has_table_privilege(r.role_name,format('public.%I',t.table_name),'SELECT') can_select,
 has_table_privilege(r.role_name,format('public.%I',t.table_name),'INSERT') can_insert,
 has_table_privilege(r.role_name,format('public.%I',t.table_name),'UPDATE') can_update,
 has_table_privilege(r.role_name,format('public.%I',t.table_name),'DELETE') can_delete
from (values ('anon'),('authenticated')) r(role_name)
cross join (values ('students'),('courses'),('admissions'),('fee_dues'),('payments'),('payment_allocations'),('payment_receipt_corrections'),('student_attendance')) t(table_name)
order by t.table_name,r.role_name;

-- RPC owner, definer flag, fixed search path, ACL and effective execution.
select p.proname,pg_get_userbyid(p.proowner) owner,p.prosecdef security_definer,p.proconfig,p.proacl,
 has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('admission_create_with_schedule','admission_allocate_payment','admission_reverse_allocation','admission_correct_allocation','admission_record_receipt_correction')
order by p.proname;

-- Zero-fee admissions must have zero dues; positive fees need dues and exact totals.
select a.id,a.admission_number,a.course_fee,count(d.id) due_count,coalesce(sum(d.amount_due),0) schedule_total
from public.admissions a left join public.fee_dues d on d.admission_id=a.id
group by a.id having (a.course_fee=0 and count(d.id)<>0) or (a.course_fee>0 and count(d.id)=0) or coalesce(sum(d.amount_due),0)<>a.course_fee;

-- Receipt and installment over-allocation must return no rows.
select p.id,p.receipt_number,p.amount_received,
 coalesce(sum(case when l.entry_type='allocation' then l.amount_allocated else -l.amount_allocated end),0) net_allocated
from public.payments p left join public.payment_allocations l on l.payment_id=p.id
group by p.id having coalesce(sum(case when l.entry_type='allocation' then l.amount_allocated else -l.amount_allocated end),0)>p.amount_received;
select d.id,d.amount_due,
 coalesce(sum(case when l.entry_type='allocation' then l.amount_allocated else -l.amount_allocated end),0) net_allocated
from public.fee_dues d left join public.payment_allocations l on l.fee_due_id=d.id
group by d.id having coalesce(sum(case when l.entry_type='allocation' then l.amount_allocated else -l.amount_allocated end),0)>d.amount_due;

-- Reversal keys and cumulative caps must match the immutable original allocation.
select r.id from public.payment_allocations r left join public.payment_allocations o on o.id=r.reverses_allocation_id
where r.entry_type='reversal' and (o.id is null or o.entry_type<>'allocation' or r.payment_id<>o.payment_id
 or r.fee_due_id<>o.fee_due_id or r.admission_id<>o.admission_id or nullif(trim(r.entry_note),'') is null);
select o.id,o.amount_allocated,coalesce(sum(r.amount_allocated),0) total_reversed
from public.payment_allocations o left join public.payment_allocations r on r.entry_type='reversal' and r.reverses_allocation_id=o.id
where o.entry_type='allocation' group by o.id having coalesce(sum(r.amount_allocated),0)>o.amount_allocated;

-- A canceled admission may retain history, but must not receive new allocation entries.
select l.id,l.admission_id,l.created_at,a.cancelled_at
from public.payment_allocations l join public.admissions a on a.id=l.admission_id
where a.status='cancelled' and l.entry_type='allocation' and l.created_at>=a.cancelled_at;
select d.id from public.v_fee_due_balances d join public.admissions a on a.id=d.admission_id
where a.status='cancelled' and d.balance_amount>0;

-- Receipt correction events are append-only audit records linked to retained receipts.
select c.id,c.payment_id,c.correction_type,c.reason,c.correction_details,c.replacement_payment_id,c.created_by,c.created_at
from public.payment_receipt_corrections c order by c.created_at desc;

-- RLS policies and trigger function execution metadata for Admission-owned tables.
select tablename,policyname,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in ('students','courses','admissions','fee_dues','payments','payment_allocations','payment_receipt_corrections','student_attendance')
order by tablename,policyname;
select t.tgname,c.relname table_name,p.proname function_name,pg_get_userbyid(p.proowner) owner,p.prosecdef security_definer,p.proconfig,p.proacl
from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
join pg_proc p on p.oid=t.tgfoid
where n.nspname='public' and not t.tgisinternal and c.relname in
 ('students','courses','admissions','fee_dues','payments','payment_allocations','payment_receipt_corrections','student_attendance')
order by c.relname,t.tgname;
