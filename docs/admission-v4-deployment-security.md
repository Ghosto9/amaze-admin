# Admission V4 deployment and security guide

## Status

The migration is a review candidate, not approved for production. It has not been parsed or executed by PostgreSQL, and no isolated staging database is available. Do not apply it to production. V3 and existing staff tables must remain intact.

## Access matrix

All Admission access below assumes authenticated application role claims are issued in trusted `app_metadata`. The SQL uses `authenticated` grants plus RLS; Staff users remain members of `authenticated` but have no Admission policy.

| Data | Admin | Student | Staff | Unauthenticated |
|---|---|---|---|---|
| Students | Read, insert, update granted contact columns; no browser write to `auth_user_id` | Read own linked student row | Denied | Denied |
| Courses | Read, insert, update granted catalogue columns | Read courses linked to own admissions | Denied | Denied |
| Admissions | Read, update granted status/date/note columns; create through RPC | Read own linked admissions | Denied | Denied |
| Fee dues | Read, update label/due date; creation through admission RPC; cancellation waiver by trigger | Read own linked dues | Denied | Denied |
| Payments/receipts | Read and insert; actor stamped by trigger; update/delete rejected | Read own linked receipts | Denied | Denied |
| Payment allocations | Read; create/reverse/correct through SECURITY DEFINER RPCs only | Read own linked ledger rows | Denied | Denied |
| Receipt correction events | Read and append through audited RPC only; update/delete rejected | Read own linked events | Denied | Denied |
| Student attendance | Read/insert/update | Read own linked rows | Denied | Denied |
| Existing staff `attendance` and `leave_requests` | Existing V3 app policies/workflows remain as deployed | Not used by Student Admission route | Existing staff workflows remain unchanged | Existing policy behavior remains unchanged |

Direct ledger DML denial is encoded by revoked table privileges, RLS, and append-only triggers; it has not been runtime-tested. Use `supabase/validation/admission_v4_readonly.sql` to inspect effective privileges and policy definitions after an isolated staging installation.

## SECURITY DEFINER assumptions

The five application RPCs are explicitly assigned to PostgreSQL role `postgres`, use a `pg_catalog` search path, qualify application relations and enforce an Admin role claim. The migration role must be authorized to transfer ownership to `postgres`; otherwise migration should fail and roll back. Confirm owner, `prosecdef`, function configuration, ACL and effective execute privileges from the read-only validation queries after installation. Trigger functions are SECURITY INVOKER and are called by the trusted RPC/trigger context.

Do not place Supabase service-role keys in the browser. Student identity linking is not implemented in the UI; provision `students.auth_user_id` only through a trusted, reviewed administrative process. Do not grant Staff Admission access without explicit authorization.

## Migration procedure

1. Create or select a genuinely isolated staging database with zero-cost approval.
2. Inspect its existing tables, columns, policies, functions, grants and migration history. This migration's preflight is intentionally strict: staff baseline columns/policy names must match, and no Admission object or RPC collision may exist.
3. Run the migration only against that isolated staging database using the repository's normal Supabase migration workflow and a migration role permitted to set function ownership to `postgres`.
4. Run `supabase/validation/admission_v4_readonly.sql`. Then execute the Admin, Student, Staff, unauthenticated, financial and attendance scenarios from the test report using isolated identities and data.
5. Keep all runtime and rollback checks isolated from production. No production backup or schema baseline has been verified for a write operation.

## Rollback and recovery

The migration is enclosed in a transaction. If any statement fails before `COMMIT`, PostgreSQL rolls back the migration transaction. After a successful commit, do not drop Admission tables or delete ledger history as a rollback. Stop writes, preserve evidence, and prepare a reviewed forward-fix migration that retains receipts, allocations, reversals, correction events and attendance. Production rollback requires an explicit approved recovery plan and verified backup; neither exists for this candidate.

## Financial correction policy

Receipts and allocation ledger rows are immutable. Receipt correction events append reasoned data-correction, void-evidence or refund-evidence metadata; they do not edit the receipt or claim money moved. Allocation corrections append reversals and optional replacements before cancellation. After cancellation, correction is reversal-only; no replacement allocation or recollection is allowed by the RPC. The accounting workflow for actual refunds and wrong receipt amounts remains unresolved and requires an approved policy before use.
