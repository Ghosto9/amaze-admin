# Stage 3 Release Candidate Integration Baseline

**Branch:** `integration/stage3-release-candidate`  
**Baseline:** `main` at `3bcb8c5d8659ac9226877ef3b33847c85ba19722`  
**Status:** Clean baseline only; no feature branches merged.

## Verified baseline
The integration branch was created from `main` and compared back to `main`: identical, 0 ahead / 0 behind.

## Integration risk
Existing branches are not safe to merge wholesale:
- `integration/amaze-admin-release`: 119 ahead / 4 behind
- `integration/accounts-release-reconciled`: 124 ahead / 4 behind
- `integration/notification-centre-on-accounts`: 151 ahead / 4 behind
- These branches share older merge base `36f5de7d373d15df62430f07887a6c208d47b795`.

PR bases are nested and inconsistent:
- #12 targets `integration/amaze-admin-release`
- #15 targets `integration/accounts-release-reconciled`
- #17 targets `integration/notification-centre-on-accounts`
- #21 and #22 target `integration/notification-centre-on-accounts`
- #24 targets `ui/student-attendance-layout-2026-11-18`
- #18 targets `test/notification-route-coverage`
- #27 targets `security/update-vite-6.4.6`

## Proposed safe integration sequence (dependency-aware; provisional)
1. PR #25 (attendance update grant) is directly based on main and can be reviewed independently first; do not merge until migration/live application status is reconciled to avoid replaying it.
2. Establish the Accounts chain: PR #12, then PR #15. Their target branches are layered, so review exact diffs and retarget only after conflicts/dependencies are understood.
3. Notification route coverage PR #17 depends on the notification-centre/accounts baseline; its test branch is a prerequisite for PR #18's current base.
4. PR #18 dependency patch and validation, then PR #27 lockfile/reproducibility follow-up. Do not merge PR #18 as a standalone diff against main without reconstructing/isolating its intended base.
5. Attendance UI PR #22 and staff-role separation PR #21, with migration checks and role tests. Their shared base is the notification-centre integration branch.
6. PR #24 mobile/theme fixes must be validated against #22's integrated UI before inclusion.
7. Re-run full CI, database migration review, Admin/Accounts/Staff role matrix, responsive/theme QA, and authenticated browser tests.

## Guardrails
- No PR has been retargeted or merged by this baseline setup.
- No migration has been applied from integration branches.
- No production deploy.
- Do not merge an old integration branch as a single large change; use PR-level review and preserve required dependencies.
- This document is a proposed sequence, not an approval of the listed feature PRs.


## Branch ancestry clarification
PR #18 currently targets `test/notification-route-coverage`, and `security/update-vite-6.4.6` is 12 commits ahead of that base (diff currently 4 files: dependency workflow, export workflow, package.json, SheetJS export tests). Therefore PR #18 has an upstream dependency on the notification-test branch. The safe sequence is not simply #18 → #27 on a clean main branch; the prerequisite notification/Accounts chain must be reconstructed or the PR changes isolated into a new clean patch branch after review.


## Review finding — PR #24 attendance regression (2026-11-19)
PR #24's `src/main.jsx` patch removes the daily attendance marking workflow from PR #22: roster state, load-by-date, bulk upsert save, status/remarks inputs, and the save action. It replaces the student attendance page with history-only viewing. This conflicts with the approved requirement that the student attendance workspace retain marking and saving. PR #24 is **blocked for integration as-is**; a review comment was posted requesting that the roster/save workflow be preserved while responsive/theme fixes are applied.


## Selective candidate opened — PR #28
- Draft PR #28: `fix/student-attendance-update-permission` → `integration/stage3-release-candidate`.
- Exact patch: one SQL migration with 3 lines granting UPDATE on `public.student_attendance` to authenticated; RLS remains the authorization boundary.
- This migration is already applied live from stabilization, so production migration replay is explicitly prohibited.
- Vercel status for the head is SUCCESS; no GitHub Actions run.
- PR remains draft and unmerged. Candidate integration is not yet accepted.


## Stage 3.4 — dependency reconstruction review (2026-11-19)

### Work branch
- Created `integration/stage3.4-dependency-reconstruction` from the clean `integration/stage3-release-candidate` baseline. This is an audit/reconstruction branch; no feature code or migrations have been integrated yet.

### Verified PR ancestry and diff scopes
- PR #12: `integration/accounts-release-reconciled` → `integration/amaze-admin-release`; 5 files, +306/-95. Accounts module, main/admission adjustments, expense/bank-register migration, Accounts financial read-access migration. Requires extraction and review, not wholesale branch merge.
- PR #15: `integration/notification-centre-on-accounts` → `integration/accounts-release-reconciled`; 7 files, +553/-14. Adds Notification Centre integration/navigation and verified expense submission behavior while carrying the reconciled Accounts foundation. Depends on #12.
- PR #17: `test/notification-route-coverage` → `integration/notification-centre-on-accounts`; 6 files, +187/-16. Extracts route resolver, adds route tests and workflows. Depends on notification-centre baseline from #15.
- PR #18: `security/update-vite-6.4.6` → `test/notification-route-coverage`; 4 files, +168/-3. Vite/SheetJS updates and export tests/workflows. Depends on #17's test branch in current ancestry.
- PR #21: `fix/student-staff-attendance-separation-2026-11-18` → `integration/notification-centre-on-accounts`; 2 files, +92/-23. Staff-attendance UI role restrictions and RLS migration. Depends on the #15 app baseline; migration requires independent policy review.
- PR #22: `ui/student-attendance-layout-2026-11-18` → `integration/notification-centre-on-accounts`; 3 files, +189/-21. Student attendance roster marking/save and date-filtered history UI, plus dark-theme CSS. Depends on #15 app baseline.
- PR #24: `fix/mobile-interface-audit-2026-11-18` → #22 head; it is a downstream UI branch and is blocked because its current patch removes #22's roster state, load, status/remarks editing and bulk-save workflow.

### Divergence check against the clean candidate
All six source branches compare as diverged from the clean candidate and share the old merge base `36f5de7d373d15df62430f07887a6c208d47b795`; each is behind the candidate by 8 commits. The branch comparisons show large cumulative changes, including Accounts/Admission modules, migrations, Edge Functions and application shell changes. Therefore, PR-level extraction must be based on exact file/patch review and functional dependency checks; neither a merge nor a cherry-pick of whole PR branches is safe without reconciling the shared ancestor.

### Recommended reconstruction order
1. **Accounts foundation (#12):** identify and isolate only required Accounts code, schema migrations and security policies. Check against current main's Admission and main application files; verify RLS and role boundaries.
2. **Notification Centre (#15):** selectively integrate the notification components, styles and routing into the accepted Accounts baseline; verify roles and notification actions.
3. **Notification route tests (#17):** extract pure resolver/tests/workflow after route behavior is present. Keep CI permissions read-only.
4. **Dependency/SheetJS (#18):** apply the package and export changes to the reconstructed tree; preserve the reviewed lockfile/CI work from #27 and run full clean install/build/test/audits/export tests.
5. **Staff attendance (#21):** review the migration against the live policy inventory and test role matrix in isolated staging before any production migration.
6. **Student attendance (#22):** integrate roster/save/history as one functional unit and verify persistence, date filtering, reload and role access.
7. **Mobile/theme (#24):** extract CSS and shell/layout improvements only; reject any patch that removes attendance entry/save functionality. Re-test dark theme and narrow viewports.

### Stage 3.4 decision
- Dependency graph and source scopes: **mapped**.
- Safe wholesale merge/cherry-pick path: **not established**.
- Feature integration: **not yet started**; this stage remains an audit/reconstruction preparation checkpoint until code-level selective patches can be validated.
- No merges to main, no deployment, no Supabase changes, and no production migration replay.


## Stage 3.5 — PR #12 Accounts security/migration reconciliation (2026-11-19)

### Live database inspection (read-only)
Supabase project `yoqyqkdvufmymtohkrvt` was inspected using read-only catalog queries. The Accounts ledger and financial read-access migrations are already present in migration history under live version timestamps:
- `20261116184307_add_accounts_expense_and_bank_registers`
- `20261117112125_accounts_role_financial_read_access`
- `20261117112152_restrict_accounts_student_reference_view_to_select`
- `20261118184119_accounts_student_reference_security_invoker`
- `20261118184138_accounts_student_reference_rls_no_recursion`

The PR #12 migration filenames/versions are not the live migration history identifiers, and PR #12's student-reference view definition is an older implementation. **Do not replay PR #12's migrations on production.** Integrate only schema/migration source reconciliation after confirming migration content against the actual live history and current schema.

### Live view hardening confirmed
- `public.v_accounts_student_reference` options: `security_barrier=true`, `security_invoker=true`.
- `public.v_fee_due_balances` option: `security_invoker=true`.
- The student table's Accounts select policy uses `private.accounts_can_view_student(id)`, rather than the older direct view-only role policy.
- The hardened student-reference view currently returns only `id`, `student_code`, `full_name`, and includes trusted `app_metadata.role` allowlisting plus an admitted-student existence check.

### Current policy inventory confirmed
- Expenses: Admin and Accounts SELECT; both roles INSERT only own pending/submitted expenses; Admin UPDATE policy; constraint/policy prevents self-approval.
- Bank statement entries: Admin SELECT/INSERT/UPDATE; Accounts SELECT only.
- Admissions/payments/fee dues/payment allocations/receipt corrections/courses: Accounts SELECT policies are present; Admin policies remain present; student-specific read policies also remain.
- Students: Admin SELECT/INSERT/UPDATE, student-self SELECT, and Accounts restricted helper-based SELECT policy.

### PR #12 source review disposition
- Expense/bank ledger migration: **already represented in live migration history**; do not replay.
- Financial read-access migration: **already represented in live migration history**; do not replay.
- PR #12's older student-reference view creation is **superseded by subsequent live hardening migrations**; preserve the current security-invoker/barrier/helper implementation.
- Accounts frontend code remains a selective integration candidate, but must be aligned with the live schema and current main before patching.
- No database writes were performed during this review.

### Stage 3.5 decision
- Live Accounts migration reconciliation: **PASS — history and policy/view state verified**.
- Migration replay safety: **BLOCKED — PR #12 migrations are historical source only and must not be replayed against live production**.
- PR #12 frontend selective extraction: **next task**, with the live security boundary preserved.


### Selective frontend extraction tooling note
- PR #12 changed-file list and unified diff were retrievable, but GitHub Contents fetch returned 404 when attempting to fetch the source files at the main/candidate refs during this session. This is a connector-access limitation observed on exact paths/refs, not proof that the files are absent from the repository.
- Do not create an integration patch from partial excerpts. Resume source extraction once complete source content is available through GitHub fetch/raw access or a local repository checkout. Keep this as a tooling blocker only; the PR diff review remains available.


## Stage 3.6 — Accounts frontend selective reconstruction review (2026-11-19)

### Source patch evidence reviewed
PR #12 file patches were retrieved for `src/AccountsModule.jsx`, `src/AdmissionModule.jsx`, and `src/main.jsx`. Complete base/head file contents could not be retrieved via the connected GitHub contents/raw fetch actions (404), so no code patch was written. This is an access limitation, not a code-level validation.

### Selective frontend changes identified from the patch
- Accounts role tab default: `collections`; Admin default: `overview`.
- Role-aware read loading; Accounts uses a narrow `v_accounts_student_reference` query for student id/code/name and does not select sensitive student fields.
- Paginated query helper to fetch ledger rows in 1000-row ranges, with stable ordering.
- Collections/outstanding reports map student details through the restricted student-reference dataset.
- Accounts UI tabs: collections, outstanding, expenses, profit/loss, bank reconciliation, reports.
- Accounts can submit expenses; Admin approves/posts and writes bank statement entries. Database RLS remains the actual control.
- Export includes collections, outstanding, allocations, receipt corrections, P&L and bank reconciliation.
- Admission/main patches only normalize blank phone to NULL and adjust attendance active-row boolean handling; these are unrelated to Accounts UI and should be separated from the reconstruction unless independently justified.

### Patch-level risk found
PR #12 removes expense insert readback verification. The earlier code checked that the server returned a persisted pending/submitted expense created by the current user and then re-read it through the same authenticated client before displaying success. The patch replaces this with a plain insert and immediate success notice on no insert error. **Do not accept this regression.** Reconstruct the insert with persisted-row verification, and if verification fails after insert, clearly state the row may have been created and advise refresh rather than retry.

### Security and functional acceptance criteria for the reconstructed Accounts module
1. Queries use existing live policies and the hardened `v_accounts_student_reference` only for student code/name. Never query `students` directly as Accounts.
2. Do not change/recreate any live RLS policy, helper function, view, or migration in frontend reconstruction.
3. Accounts read-only on payments, fee dues, allocations, corrections, bank statement; no privileged RPCs for write access.
4. Accounts expense submit: only own pending/submitted row; returned row must be verified before success; no approval/posting controls.
5. Admin maker-checker: cannot approve own expense; only eligible submitted/pending items can be reviewed; posting remains Admin-only.
6. Bank statement entry writes only Admin; Accounts sees read-only rows.
7. Paginated fetch has deterministic ordering and handles errors without silently presenting partial datasets as complete.
8. Export labels/data match live fields; no sensitive student columns included.
9. Preserve current Admin/Admission/Attendance UI and do not include unrelated phone/attendance changes in this selective Accounts patch.
10. Verify dark theme/mobile layout and role matrix after source access is restored.

### Stage 3.6 disposition
- PR #12 frontend diff review: **PASS — scope identified**.
- Full-source reconstruction: **BLOCKED by GitHub contents/raw fetch 404 in current connector session**.
- Expense insert verification regression: **REJECTED for reconstruction**.
- Code changes: **none**; no partial patch authored, no merge, no deployment, no Supabase write.
- Next required input: complete current source files accessible through a local clone/zip or restored GitHub file fetch. Then patch AccountsModule selectively on `integration/stage3.4-dependency-reconstruction` and validate.
