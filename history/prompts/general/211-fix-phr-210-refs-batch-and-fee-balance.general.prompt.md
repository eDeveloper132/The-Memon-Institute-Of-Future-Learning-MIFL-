---
id: 211
title: Fix PHR 210 Refs Batch And Fee Balance
stage: general
date: 2026-12-05
surface: agent
model: antigravity
feature: none
branch: main
user: DELL
command: "210-verify-phr-209-remediation.general.prompt"
labels: ["admin-portal", "referential-integrity", "attendance", "batch-validation", "fees", "partial-payment"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - schemas/types/fee.type.ts
  - schemas/models/fee.model.ts
  - controllers/admin.controller.ts
  - tests/admin.portal.audit.unit.test.ts
tests:
  - npm run build (tsc — 0 errors)
  - npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (5 suites, 52/52 tests passed, 100% mocked, zero DB access)
---

## Prompt

210-verify-phr-209-remediation.general.prompt

## Response snapshot

Closed every remaining schema-reference, batch-attendance, and partial-payment balance gap flagged by PHR 210 (`history/prompts/general/210-verify-phr-209-remediation.general.prompt.md`) without touching live MongoDB data:

- **Exhaustive Schema Reference Audit & Delete/Archive Guards (`controllers/admin.controller.ts`):** Scanned every `ref: 'User'`, `ref: 'Class'`, and `ref: 'Course'` field across all 17 models in `schemas/models/*.ts`. Expanded `deleteUser` to check every direct `User` reference — including `Attendance.recordedBy`, `Grade.gradedBy`, `Assignment.teacher`, `Submission.gradedBy`, `Quiz.teacher`, `EnrollmentRequest.processedBy`, `Department.headOfDepartment`, `Notice.author`, `ChatGroup.creator`, `Message.sender/receiver`, and `RoleChangeLog.user/changedBy` — archiving (`status: 'inactive'`) whenever any exists, pulling active `ChatGroup.members` on removal, and cleaning ephemeral `Notification` / `Message.readBy` pointers before hard-deleting an unreferenced user. Expanded `crudClasses.delete` to also guard `Notice.targetClass` and `ChatGroup.classBatch.classId` with `409 Conflict`.
- **Batch Ownership & Student Membership Validation in `manualRecordAttendance` (`controllers/admin.controller.ts`):** When `batchId` is supplied with `classId` or `courseId`, verifies the batch `_id` actually belongs to the selected class/course (`400` if foreign) and, for students, verifies the student is a member of that specific batch (`400` if not in that batch).
- **Backward-Compatible Partially-Paid Fee Balance Semantics (`schemas/types/fee.type.ts`, `schemas/models/fee.model.ts`, `controllers/admin.controller.ts`):** Added optional `paidAmount?: number` (`min: 0`, `default: 0`) to `Fee`. Updated `getPendingFees` full-collection `Fee.aggregate` to compute remaining balance via `max(0, amount - ifNull(paidAmount, 0))` while explicitly reporting `totalFaceAmount`, `partiallyPaidFaceTotal`, `partiallyPaidRecordedPaidTotal`, `partiallyPaidUnrecordedCount`, and `hasEstimatedPartialBalances` so legacy `partially_paid` records lacking `paidAmount` are flagged rather than silently overstated. Updated `recordFeePayment` to set `paidAmount` on full settlement and support validated optional partial `paidAmount` (`0 < paidAmount < amount` -> `status: 'partially_paid'`).
- **Focused Regression Tests & Honest Scope (`tests/admin.portal.audit.unit.test.ts`):** Expanded tests to `52/52` across 5 isolated mocked suites, covering `recordedBy`/`processedBy`/`headOfDepartment`/notice/chat/audit archive guards, `Notice`/`ChatGroup` class-deletion `409` guards, foreign-batch and non-member-batch attendance rejection, remaining-balance fee aggregation with `hasEstimatedPartialBalances`, and partial-payment recording/bounds validation. Explicitly noted that mocked unit tests validate application logic only; production MongoDB transactions and unique-index concurrency still require staging/DBA verification.

## Outcome

- ✅ Impact: Covered every `ref: 'User'`, `ref: 'Class'`, and `ref: 'Course'` schema reference in delete/archive guards, closed batch-level attendance spoofing, and introduced explicit backward-compatible remaining-balance semantics for partially paid fees.
- 🧪 Tests: `npm run build` (`tsc`, 0 errors) PASS; `npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` — 5/5 suites, 52/52 tests PASS (100% mocked, zero DB access).
- 📁 Files: Modified `schemas/types/fee.type.ts`, `schemas/models/fee.model.ts`, `controllers/admin.controller.ts`, and `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Schedule a DBA maintenance window for unique/partial-unique indexes on `EnrollmentRequest`, `Attendance`, and `Fee`, and run an isolated staging replica-set integration pass to verify live MongoDB transactions and concurrent-upsert behavior.
- 🧠 Reflection: Running a mechanical `Select-String` across `schemas/models/*.ts` surfaced actor/owner references (`recordedBy`, `processedBy`, `headOfDepartment`, `Notice`, `ChatGroup`, `Message`, `RoleChangeLog`) immediately and prevented piecemeal whack-a-mole gaps.

## Evaluation notes (flywheel)

- Failure modes observed: Earlier delete checks enumerated only student/teacher primary relations and missed actor/audit/messaging references; `Fee` had `partially_paid` status without a `paidAmount` balance field.
- Graders run and results (PASS/FAIL): `npm run build` (PASS, 0 errors); 5 isolated mocked Jest suites (PASS, 52/52 tests); schema `ref:` scan across all 17 models verified against delete guards (PASS).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add a schema-introspection unit test that iterates over Mongoose model paths with `ref: 'User' | 'Class' | 'Course'` to fail CI automatically if a future model adds a reference without updating the delete/archive policy.
