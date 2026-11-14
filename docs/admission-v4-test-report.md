# Admission V4 test report

Status snapshot: migration and application are still **not production-ready**. No SQL has been applied to Supabase, no paid staging resource was created, and the production alias was not changed.

| Check | Status | Evidence |
|---|---|---|
| Protected branch and source preservation | PASS | Fixes are on `fix/admission-v4-sql-validation`, based on `feature/admission-v4`. `main` and V3 were not changed. Latest fix commit: `a03f6e093da293bd7443d2f3cea3d1d341d43a1a`. |
| SQL delimiter and termination structure | PASS (offline structural check only) | 17 function definitions found; dollar-quote tokens are paired; every function body reviewed for termination. This is not a PostgreSQL syntax parser. |
| Confirmed SQL defects | PASS (source review) | Fixed malformed receipt-correction function dollar quotes, missing quote in correction-type validation, and undeclared `p_replacement_fee_due_id` reference in `admission_reverse_allocation`. |
| Zero-fee and exact schedule validation | PASS (source review) | Creator RPC accepts an empty installment array only at net fee zero, requires an installment for positive net fee, and checks the exact sum. Deferred constraint also checks schedule total. |
| RPC/UI mapping and object references | PASS (offline source cross-check) | Frontend RPC names and named parameters match the migration; referenced Admission tables/views exist in the migration. |
| Read-only validation query coverage | PASS (offline source check) | Validation SQL includes effective table privileges, RPC owner/SECURITY DEFINER/ACL metadata, zero-fee/schedule checks, over-allocation checks, reversal linkage/caps, cancellation checks, RLS policies and trigger metadata. |
| PostgreSQL parser | BLOCKED | `psql`, `pg_ctl`, `postgres`, Docker daemon, Python runtime and installed PostgreSQL parser are unavailable in this workspace. |
| Disposable migration/function/trigger/view/rollback execution | BLOCKED | No local PostgreSQL server and no isolated staging database are available. |
| Supabase staging | BLOCKED | Production project's only branch is `main` (status `MIGRATIONS_FAILED`). The other available project is `INACTIVE`. A production-project database branch was quoted at **$0.01344/hour**, so none was created under the zero-cost limit. |
| Admin/Staff/Student/unauthenticated RLS matrix | BLOCKED | Requires isolated database plus Auth identities/sessions. The migration is not installed. |
| Direct ledger DML denial runtime test | BLOCKED | Effective privilege checks are present in validation SQL; denial was not tested with authenticated/anon database sessions. |
| Admission creation, installments and zero-fee runtime tests | BLOCKED | Requires migration and authenticated RPC execution. |
| Partial/out-of-order/multi-installment, overpayment and concurrency tests | BLOCKED | Requires isolated PostgreSQL and concurrent test sessions. |
| Reversal/correction/cancellation/waiver/receipt-history runtime tests | BLOCKED | Requires migration and authenticated RPC execution. |
| Student record isolation and identity-link flow | BLOCKED | Requires two Student Auth identities and a verified provisioning path for `students.auth_user_id`. Browser-side identity linking is not implemented. |
| Existing staff clock/lunch/leave regression tests | BLOCKED | Staff UI source remains present, but no test suite or authenticated staging workflow ran. |
| Local build/lint/type/application tests | BLOCKED | Workspace is not a Git checkout, has no `node_modules`, and `package.json` exposes only `dev`, `build`, and `preview`; no local lint/test scripts are defined. |
| Vercel preview build | PASS | Vercel reports READY for the latest fix commit `a03f6e093da293bd7443d2f3cea3d1d341d43a1a`. |
| Latest preview HTTP/assets | PASS | [Preview](https://attendance-amaze-b0cbxkx4i-amzcs.vercel.app) returned HTTP 200. The deployed HTML, JavaScript, and CSS assets loaded; the JavaScript bundle contains Admission, Student, and receipt-correction code. No signed-in workflow or browser-console test ran. |

Do not treat source review or the Vercel preview as proof that PostgreSQL can parse, install, or execute this migration. Update this report only with tests that actually ran.
