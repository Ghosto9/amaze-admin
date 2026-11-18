# Stage 3.6 — Accounts selective reconstruction

**Date:** 2026-11-19  
**Work branch:** `reconstruction/stage3.6-accounts-selective`  
**Base:** `integration/stage3.4-dependency-reconstruction`  
**Status:** Draft reconstruction; build/runtime validation pending.

## Source acquisition
Complete source retrieval succeeded through GitHub fetch from `integration/amaze-admin-release`:
- `src/AccountsModule.jsx` source SHA: `22640d82473b9f8ca029a1d0c9748c0a92cff4d3`
- `src/accounts.css` source SHA: `1f85988d4ca7a9481d1fc21935ef1e87a30bb719`

The clean Stage 3.4 candidate did not contain these Accounts files or AdmissionModule. Its `src/main.jsx` is a 296-line attendance shell. Therefore the Accounts component was extracted selectively, and no Admission module or unrelated Admin shell was imported.

## Changes on this branch
- Added `src/AccountsModule.jsx` and `src/accounts.css`.
- Wired Accounts role to the module and added a small Admin Accounts entry button/return path in `src/main.jsx`.
- Accounts view now reads financial records using RLS-authorized tables/views and uses `v_accounts_student_reference` for student code/name. It does not query `students` directly.
- Paginated reads in 1,000-row chunks with deterministic secondary ordering. Reads are all-or-nothing; a failed query clears data and reports an error rather than showing partial results.
- Accounts tabs include collections, outstanding, expenses, P&L summary, bank register and reports. Accounts write access remains limited to expense submission.
- Expense submission retains persisted-row verification and same-client readback. Admin review and posting are readback-verified; maker-checker guard remains. Bank statement entry is Admin-only and readback-verified.
- Exports include collections, outstanding, expenses, allocations, receipt corrections and bank statement rows.
- Added responsive and system/explicit dark-theme styling for Accounts.

## Live schema check (read-only)
Supabase project `yoqyqkdvufmymtohkrvt` schema was queried read-only. Relevant live columns were confirmed for admissions, courses, payments, `v_fee_due_balances`, allocations, receipt corrections, expenses, bank statement entries, and the hardened student-reference view. No database writes or migration changes were made.

## Guardrails
- No migration replay or database write.
- No production deployment.
- No merges to `main`.
- Accounts data access relies on existing Supabase RLS and the hardened student-reference view; frontend role checks are not the security boundary.
- Branch is isolated from the divergent `integration/amaze-admin-release` worktree and its local uncommitted logo deletion.

## Validation status
- Source fetched and source integrity recorded: **PASS**.
- Selective module extraction and shell wiring: **implemented**.
- Live schema column verification: **PASS (read-only)**.
- Vercel preview build: **PASS** — latest code commit `96ea55b8479dce3893a11ad909fee1045b7e8765` deployment `dpl_AAt2NpYua5W98F14gVUBnWSm7Psg` is `READY`; preview URL returned HTTP 200. Build log confirms Vite production build, 1,642 modules transformed. This confirms build/deployment output, not authenticated UI behavior.
- npm install reported **2 high-severity dependency vulnerabilities**, an `esbuild@0.25.12` install-script warning, and no committed lockfile. These are separate dependency/reproducibility gates.
- GitHub Actions tests: **NOT AVAILABLE** on the candidate base (no build workflow found).
- Dependency reproducibility: **PENDING** — no `package-lock.json` on the candidate base; the preview build succeeded without a committed lockfile.
- Authenticated Admin/Accounts browser role matrix: **PENDING**.
- Mobile/dark-theme visual QA: **PENDING**.

## Next gates
1. Review the diff for syntax/logic and verify no sensitive columns are exposed in exports.
2. Establish reproducible dependency install/lockfile and CI validation.
3. Keep PR draft while authenticated UI role matrix and preview QA are completed.
4. Authenticated Admin/Accounts role matrix, expense maker-checker, read-only bank/finance, and mobile/dark QA.
5. No merge until all release gates pass.

## Phase 2 — Visual/static inspection and role-access validation (2026-11-19)

### Static visual inspection: PASS (not screenshot QA)
- Preview HTML, JS and CSS assets were fetched successfully; all returned HTTP 200.
- Login shell and Accounts workspace bundle are present.
- Accounts module grid: 3 columns desktop, 2 columns <=900px, 1 column <=600px.
- KPI cards: 2 columns on mobile; form: 1 column; tables are horizontally scrollable.
- Dark styles support `[data-theme="dark"]` and `prefers-color-scheme: dark`, including panels, cards, tables, forms and status alerts.
- Admin shell has an Accounts entry button; Accounts role routes directly into the workspace; Admin has a return path to Attendance.
- **Actual screenshot/interaction QA remains pending** because this session cannot control the user's authenticated browser.

### Authenticated-role simulation (read-only SQL, rollback)
- Auth user mapping confirmed: Accounts role `kanisha.amz3@gmail.com`; Admin role account confirmed.
- Accounts: direct `students` rows = 0; restricted student-reference view = 0; admissions = 0; payments = 0; bank statement lines = 0; expenses visible = 2.
- Admin: direct students = 1; restricted student-reference view = 0; admissions = 0; payments = 0; allocations = 0; receipt corrections = 0; bank statement lines = 0; expenses = 2.
- Accounts expense aggregate: 1 approved/posted; 1 rejected/submitted; no pending-submitted record available.
- RLS is enabled on the relevant underlying tables. Accounts policies are SELECT-only for bank statement entries and financial read tables; expense INSERT is constrained to the Accounts role, creator, pending approval and submitted status. Admin approval/posting remains Admin-only and maker-checker policy is retained.

### Data limitation
The live database currently has **no admissions/payments/bank statement rows**. The one student is not linked to an admission in the current snapshot, so the restricted admitted-student view correctly returns zero. Consequently, UI positive-data testing for Collections, Outstanding, Allocations, Corrections and Bank Reconciliation is blocked by absence of test data. There is no pending expense available for an approval workflow test. **Do not create live test records in production.**

### Next manual QA needed
1. Open the preview while signed out; confirm login card and layout.
2. Sign in as Admin; inspect Attendance shell, Accounts button, then Accounts overview, expense table, dark theme and return button.
3. Sign out and sign in as Accounts; confirm no attendance/staff workspace, Admin controls absent, expense submit form visible, collections/outstanding/report tabs read-only, and bank register has no add controls.
4. Test mobile viewport at 390px and 360px; inspect horizontal table scroll, forms, cards and dark contrast.
5. Capture screenshots and report any defect before any write tests.
6. For positive workflow tests, use a disposable Supabase development branch/test project with seeded test data—not production.
