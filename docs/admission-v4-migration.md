# Admission V4 migration and rollback

## Schema minimization migration
The branch adds `supabase/migrations/20261116090000_admission_v4_schema_minimization.sql`. It is a single transaction and removes exactly these five columns after replacing their dependencies:

- `admissions.discount_amount`
- `admissions.net_fee`
- `admissions.cancellation_note`
- `payment_allocations.reversal_reason`
- `courses.description`

The migration preserves the Admin-only admission RPC and atomic installment creation, enforces installment totals against `course_fee`, preserves empty schedules for zero-fee admissions, copies historical reversal explanations into `entry_note`, and keeps allocation rows append-only. It replaces the fee schedule trigger so an update that changes `fee_dues.admission_id` validates both the old and new admission. It does not use `CASCADE` and does not change RLS policies.

## Verification status
The live project was inspected read-only. The five legacy columns are present in its current schema, Admission tables have RLS enabled, and the source dependency review found no views referencing those legacy columns. The production migration has **not** been applied. No isolated staging project/database was available in this session, so migration parsing/runtime, role-based tests, and browser workflows remain unverified.

## Apply and rollback
Run this migration only on an isolated staging database first and verify the schema, RPC ACLs/owners, RLS, zero-fee and fee-schedule invariants, payment reversal history, and role-based negative tests. Do not replay the original Admission V4 migration.

If the transaction fails, PostgreSQL rolls back all of its DDL and data updates. After a successful staging run, any repair should be a reviewed forward migration; do not delete admissions, receipts, reversals, cancellation history, or other records. Production execution requires the separate explicit approval specified for this task.
