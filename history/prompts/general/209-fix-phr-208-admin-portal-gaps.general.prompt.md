---
id: 209
title: Fix PHR 208 Admin Portal Gaps
stage: general
date: 2026-12-05
surface: agent
model: antigravity
feature: none
branch: main
user: DELL
command: "208-verify-admin-portal-fixes.general.prompt"
labels: ["admin-portal", "xss", "referential-integrity", "transactions", "aggregation", "verification-remediation"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - public/components/ui-components.ts
  - controllers/admin.controller.ts
  - tests/admin.portal.audit.unit.test.ts
tests:
  - npm run build (tsc — 0 errors, compiles backend and public/components/ui-components.ts)
  - npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (5 suites, 50/50 tests passed, 100% mocked, zero DB access)
---

## Prompt

208-verify-admin-portal-fixes.general.prompt

## Response snapshot

Resolved every residual finding identified by the independent PHR 208 verification (`history/prompts/general/208-verify-admin-portal-fixes.general.prompt.md`) without touching live MongoDB data or deploying:

- **Shared `showToast` & UI Component Stored-XSS Fix (`public/components/ui-components.ts`):** Replaced raw `toast.innerHTML` interpolation in `showToast` with pure DOM construction (`document.createElement` + `msgEl.textContent`), neutralizing the stored-XSS path where a user signing up with HTML metacharacters in `name` triggered `USER_LOGIN` toasts on the admin dashboard (`public/protected/admin/index.html`). Updated socket notification toasts to pass plain text (`whitespace-pre-line`), and escaped user profile modal fields, `ui-card` title/value, and `ui-spinner` text with `escapeUiHtml`.
- **Complete Referential-Integrity Delete Checks (`controllers/admin.controller.ts`):** Added `QuizAttempt`, `Material`, `ActivityTime`, and non-pending `EnrollmentRequest` (`status: { $ne: 'pending' }`) existence checks to `deleteUser` (archiving instead of hard-deleting when any reference exists) and added `Material`, `ActivityTime`, and non-pending `EnrollmentRequest` `409 Conflict` guards to `crudClasses.delete` and `crudCourses.delete`.
- **Manual Attendance Role & Target Membership Validation (`controllers/admin.controller.ts`):** Updated `manualRecordAttendance` to reject ineligible user roles (`role !== 'student' && role !== 'teacher'`), reject `batchId` without `classId`/`courseId`, and verify target existence plus student enrollment or teacher assignment whenever `classId` or `courseId` is supplied.
- **Full-Collection Fee Summary Aggregation & Atomic Voucher Upserts (`controllers/admin.controller.ts`):** Replaced loop-over-capped-`pending` math in `getPendingFees` with a full-collection `Fee.aggregate` pipeline over `{ status: { $ne: 'paid' } }` (returning accurate `totalPending`, `totalOverdue`, `overdueCount`, `unpaidCount`, `partiallyPaidCount`, `totalPendingCount`, and `truncated`). Replaced read-before-write voucher checks in `generateFeeVoucher` with atomic `$setOnInsert` upserts (`Fee.findOneAndUpdate` with `includeResultMetadata: true` for single-student and `Fee.bulkWrite` `updateOne` upserts for bulk, notifying only newly inserted students).
- **Bounded Queries & Transactional Class Roster Reconciliation (`controllers/admin.controller.ts`):** Applied `parseAdminLimit` to `crudClasses.getAll`, `crudDepartments.getAll`, `getSystemAttendance`, and `getEnrollmentRequests`. Wrapped multi-document class roster writes in `crudClasses.update` (when `hasRosterUpdate`) and `updateClassBatches` in Mongoose transactions (`startSession`/`startTransaction`/`commitTransaction` with `!committed` abort guard and post-commit notifications).
- **Focused Regression Tests & Honest Concurrency Scope (`tests/admin.portal.audit.unit.test.ts`):** Added 7 new isolated unit tests (50/50 total across 5 suites) including a `showToast` DOM test with `<img src=x onerror="alert(1)">`, `QuizAttempt`/`Material`/`ActivityTime`/enrollment-history deletion guards, attendance role/membership rejection, full-collection fee aggregation, atomic voucher upsert deduplication, list query limits, and transaction commit/abort paths. Explicitly noted that mocked tests verify handler logic only, while true simultaneous-upsert uniqueness under MongoDB concurrency still requires DBA-approved unique/partial-unique indexes on `EnrollmentRequest`, `Attendance`, and `Fee`.

## Outcome

- ✅ Impact: Closed the shared `showToast` stored-XSS vector, completed missing historical-reference checks across all delete paths, enforced manual attendance role/membership checks, fixed capped fee KPI totals, bounded remaining admin list queries, and made multi-document class roster reconciliation transactional.
- 🧪 Tests: `npm run build` (`tsc`, 0 errors) PASS; `npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` — 5/5 suites, 50/50 tests PASS (100% mocked, zero DB access).
- 📁 Files: Modified `public/components/ui-components.ts`, `controllers/admin.controller.ts`, and `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Schedule a DBA maintenance window to audit duplicates and create MongoDB unique/partial-unique indexes on `EnrollmentRequest`, `Attendance`, and `Fee`, and plan CSP `'unsafe-inline'` removal.
- 🧠 Reflection: Shared rendering utilities (`ui-components.ts`) are high-leverage XSS choke points — fixing `showToast` at the source protects every portal page at once, not just one template.

## Evaluation notes (flywheel)

- Failure modes observed: PHR 207 left `showToast` interpolating HTML, missed 4 historical models on deletion, summed capped fee rows, left two list queries unbounded, and ran multi-document roster sync outside a transaction.
- Graders run and results (PASS/FAIL): `npm run build` (PASS, 0 errors); 5 isolated mocked Jest suites (PASS, 50/50 tests); grep confirming zero HTML strings passed to `showToast(` across `public/` (PASS).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add a static lint rule flagging `innerHTML` assignments in `public/components/*.ts` so shared UI helpers stay DOM/`textContent`-safe by default.
