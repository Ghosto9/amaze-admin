# Amaze Admin — Stabilization & Release Readiness

Audit date: 2026-11-19
Repository: Ghosto9/amaze-admin
Base: main
Scope: Read-only audit initially; changes tracked separately. No production promotion authorized by this register.

## Execution priorities

### P0 — Security and data integrity
- [x] Verify `student_attendance` table privileges and RLS: authenticated has INSERT/SELECT/UPDATE; UPDATE RLS is admin-only. Live grant is present.
- [x] Track reproducible migration for attendance grant in this branch; live grant already verified. [ ] Verify authenticated Admin upsert -> reload -> history.
- [ ] Review SECURITY DEFINER view `public.v_accounts_student_reference`. Live options: `security_barrier=true`, `security_invoker=false`; view filters to app_metadata roles admin/accounts and students with admissions. Accounts currently lacks direct SELECT policy on students, so converting to security_invoker requires a carefully scoped column grant + RLS policy or alternative design. Do not change without staging validation.
- [x] Review SECURITY DEFINER RPC bodies: all four enforce Admin role inside function. `admin_correct_attendance_clock_out` requires reason, checks timestamps and locks row; `admission_allocate_payment` checks positive amount, admission, non-cancelled status, locks rows and verifies installment belongs to admission; `admission_create_with_schedule` validates fees/installments, active course/student and duplicate active admission; `admission_record_receipt_correction` validates Admin, type, reason, JSON and same-admission replacement.
- [ ] Test RPC edge cases in isolated/staging environment, including cross-admission allocation, duplicate admission, invalid totals and unauthorised roles.
- [ ] Enable leaked-password protection after confirming supported setting and impact.
- [ ] Re-run Supabase security/performance advisors after remediation.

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
- Supabase security advisor previously flagged a SECURITY DEFINER view, four authenticated-executable SECURITY DEFINER RPCs, and leaked-password protection disabled. RPC source reviewed and role checks verified; view design remains under review.
- Supabase performance advisor reported repeated auth RLS initialization-plan warnings, unused-index warnings, and multiple permissive policy warnings; optimize only after measuring and preserving semantics.
- Live record counts at audit: students 1; student attendance 1 (Preethi, 2026-10-22); staff attendance 38; admissions 0; expenses 2; notifications 2; bank entries 0. Counts are snapshot evidence, not defect proof.
- Open PRs include #24 mobile corrections, #25 attendance grant, #22 attendance workspace, #21 staff attendance role restrictions, #15 notification integration, #12 Accounts release, #18 dependency/CI, #17 notification navigation tests.

## Acceptance gate
No production merge/promotion until P0 is closed, P1 release manifest is approved, P2 role-based tests pass, P3 visual QA passes, and P4 minimum CI/build checks are green.
