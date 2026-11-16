-- Give the Accounts application role read-only access to the financial ledgers.
-- Authorization is based only on trusted app_metadata, never user_metadata.
-- Expense submission remains governed by the existing Accounts INSERT policy;
-- Admin-only expense review/posting and bank statement writes are unchanged.

grant select on table
  public.admissions,
  public.payments,
  public.fee_dues,
  public.payment_allocations,
  public.payment_receipt_corrections,
  public.courses,
  public.bank_statement_entries
to authenticated;

alter table public.admissions enable row level security;
alter table public.payments enable row level security;
alter table public.fee_dues enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.payment_receipt_corrections enable row level security;
alter table public.courses enable row level security;
alter table public.bank_statement_entries enable row level security;

revoke select on table
  public.admissions,
  public.payments,
  public.fee_dues,
  public.payment_allocations,
  public.payment_receipt_corrections,
  public.courses,
  public.bank_statement_entries,
  public.v_fee_due_balances
from anon, public;

-- The previous register migration left broad anon privileges on both ledgers.
-- RLS alone does not protect TRUNCATE, so remove anon access and revoke bypass
-- privileges from authenticated while preserving Admin's policy-checked writes.
revoke all privileges on table public.expenses, public.bank_statement_entries from anon, public;
revoke delete, truncate, references, trigger on table
  public.expenses, public.bank_statement_entries
from authenticated;
grant select, insert, update on table public.expenses to authenticated;
grant select, insert, update on table public.bank_statement_entries to authenticated;

grant select on table public.v_fee_due_balances to authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.v_fee_due_balances from anon, authenticated, public;

drop policy if exists accounts_admissions_select on public.admissions;
create policy accounts_admissions_select on public.admissions
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_payments_select on public.payments;
create policy accounts_payments_select on public.payments
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_fee_dues_select on public.fee_dues;
create policy accounts_fee_dues_select on public.fee_dues
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_payment_allocations_select on public.payment_allocations;
create policy accounts_payment_allocations_select on public.payment_allocations
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_receipt_corrections_select on public.payment_receipt_corrections;
create policy accounts_receipt_corrections_select on public.payment_receipt_corrections
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_courses_select on public.courses;
create policy accounts_courses_select on public.courses
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

drop policy if exists accounts_bank_statement_select on public.bank_statement_entries;
create policy accounts_bank_statement_select on public.bank_statement_entries
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

-- Keep the fee-balance view under caller RLS. Accounts can see rows only because
-- the underlying fee_dues and payment_allocations policies above allow them.
alter view public.v_fee_due_balances set (security_invoker = true);

-- The base students table intentionally remains unavailable to Accounts. This
-- narrow, read-only reference exposes only the identifiers and display fields
-- needed by financial reports. Its explicit role predicate protects its
-- security-definer view semantics; the view is unavailable to anon/PUBLIC.
create or replace view public.v_accounts_student_reference
with (security_barrier = true, security_invoker = false)
as
select s.id, s.student_code, s.full_name
from public.students as s
where (select auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'accounts')
  and exists (
    select 1
    from public.admissions as a
    where a.student_id = s.id
  );

revoke all privileges on table public.v_accounts_student_reference from anon, public;
grant select on table public.v_accounts_student_reference to authenticated;
