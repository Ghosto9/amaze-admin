# Admission V4 schema minimization readiness

## Current status
The implementation and one transactional migration are on `feature/admission-v4-schema-minimization`, branched from `feature/v4-completion`. This is not ready for production. No production SQL, merge, deployment, or data write was performed.

## Read-only baseline
- Supabase project `yoqyqkdvufmymtohkrvt` currently contains the Admission V4 tables and all five columns targeted for removal.
- RLS is enabled on the relevant Admission tables.
- Current create/reverse/correct RPCs are owned by `postgres`, SECURITY DEFINER, fixed to `search_path=pg_catalog`, and have no anon execution access. Their role checks rely on trusted `app_metadata.role`.
- No public views were found that reference the five legacy columns.

## Remaining blockers
1. The migration has not been parsed or run by PostgreSQL.
2. No isolated staging database and test identities were established for Admin, Staff, Student and anon tests.
3. The production build and lint/type checks have not run because this workspace has no repository checkout; shell cloning was blocked by unavailable GitHub DNS.
4. Admission creation, zero-fee schedules, allocation/reversal/correction, cancellation, student isolation, and CSV/XLSX flows need runtime verification.

## Release boundary
First run the migration and workflow/security tests on isolated staging. Do not run the migration on the production project, merge the branch, or promote a deployment without separate explicit approval.
