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
