-- Amaze Accounts: separate expense and bank-statement ledgers.
-- This migration deliberately does NOT grant the Accounts role access to existing
-- student/payment tables. That permission change remains a separate approval point.

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  expense_date date not null default current_date,
  party text not null check (nullif(btrim(party), '') is not null),
  purpose text not null check (nullif(btrim(purpose), '') is not null),
  category text not null check (nullif(btrim(category), '') is not null),
  amount numeric(14,2) not null check (amount > 0),
  mode text not null check (mode in ('cash','upi','bank_transfer','card','cheque','other')),
  invoice_ref text,
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected')),
  bank_upi_ref text,
  gst_applicable boolean not null default false,
  document_status text not null default 'pending' check (document_status in ('pending','received','verified','not_applicable')),
  status text not null default 'submitted' check (status in ('submitted','posted','void')),
  remarks text,
  created_by uuid not null references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_no_self_approval check (reviewed_by is null or reviewed_by <> created_by),
  constraint expenses_review_audit_consistency check (
    (approval_status = 'pending' and reviewed_by is null and reviewed_at is null and rejection_reason is null)
    or (approval_status = 'approved' and reviewed_by is not null and reviewed_at is not null and rejection_reason is null)
    or (approval_status = 'rejected' and reviewed_by is not null and reviewed_at is not null and nullif(btrim(rejection_reason), '') is not null)
  ),
  constraint expenses_post_only_after_approval check (status <> 'posted' or approval_status = 'approved')
);

create index if not exists expenses_date_status_idx
  on public.expenses (expense_date desc, status, approval_status);
create index if not exists expenses_category_date_idx
  on public.expenses (category, expense_date desc);

alter table public.expenses enable row level security;
grant select, insert, update on public.expenses to authenticated;

drop policy if exists admin_expenses_select on public.expenses;
drop policy if exists admin_expenses_insert on public.expenses;
drop policy if exists admin_expenses_update on public.expenses;
drop policy if exists accounts_expenses_select on public.expenses;
drop policy if exists accounts_expenses_insert on public.expenses;

create policy admin_expenses_select on public.expenses
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

create policy accounts_expenses_select on public.expenses
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts');

create policy admin_expenses_insert on public.expenses
  for insert to authenticated
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and created_by = (select auth.uid())
    and approval_status = 'pending'
    and status = 'submitted'
  );

create policy accounts_expenses_insert on public.expenses
  for insert to authenticated
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'accounts'
    and created_by = (select auth.uid())
    and approval_status = 'pending'
    and status = 'submitted'
  );

create policy admin_expenses_update on public.expenses
  for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and (reviewed_by is null or reviewed_by <> created_by)
  );

create table if not exists public.bank_statement_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_date date not null,
  description text not null check (nullif(btrim(description), '') is not null),
  amount numeric(14,2) not null check (amount > 0),
  direction text not null check (direction in ('debit','credit')),
  payment_mode text not null default 'bank_transfer'
    check (payment_mode in ('cash','upi','bank_transfer','card','cheque','other')),
  transaction_reference text,
  match_status text not null default 'unmatched'
    check (match_status in ('unmatched','matched','ignored')),
  matched_payment_id uuid references public.payments(id),
  matched_expense_id uuid references public.expenses(id),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint bank_entry_single_match check (
    (matched_payment_id is null or matched_expense_id is null)
    and (
      (match_status = 'matched' and num_nonnulls(matched_payment_id, matched_expense_id) = 1)
      or (match_status <> 'matched' and matched_payment_id is null and matched_expense_id is null)
    )
  )
);

create index if not exists bank_statement_date_idx
  on public.bank_statement_entries (transaction_date desc);
create index if not exists bank_statement_match_status_idx
  on public.bank_statement_entries (match_status, transaction_date desc);
create index if not exists bank_statement_reference_idx
  on public.bank_statement_entries (transaction_reference);

alter table public.bank_statement_entries enable row level security;
grant select, insert, update on public.bank_statement_entries to authenticated;

drop policy if exists admin_bank_statement_select on public.bank_statement_entries;
create policy admin_bank_statement_select on public.bank_statement_entries
  for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

drop policy if exists admin_bank_statement_insert on public.bank_statement_entries;
create policy admin_bank_statement_insert on public.bank_statement_entries
  for insert to authenticated
  with check (
    (select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    and created_by = (select auth.uid())
  );

drop policy if exists admin_bank_statement_update on public.bank_statement_entries;
create policy admin_bank_statement_update on public.bank_statement_entries
  for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
