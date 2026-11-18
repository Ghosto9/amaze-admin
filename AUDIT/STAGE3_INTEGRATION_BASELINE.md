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

## Proposed safe integration sequence
1. Dependency/CI PR #18, then PR #27 (lockfile and audit workflow).
2. Attendance foundation #22 and permissions #25, with migration checks and role tests.
3. Staff attendance separation #21, after policy/RLS review.
4. Mobile/theme fixes #24, rebased/reviewed against the integrated attendance code.
5. Accounts reconciliation #12.
6. Notification integration #15, then notification tests #17.
7. Re-run full CI, database migration review, Admin/Accounts/Staff role matrix, responsive/theme QA, and authenticated browser tests.

## Guardrails
- No PR has been retargeted or merged by this baseline setup.
- No migration has been applied from integration branches.
- No production deploy.
- Do not merge an old integration branch as a single large change; use PR-level review and preserve required dependencies.
- This document is a proposed sequence, not an approval of the listed feature PRs.
