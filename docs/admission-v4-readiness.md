# Admission V4 deployment readiness

## Current status
Not ready for production. V4 migration and UI are branch drafts. The live production schema was inspected read-only; no production SQL or backup/write occurred.

## Confirmed production baseline
- Supabase project `yoqyqkdvufmymtohkrvt`, PostgreSQL 17.11.
- Public tables: `attendance`, `leave_requests`; no Admission tables.
- Both existing staff tables have RLS enabled and expected columns.
- Six current staff RLS policies were present.
- Effective privileges show anon/authenticated have table-level SELECT/INSERT/UPDATE/DELETE on both legacy tables; no anon RLS policy was present. The V4 migration leaves these tables/grants/policies untouched. Review legacy grant hardening separately.
- Migration ledger: create attendance, add leave requests, add lunch times.\n- Supabase branch API reports only `main` and status `MIGRATIONS_FAILED`; investigate this branch status before any future migration.
- Vercel project `attendance-amaze`, connected Git branch preview observed READY.

## Blockers
1. No free staging environment is available. A Supabase branch quote is $0.01344 per hour; creation is not authorized under the user's “if zero cost” approval.
2. Migration syntax/runtime, owner assignment and preflight must be tested in staging.
3. Role-based RLS and actual direct-DML negative tests remain unrun.
4. Receipt correction events are append-only evidence only; amount correction/refund accounting workflow needs a business-approved design.
5. Student attendance remains provisional.
6. No signed-in browser data-flow smoke test has been run; only preview HTTP and built asset checks passed.
7. The production database needs a fresh backup and a final schema comparison immediately before any production write.

## Shortest safe path
Obtain a free isolated staging project, or explicitly approve the quoted branch cost. Run migration, parser and complete role/concurrency/regression tests; fix all failures; verify the newest preview URL and database behavior; then prepare a reviewed production backup and migration plan for explicit final approval. Do not merge or apply production SQL without that approval.
