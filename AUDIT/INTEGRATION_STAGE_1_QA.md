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


## Stage 2 — CI evidence (checked 2026-11-19)

### PR #17
- GitHub Actions: Notification route unit tests — PASS (run 44146543232).
- Dependency security audit workflow — completed successfully (run 44146543270), but this workflow reports vulnerabilities rather than failing the job.
- Vercel status — success.

### PR #18
- Combined dependency patch validation — PASS (run 44149787299): clean install, Vite production build, unit tests, and npm audit reporting.
- PR export/route validation — PASS (run 44149787379): clean install, build, and tests.
- Test suite result: 12 passed, 0 failed.
- Vercel status — success.
- **Security caveat: npm audit still reports 4 HIGH findings** on the PR #18 merge build (fdir, picomatch, tinyglobby, and vite). The audit workflow is informational and exits successfully; therefore green CI does not mean zero vulnerabilities. The audit output indicates remediation is available, but the exact upgrade must be tested and reviewed. PR #18 is not security-clear for release yet.

### PR #21 / #22 / #24 / #25
- Vercel statuses are successful for each head.
- No GitHub Actions workflow runs were returned for those commits.
- A green Vercel preview/build is not a substitute for role-based RLS tests, browser acceptance, responsive/theme QA, or database migration validation.

## Stage 2 decision
- Automated build/test evidence is positive for PRs #17 and #18.
- PR #18 remains **blocked on dependency security remediation/review** due to 4 HIGH npm audit findings.
- PR #21 and #22/#24 still require the functional/security and visual acceptance tests listed above.
- No merges or production deployments performed.


## Stage 3 — Dependency remediation and integration construction (started 2026-11-19)

### Dependency audit evidence
- Re-fetched PR #18 metadata, patch, and GitHub Actions job logs.
- PR #18 head: `2e088619c49c08f156eb3e8ab85589afeb8a19f8`; merge-build SHA: `02034e5310945958b337b47fd733c79a8d12a93b`.
- Build PASS; tests PASS: 12/12; full npm audit reports 4 HIGH findings: `fdir`, `picomatch`, `tinyglobby`, and `vite`.
- The audit log identifies `picomatch` GHSA-fc5q-39xc-vjpf, with the affected range reported as <=4.0.7. npm's suggested remediation in this run is a Vite downgrade to 6.2.7 (semver-major flag), which is not accepted blindly because PR #18 pins Vite 6.4.6 and Vite's upstream advisory lists 6.4.6 as patched for the separate Vite RCE advisory.
- The findings appear associated with the development/build toolchain, but this is not yet independently verified by an `npm audit --omit=dev` run. The production-only audit is therefore still pending.
- CI currently runs `npm install` without committing a lockfile. This makes dependency resolution non-reproducible; Stage 3 is collecting the generated lockfile for review.

### Stage 3 work opened
- Branch: `audit/dependency-risk-classification`, created from PR #18 head.
- Draft PR #27: https://github.com/Ghosto9/amaze-admin/pull/27
- PR #27 adds a production-only hard gate (`npm audit --omit=dev --audit-level=high`), preserves a full audit report, uploads generated `package-lock.json` as a short-lived artifact, and adds explicit detection for the known picomatch advisory (warning if dev-only; failure if production). It also adds branch/PR workflow triggers.
- PR #27 is draft and unmerged. The first run (44377082927) verified build, 12/12 tests, production audit 0, full npm audit 0, and lockfile artifact upload. The custom advisory detector was added in commit `d07b6ee3e8da4ef6500013ab1561d37e7dcbbb21`; GitHub Actions run 44377386207 completed successfully, with the custom step emitting the expected warning for dev-only picomatch 4.0.7. Vercel status is success.

### Stage 3 decision so far
- No dependency has been downgraded or force-overridden.
- No unresolved advisory is being labeled fixed.
- Production audit evidence is now clean. PR #18 remains blocked on committing a reproducible lockfile and an explicit risk acceptance/remediation decision for the known development-only picomatch advisory.
- Integration branch construction has not started; dependency gates must be resolved first.


### Latest Stage 3 status (after lockfile review)
- Confirmed production dependency audit: **0 vulnerabilities** (CI run 44377082927).
- Confirmed full npm audit on that generated lock: **0 reported**; however it misses the known picomatch GHSA/CVE, which remains documented as an unresolved dev-only advisory.
- Lockfile artifact downloaded and inspected; it is not yet committed. The latest custom advisory check is verified: it correctly emits a warning because picomatch is dev-only, and would fail if the same affected version were production.
- No merge, integration branch, or deployment.


### Stage 3 completion checkpoint
- **Production dependency audit gate: PASS** (0 HIGH/critical and 0 total reported by `npm audit --omit=dev`).
- **Build/test gate: PASS** (build succeeds; 12/12 tests pass).
- **Known advisory handling: PASS for classification**, not remediation: CI reports picomatch 4.0.7 as dev-only warning; no patched version is listed by GitHub Advisory Database.
- **Full audit status:** npm audit reports 0 in this run, but the explicit known-advisory detector prevents falsely claiming all dependency risk is cleared.
- **Reproducibility:** package-lock artifact reviewed but not committed; remains open.
- **Integration construction:** not yet started. Continue after lockfile/reproducibility gate is addressed and PR #27 is reviewed.
