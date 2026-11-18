# Amaze Admin — Stabilization & Release Readiness

Audit date: 2026-11-19
Repository: Ghosto9/amaze-admin
Base: main
Scope: Read-only audit initially; changes tracked separately. No production promotion authorized by this register.

## Execution priorities

### P0 — Security and data integrity
- [x] Verify `student_attendance` table privileges and RLS: authenticated has INSERT/SELECT/UPDATE; UPDATE RLS is admin-only. Live grant is present.
- [x] Track reproducible migration for attendance grant in this branch; live grant already verified. [x] SQL role simulation proved Admin upsert/update/read succeeds under authenticated + Admin JWT claims; rollback verified data unchanged; Accounts role update returned 0 rows. [ ] Verify using a real browser session (write -> reload -> history).
- [x] Remediate `public.v_accounts_student_reference`: live option verified `security_invoker=true` (retains `security_barrier=true`), minimal projection is `id`, `student_code`, `full_name`; added an Accounts-only admitted-student RLS policy through a private scoped helper to avoid students/admissions policy recursion. Authenticated role simulation: Admin sees 1 student; Accounts direct student SELECT sees 0 because there are currently 0 admissions; non-Admin view access returns 0. Accounts functional retrieval remains unverified until an admission exists and UI test is run. Migration sources tracked in this branch.
- [x] Review SECURITY DEFINER RPC bodies: all four enforce Admin role inside function. `admin_correct_attendance_clock_out` requires reason, checks timestamps and locks row; `admission_allocate_payment` checks positive amount, admission, non-cancelled status, locks rows and verifies installment belongs to admission; `admission_create_with_schedule` validates fees/installments, active course/student and duplicate active admission; `admission_record_receipt_correction` validates Admin, type, reason, JSON and same-admission replacement. Negative authorization tests under simulated authenticated Accounts claims were run against all four RPCs; each rejected with its Admin-only error.
- [ ] Test RPC edge cases in isolated/staging environment, including cross-admission allocation, duplicate admission, invalid totals and unauthorised roles.
- [ ] Enable leaked-password protection. Live security advisor confirmed it is DISABLED (2026-11-19 snapshot); verify the Auth configuration control and enable it, then test password signup/change flows.
- [ ] Re-run Supabase security/performance advisors after remediation. Security advisor after this change no longer reports the SECURITY DEFINER view; remaining findings are 4 privileged RPC warnings and leaked-password protection disabled.

### P1 — Release integration
- [ ] Reconcile approved modules onto one integration branch. Do not merge directly to main.
- [ ] Confirm migration sources match live Supabase migration history; never replay applied migrations.
- [ ] Resolve PRs and branch duplication: Accounts (#12), Notification integration (#15), mobile (#24), attendance permission (#25), student attendance UI (#22), staff attendance role separation (#21), dependency/CI (#18), notification tests (#17).
- [ ] Produce release manifest with commits, migrations, environment variables and rollback plan.

### P2 — Functional QA
- [ ] Admin, Accounts, Staff and Student role-based smoke tests.
- [ ] Student attendance: write, edit/upsert, reload, date filters and correct separation from staff ledger.
- [ ] Expense workflow: Accounts submit -> Admin notification -> approve/reject -> posting -> Accounts outcome notification.
- [ ] Admissions: create admission/installments, record receipt, allocation, balance, exports and validations.
- [ ] Staff attendance and leave: clock-in/out, corrections/audit, leave submit/approve/reject, self-approval prevention.
- [ ] Notifications: realtime, read/unread, route allowlist, recipient isolation and role visibility.
- [ ] Bank reconciliation: import/manual entry, matching, unmatched balances, admin-only writes.
- [ ] Authentication: login/logout, refresh, password recovery and role routing.

### P3 — UI/UX QA
- [ ] Responsive checks at 320, 360, 390, 768 and desktop widths.
- [ ] Light/dark contrast and financial amount visibility.
- [ ] No page-level horizontal overflow; tables scroll within their own containers.
- [ ] Clean attendance history viewer (no manual-entry controls in Admin view as approved).
- [ ] Notification panel/toast positions and keyboard accessibility.
- [ ] Consistent empty/loading/error/success states and no redundant success banners.

### P4 — Maintainability and automated validation
- [ ] Create real package lockfile; use reproducible installs.
- [ ] CI: install, production build, tests, dependency audit and preview smoke tests.
- [ ] Consolidate duplicated CSS overrides.
- [ ] Modularize large `main.jsx` gradually, preserving business logic.
- [ ] Dependency security: resolve Vite toolchain transitive advisories and validate SheetJS exports.

## Audit evidence and known findings
- Production Vercel deployment: READY; seven-day runtime error scan returned no clusters (runtime logs were unavailable for the requested retention window).
- Supabase project: ACTIVE_HEALTHY; latest health advisor reported no findings.
- Supabase security advisor initial snapshot (2026-11-19): `security_definer_view` on `public.v_accounts_student_reference` was remediated and live-verified. Remaining WARNs: four authenticated-executable SECURITY DEFINER RPCs (`admin_correct_attendance_clock_out`, `admission_allocate_payment`, `admission_create_with_schedule`, `admission_record_receipt_correction`) and `auth_leaked_password_protection` disabled. RPC bodies were previously reviewed for internal Admin checks; perform targeted negative/edge-case tests before treating warnings as cleared.
- Supabase performance advisor reported repeated auth RLS initialization-plan warnings, unused-index warnings, and multiple permissive policy warnings; optimize only after measuring and preserving semantics.
- Live record counts at audit snapshot: students 1; student attendance 1; staff attendance 38; admissions 0; expenses 2; notifications 2; bank entries 0. Counts are snapshot evidence, not defect proof. Student-identifying details are intentionally omitted from this register.
- Current open PR inventory (2026-11-19): #26 audit register (draft); #25 attendance UPDATE grant (open, non-draft); #24 mobile/theme corrections (draft, based on #22 branch); #22 attendance layout (draft); #21 staff attendance role separation (draft); #18 dependency/CI (draft); #17 notification tests (draft); #15 notification integration (draft); #12 Accounts release reconciliation (draft). Additional open PRs require dependency-aware reconciliation, not indiscriminate merging.
- Attendance upsert permission PR #25 targets `main`; the live UPDATE grant was verified, but PR remains open. SQL role simulation: Admin upsert/update/read succeeded and was rolled back; Accounts update was blocked (0 rows). Real authenticated Admin app write -> read/reload -> update test remains pending.
- Accounts view security fix applied to live Supabase and tracked with migrations `20261118184119_accounts_student_reference_security_invoker` and `20261118184138_accounts_student_reference_rls_no_recursion`; role-simulation tests passed without recursion. Existing live data has 1 student and 0 admissions, so Accounts' admitted-student result is correctly empty; UI retrieval needs a test record/admission.

## Acceptance gate
No production merge/promotion until P0 is closed, P1 release manifest is approved, P2 role-based tests pass, P3 visual QA passes, and P4 minimum CI/build checks are green.
