# Admission V4 test report

Status snapshot: work in progress. No staging database was created and no production SQL was written.

| Check | Status | Evidence |
|---|---|---|
| Repository/main inspection | PASS | GitHub main at `36f5de7d373d15df62430f07887a6c208d47b795`; app, migrations and config inspected |
| Production schema baseline | PASS (read only) | Supabase catalog shows only existing staff `attendance` and `leave_requests`; Admission tables absent |
| V4 migration syntax parser | BLOCKED | No local PostgreSQL/parser binary; no staging DB because staging branch quoted at $0.01344/hour and approval allowed only at zero cost |
| Staging migration | BLOCKED | No isolated staging project/branch available |
| Admin/Staff/Student/anon RLS matrix | BLOCKED | Requires isolated Supabase staging Auth users/JWTs |
| Direct ledger DML denial | BLOCKED | Requires actual staging sessions; read-only privilege SQL is not an executed DML test |
| Admission/schedule/zero-fee scenarios | BLOCKED | Requires migration and RPC runtime |
| Partial/out-of-order/multi-installment allocation | BLOCKED | Requires staging RPC execution |
| Overpayment/concurrency | BLOCKED | Requires concurrent staging sessions |
| Reversal/correction/post-cancellation correction | BLOCKED | Requires migration and runtime |
| Cancellation/waiver/history | BLOCKED | Requires staging runtime |
| Student isolation | BLOCKED | Requires at least two student Auth identities |
| Staff attendance/leave regression | BLOCKED | Requires staging Auth sessions and existing workflow tests |
| Frontend production build | PASS | Vercel reports READY and the preview URL returns HTTP 200; built JS contains Admin, Student and receipt-correction code. No signed-in UI/data flow tested. |\n| Local lint/app tests | BLOCKED | No local repository checkout or test/lint scripts are available in this workspace |
| Vercel preview | PASS | Vercel READY for UI commit `36dc6afd`; preview `https://attendance-amaze-l71w86lnb-amzcs.vercel.app` returned HTTP 200. The bundle includes Admin, Student and receipt-correction code. An earlier full-branch commit `9d1837e` was also READY. No production alias was changed. |

Do not mark blocked tests as passed. Update this report only with executed evidence.
