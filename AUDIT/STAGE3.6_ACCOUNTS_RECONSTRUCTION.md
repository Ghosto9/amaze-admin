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
- Vercel preview build: **PASS** — latest code commit `b6c11192e649db14398c3f3f8fdf489639756c20` deployment `dpl_2uHghyc9xHxGBq2ZTZovFpLTVet7` is `READY`; preview URL returned HTTP 200. Build log confirms Vite production build, 1,642 modules transformed. This confirms build/deployment output, not authenticated UI behavior.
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
