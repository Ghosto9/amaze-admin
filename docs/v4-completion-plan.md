# Attendance-amaze V4 completion plan

Status: active implementation branch. This plan is based on a read-only review of GitHub source, Vercel deployment records, and the live Supabase project on 2026-11-15.

## Protected environments
- Supabase production project: `yoqyqkdvufmymtohkrvt`. V4 migrations are already recorded in production; do not replay them.
- Vercel production remains on `main` at commit `36f5de7d373d15df62430f07887a6c208d47b795`. Do not promote this branch without explicit release approval.
- Work branch: `feature/v4-completion`, created from `fix/admission-v4-sql-validation`.
- Recovery PR #1 is separate and remains a source-control recovery task. Do not merge it as a substitute for application release.

## Verified current baseline
- V4 Admission UI source exists in `src/AdmissionModule.jsx`.
- `src/main.jsx` routes Admin to the Admission module and Student directly to the Student Admission module.
- Staff use the existing attendance/leave interface. There is no dedicated Staff Management workspace or secure Admin user-provisioning workflow.
- Accounts is a provisioned role but has no defined application workspace or approved permission matrix.
- Admission UI currently admits only Admin and Student roles. It does not provide Accounts access.
- V4 production tables currently have zero business rows: students, courses, admissions, fee_dues, payments, payment_allocations and student_attendance. Existing staff attendance has 38 rows and leave_requests has 6 rows at audit time.
- Auth role counts at audit time: admin 1, accounts 1, staff 2, student 1. No user identities or credentials are recorded in this plan.
- Supabase production migration history contains the V4 admission migration and four subsequent hardening migrations. Never replay those migrations.
- Latest Vercel production is READY from `main`; V4 source has not been deployed to production.

## Workstreams and acceptance criteria

### 1. Authentication and role routing
- Handle `admin`, `staff`, `accounts`, and `student` explicitly.
- Unknown or missing roles must fail closed; do not silently show a staff workspace.
- Admin and Student Admission access must continue to be enforced by database RLS, not UI checks alone.
- Student must never be able to clock staff attendance or access staff leave data.
- Staff must not gain Admission/financial access.

### 2. Admin workspace and staff provisioning
- Admin-only staff creation and role assignment.
- Never create Auth users or assign trusted `app_metadata.role` from the browser using a publishable key.
- Implement provisioning through a server-side/Edge Function using a server-held secret only after configuration and deployment review.
- Keep role assignment auditable and prevent self-elevation.

### 3. Staff workspace
- Retain existing clock-in/out, lunch and leave functions.
- Add only explicitly approved staff-facing views/actions.
- Verify staff cannot read Admissions, receipts, fee balances, or other staff members' private records beyond existing authorized admin views.

### 4. Accounts workspace
- Accounts role exists in Auth but its permission matrix is unresolved.
- Do not grant access to student PII, admissions, receipts, fee dues, corrections or allocation RPCs until the owner approves the exact permissions.
- Proposed decision needed: whether Accounts may view student identity and admissions, record receipts, allocate payments, view balances, issue corrections, or export finance data.

### 5. Admission and finance workflows
- Validate student/course creation, one-active-admission rule, installment schedule totals, zero-fee admissions, receipt immutability, payment allocation, reversal, cancellation, due balances and student-only record isolation.
- Resolve the existing mismatch between the frontend's direct `payments.insert` path and the database's intended immutable/authorized receipt workflow before enabling real receipts.
- Receipt correction evidence is not itself a refund or cash/bank adjustment; do not present it as one.

### 6. Student attendance
- Decide and implement the student attendance workflow separately from staff attendance.
- Preserve the existing student-level attendance model unless the owner approves admission/course attribution changes.

### 7. Excel V4 integration
- Verify the workbook's exact eight-sheet mapping: STUDENTS, COURSES, ADMISSIONS, STAFF, ATTENDANCE, PAYMENTS, FEE_DUES, LOOKUPS.
- Confirm headers, keys, date/time formats, dropdown values, formulas, duplicate handling and import/export direction before any import.
- Do not import or overwrite production rows until a reviewed dry-run and explicit approval.

### 8. Verification and release
- Build and run automated checks on this branch.
- Run browser-level role tests with separate test identities and non-production data.
- Run database negative-access tests and financial invariants against an isolated staging database. The production database is not a test environment.
- Confirm Vercel preview, Supabase environment variables, and deployment root/build settings.
- Prepare a backup and rollback plan. Production release requires a separate explicit approval.

## Immediate blockers
1. Accounts permission matrix is not approved.
2. Secure Admin staff provisioning is not implemented.
3. Student Auth-to-student record provisioning is not implemented.
4. No isolated staging database/test identities are verified.
5. Workbook headers and import/export mapping have not been revalidated in this session.
6. End-to-end browser tests have not run.
7. Existing SQL migration source needs staging runtime verification; do not apply it again to production.

## Change control
All work stays on `feature/v4-completion`. No production SQL, Auth role changes, production data writes, PR merge, or Vercel production promotion without explicit user approval.
