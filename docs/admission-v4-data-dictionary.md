# AMAZE Admission V4 data dictionary
Status: review draft. V3 remains unchanged.

## Tables and purpose
- `students`: student identity/contact; Admin creates and updates approved contact columns. Auth linking remains controlled separately.
- `courses`: course catalogue, fees and active state.
- `admissions`: one historical enrollment record; course_fee is the complete admission fee, with no discounts.
- `fee_dues`: installment schedule; exact total must equal course_fee.
- `payments`: immutable receipt headers; every receipt is retained.
- `payment_allocations`: append-only allocation/reversal ledger.
- `payment_receipt_corrections`: append-only correction evidence linked to an original and optional replacement receipt. It records evidence only; it never changes the original receipt or represents money returned.
- `student_attendance`: student-level attendance, separate from staff `attendance`; one row per student/date, provisionally no admission FK.

## Approved fee and payment rules
- Empty JSON installment array is allowed only when course_fee is zero. Positive course_fee requires at least one installment. Installment numbers are sequential and amount sum equals course_fee exactly.
- Receipts must be positive, created by an Admin, and immutable after insert.
- Allocation can be partial and repeated across installments; receipt and due caps are enforced by the database RPC/trigger.
- Reversals append linked ledger rows and store required explanations in entry_note. No allocation update/delete.
- Cancellation preserves receipts and ledger history, waives outstanding dues, and blocks new receipts/allocations.
- After cancellation, allocation mistakes may be corrected only with a reversal-only correction. No replacement allocation/recollection or reopening dues is permitted through that workflow.
- Staff have no Admission financial access. Students read only records linked to their Auth identity.

## Receipt correction evidence
Use `admission_record_receipt_correction` to append a reasoned `data_correction`, `void_evidence`, or `refund_evidence` event, with structured details and optional same-admission replacement receipt link. Original rows are never updated/deleted. The event does not alter receipt totals, allocation caps, or cash/bank balances. Actual refund posting and the financial treatment of a wrong amount require an approved accounting workflow and are not automated by this draft.

## Unresolved decisions
1. Whether receipt correction events need approval/sign-off or attachments.
2. How a wrong receipt amount is reconciled with actual cash/bank evidence; event logging alone does not alter ledger math.
3. Which refund types and external payment evidence are required.
4. Whether students should see correction evidence fields beyond their own receipt history.
5. Student attendance’s granularity is still provisional: confirm that a daily student record should span re-enrollment/course changes.
6. How Auth student links are provisioned; do not let browser code write `auth_user_id`.
