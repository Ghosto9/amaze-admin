# Admission V4 migration and rollback

## Preconditions
1. Obtain an isolated Supabase staging project or database branch and confirm the cost/approval.
2. Export a fresh read-only schema, grants, policies, triggers, constraints and migration ledger.
3. Confirm the live baseline matches the migration preflight. The current production read-only inspection found `attendance` and `leave_requests`, their expected columns and six expected RLS policies, with no Admission tables.
4. Ensure migration execution can assign the four SECURITY DEFINER RPCs to `postgres`.
5. Run the migration on staging and all role/workflow tests before production planning.

## Apply in staging
Apply `supabase/migrations/20261114150000_admission_v4.sql` with the Supabase migration workflow. The initial DO block checks existing tables, required columns, RLS, staff policy names, and object collisions before any Admission DDL. The migration is additive: it never drops/recreates existing staff tables or deletes history.

## Rollback
- If the migration transaction fails, PostgreSQL rolls back the whole migration; inspect the error and baseline before retrying.
- After commit, do not drop tables or delete Admission records as a rollback. Disable/hide the Admission UI or revoke RPC execute access in a reviewed forward migration, then restore the previous frontend deployment if needed.
- Preserve all admissions, receipts, correction events, allocations, reversals, cancellation and attendance history. Use a forward repair migration for schema defects.
- Production rollback requires a separate reviewed plan and explicit final approval.
