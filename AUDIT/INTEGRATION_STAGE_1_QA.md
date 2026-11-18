# Amaze Admin — Integration Stage 1 QA Record

Date: 2026-11-19
Repository: Ghosto9/amaze-admin
Tracking branch: audit/stabilization-release-readiness
Status: IN PROGRESS — no release promotion.

## Current integration graph (verified from open PR metadata)
- #12 Accounts reconciliation: integration/accounts-release-reconciled -> integration/amaze-admin-release
- #15 Notification Centre: integration/notification-centre-on-accounts -> integration/accounts-release-reconciled
- #17 Notification tests: test/notification-route-coverage -> integration/notification-centre-on-accounts
- #18 dependency/SheetJS validation: security/update-vite-6.4.6 -> test/notification-route-coverage
- #21 staff attendance role separation: fix/student-staff-attendance-separation-2026-11-18 -> integration/notification-centre-on-accounts
- #22 student attendance workspace: ui/student-attendance-layout-2026-11-18 -> integration/notification-centre-on-accounts
- #24 mobile/theme fixes: fix/mobile-interface-audit-2026-11-18 -> ui/student-attendance-layout-2026-11-18
- #25 attendance UPDATE grant: fix/student-attendance-update-permission -> main

## Stage 1 findings
1. The PR chain is not a single linear sequence: PRs #21 and #22 both branch from the notification-centre integration commit, while #24 builds on #22. Do not merge #21 and #22 by changing target branches blindly; resolve on a dedicated integration branch and verify the resulting combined tree.
2. #22 retains the approved unified student-attendance workflow: roster status editing, bulk save/upsert, plus collapsible date-filtered history. Its PR description says layout-only and preserves the existing data model.
3. #21 adds client-side Admin/Staff eligibility checks and a proposed RLS migration for staff attendance. The PR says no migration has been applied to live Supabase. Before adopting the migration, inspect every existing policy, ensure Student/Accounts/Front Desk/Trainer are denied, Admin/Staff remain allowed, and preserve the historical rows. Do not apply it to production in this stage.
4. #24 is CSS/UI scoped (mobile shell overflow, table-local scrolling, notification placement, dark theme). It depends on #22; validate at 320, 360, 390, 768 and desktop in both themes before accepting.
5. #18 changes Vite and SheetJS package sources and adds export tests. A package lockfile/clean install and complete CI result are mandatory before treating the dependency change as validated.
6. PR #25 grant is already live per database verification and separately tracked here as a migration source. It is a permission prerequisite for the upsert workflow; merging or integrating the migration must not replay it against the live project.

## Verified GitHub facts
- Tracking branch currently compares to main as 9 commits ahead, 0 behind.
- Tracking PR #26 remains draft and is not mergeable at the time of inspection.
- PR metadata for #12/#15/#17/#18/#21/#22/#24/#25 reports open. #12/#15/#17/#18/#21/#22/#24 are drafts; #25 is not draft.
- The latest available workflow-run query for the head commit of #24 returned no pull-request workflow runs. This is not evidence of a passing CI run.
- No merges, ref updates, migrations, Supabase data changes, Auth settings changes, or production deployments were performed during this stage.

## Next validation gates
- Build a non-production integration branch from the approved base and reconcile PRs by dependency, not by blind merge.
- Obtain a full clean install, production build, unit tests and dependency audit for the combined tree.
- Review #21 SQL policy diff against live policy inventory; use an isolated database for role matrix tests before applying.
- Run Admin and Staff attendance workflow tests plus negative role tests; separately run student attendance upsert/read/reload/history tests.
- Run Accounts expense maker-checker, ledger, exports, and restricted student-reference retrieval with an admitted test record in isolated staging.
- Validate notification role isolation/navigation/realtime and responsive/dark theme checks.
- Keep leaked-password protection, real browser attendance CRUD, Admin RPC positive/edge-case tests, and all-role functional QA as release blockers.
- No merge to main or production deployment until every acceptance gate in AUDIT/STABILIZATION_RELEASE_READINESS.md is satisfied.

