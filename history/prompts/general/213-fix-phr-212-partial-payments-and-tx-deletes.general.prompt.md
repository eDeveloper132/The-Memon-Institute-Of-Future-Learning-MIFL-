---
id: 213
title: Fix PHR 212 Partial Payments And Tx Deletes
stage: general
date: 2026-12-05
surface: agent
model: antigravity
feature: none
branch: main
user: DELL
command: "212-verify-phr-211-remediation.general.prompt"
labels: ["admin-portal", "partial-payment", "fees", "receipts", "transactions", "referential-integrity"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - controllers/admin.controller.ts
  - services/emailTemplates.ts
  - public/protected/admin/fees.html
  - tests/admin.portal.audit.unit.test.ts
tests:
  - npm run build (tsc — 0 errors)
  - npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (5 suites, 53/53 tests passed, 100% mocked, zero DB access)
---

## Prompt

212-verify-phr-211-remediation.general.prompt

## Response snapshot

Closed every remaining partial-payment and check-cleanup-delete atomicity gap identified in PHR 212 (`history/prompts/general/212-verify-phr-211-remediation.general.prompt.md`) without touching live MongoDB data:

- **Cumulative Partial-Payment Accounting & Optimistic Concurrency (`controllers/admin.controller.ts`):** Updated `recordFeePayment` to treat `paymentAmount` (with `paidAmount` alias) as the installment recorded in the current payment (defaulting to full remaining balance when omitted), strictly validate `0 < installment <= remainingBefore`, accumulate `newCumulativePaid = alreadyPaid + installment` (making it impossible to reduce `paidAmount` or overpay), and guard the atomic `Fee.findOneAndUpdate` against concurrent installments by matching the expected prior `paidAmount` and `status: { $ne: 'paid' }` (`409 Conflict` on concurrent update).
- **Accurate Partial & Final Payment Receipts (`controllers/admin.controller.ts`, `services/emailTemplates.ts`):** Updated `receiptData`, student/parent notification titles/contents, and `emailTemplates.financeAlert` to report `status: 'partially_paid' | 'paid'`, the exact installment recorded (`amount`), `cumulativePaid`, `totalAmount`, and `remainingBalance` — never falsely emailing a `'paid'` full-amount receipt on a partial installment.
- **Admin UI Partial & Full Settlement Modal (`public/protected/admin/fees.html`):** Updated the pending fees table to show remaining balance due alongside paid progress (`Paid PKR X / Y`) and replaced the `confirm(...)` button with a CSP-safe **Record Payment** modal supporting `paymentAmount` (partial or full remaining balance), `paymentMethod`, `transactionId`, and `remarks`.
- **Transactional Sequential Check-Cleanup-Delete Flows (`controllers/admin.controller.ts`):** Wrapped `deleteUser`, `crudClasses.delete`, and `crudCourses.delete` in Mongoose transactions (`startSession`/`startTransaction`/`commitTransaction` with `!committed` abort guard and `endSession`), passing `.session(session)` to all reference existence checks and sequentially awaiting all dependent and ephemeral cleanups (`Notification.deleteMany`, `Message.updateMany`, `User.updateMany`, `EnrollmentRequest.updateMany`) strictly **before** `findByIdAndDelete(..., { session })`.
- **Focused Regression Tests (`tests/admin.portal.audit.unit.test.ts`):** Added tests verifying multi-installment accumulation (2000 -> 3500 -> 5000), overpayment `400` rejection, concurrent installment `409` guard with zero duplicate notifications, accurate `'partially_paid'` vs `'paid'` student/parent receipts, and strict sequential `Notification.deleteMany` -> `Message.updateMany` -> `User.findByIdAndDelete` ordering inside a committed transaction (`53/53` tests passing across 5 isolated mocked suites).

## Outcome

- ✅ Impact: Partial fee installments are now strictly cumulative with optimistic-concurrency guards, accurate partial/final receipts, and admin UI support; user/class/course deletion check-cleanup-delete steps are transactional and strictly ordered.
- 🧪 Tests: `npm run build` (`tsc`, 0 errors) PASS; `npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` — 5/5 suites, 53/53 tests PASS (100% mocked, zero DB access); zero inline HTML event handlers in `public/protected/admin/fees.html`.
- 📁 Files: Modified `controllers/admin.controller.ts`, `services/emailTemplates.ts`, `public/protected/admin/fees.html`, and `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Run an isolated replica-set staging pass to verify live MongoDB transactions and unique-index enforcement, and schedule the DBA maintenance window for unique/partial-unique indexes on `EnrollmentRequest`, `Attendance`, and `Fee`.
- 🧠 Reflection: Designing multi-installment finance endpoints requires validating the full lifecycle (first installment -> second installment -> overpayment -> concurrent race -> final settlement -> receipt payload -> admin UI form) rather than a single status write.

## Evaluation notes (flywheel)

- Failure modes observed: Single-write `paidAmount` overwrite allowed decreasing totals; receipt hardcoded `status: 'paid'` and full `fee.amount`; `fees.html` had no partial amount input; `Promise.all` ran ephemeral cleanup in parallel with `User.findByIdAndDelete`.
- Graders run and results (PASS/FAIL): `npm run build` (PASS, 0 errors); 5 isolated mocked Jest suites (PASS, 53/53 tests); inline handler check on `fees.html` (PASS, 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add an optional payment-history ledger array (`payments: [{ amount, paidAt, method, transactionId, recordedBy }]`) to `Fee` in a future iteration for per-installment financial audit trails.
