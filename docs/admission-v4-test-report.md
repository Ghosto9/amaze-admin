# Admission V4 schema minimization test report

Status: implementation is on `feature/admission-v4-schema-minimization`, based on `feature/v4-completion`. No database migration, production deploy, merge, or business-record write was performed.

| Check | Status | Evidence |
|---|---|---|
| Branch baseline | PASS | Inspected the complete Git tree at `feature/v4-completion` (commit `ec6b453ce430749dc3107fadd000cc1897d82b90`) and reviewed Admission UI, root app, SQL migration, schema/validation files, and related docs before editing. Feature branch created from that commit. |
| Live schema baseline | PASS (read-only) | Supabase project `yoqyqkdvufmymtohkrvt` has all five target legacy columns. Relevant Admission tables report RLS enabled. |
| Dependency review | PASS (read-only/source review) | Inspected live trigger/check definitions and relevant RPC definitions/ACLs. No public view definitions referenced the target legacy fields. RPCs currently run as `postgres`, SECURITY DEFINER, with `search_path=pg_catalog`; Admin checks use `app_metadata.role`. |
| Frontend field removal | PASS (source review) | Admission creation uses `course_fee`; discount form and discount/net-fee fields were removed; reversal history reads `entry_note`. Read-only validation SQL and data dictionary were updated. |
| Migration invariants | PASS (source review only) | One transaction; drops exactly five named columns with no CASCADE; copies historical reversal reasons to `entry_note`; replaces schedule/ledger/create/reversal/correction dependencies; keeps Admin checks and RPC owner/ACL controls; old/new fee_due admission ids are checked. |
| Production migration | NOT RUN | Explicitly reserved for separate approval. |
| PostgreSQL parse/install/runtime | BLOCKED | No isolated staging database was established. The production project was queried read-only only. |
| Vercel preview build | PASS | GitHub Vercel status is successful; branch preview deployment reports Ready: [Preview](https://amaze-admin-git-feature-admission-v4-schema-minimization-amzcs.vercel.app). |\n| Local lint/type checks | BLOCKED | No local checkout or configured lint/type command was available. |
| Role-based tests | BLOCKED | Admin, Staff, Student and anon Auth sessions against an isolated test database are unavailable. No business records were used for tests. |
| Admission/payment/cancellation browser workflows and exports | BLOCKED | No local build or signed-in staging browser session was available. |

Do not treat source review or the live schema inspection as proof that the migration parses or runs. Before production approval, run the migration and role-based negative tests in isolated staging, build the app, verify schema/ACL/RLS invariants, and exercise admission creation, payment reversal, cancellation, student visibility, and exports.
