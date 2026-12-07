---
id: 215
title: Require Course Batch Selection and Auto-Batch Admin Approval
stage: general
date: 2026-12-07
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["student-portal", "admin-portal", "enrollment", "course-batch", "validation"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - controllers/enrollment.controller.ts
  - controllers/student.controller.ts
  - controllers/admin.controller.ts
  - public/protected/student/index.html
  - public/protected/admin/enrollment-requests.html
  - tests/course.batch.enrollment.unit.test.ts
  - tests/portal.audit.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 56/56 tests)"
---

## Prompt

Prompt 1:
update this page also that the specified batch hitted by the student to enroll than when admin approve the student will automatically enroll in that course batch that he requested only course selection will not be allowed, student must be required to apply specified batch of course:
/protected/admin/enrollment-requests.html

Prompt 2:
In student portal if course batch not found than apply button will be disabled

## Response snapshot

Enforced mandatory course-batch selection across student enrollment, admin approval, and both portal UIs:

1. **Strict Backend Course-Batch Requirement**:
   - `controllers/enrollment.controller.ts` (`applyForEnrollment`): Rejects `Course` applications with `400` if the course has zero batches, if `batchId` is omitted/empty, or if `batchId` does not belong to `target.batches`.
   - `controllers/student.controller.ts` (`enrollCourse`): Enforces the same strict requirement (`400` when the course has no batches or `batchId` is missing/invalid/foreign).
   - `controllers/admin.controller.ts` (`processEnrollmentRequest`): For `Course` approvals (`status === 'approved'`), resolves `effectiveBatchId = existingRequest.batchId || req.body?.batchId` (allowing legacy pre-existing production pending requests without `batchId` to be approved only when admin supplies a valid `batchId`), returns `400` if no batch is specified, returns `409` if the requested batch was deleted, and atomically enrolls the student into both `Course.enrolledStudents` and `Course.batches.$[b].students` via `Course.findOneAndUpdate` with `arrayFilters`.

2. **Student Portal UI (`public/protected/student/index.html`)**:
   - Courses with zero batches display `"No batches available for this course yet."` and render a disabled Apply button (`disabled`, muted styling, `cursor-not-allowed`).
   - Courses with multiple batches start with Apply disabled until a batch is selected (toggled via delegated `change` listener); single-batch courses auto-select the batch and enable Apply.
   - Click handler ignores disabled buttons and blocks course submission without a selected `batchId`.

3. **Admin Enrollment Requests UI (`public/protected/admin/enrollment-requests.html`)**:
   - Added dedicated **Requested Batch** column showing the student's requested batch pill (or a red `(Missing)` badge with Approve disabled if that batch was deleted).
   - For legacy pending Course requests lacking `batchId`, renders an inline batch selector (`data-legacy-batch-select`) so admins can assign a valid batch on approval, or shows `"No batches available"` with Approve disabled if the course has 0 batches.
   - Approval confirmation explicitly displays the student, course, and target batch for automatic enrollment.

4. **Verification**:
   - `npm run build` (`tsc`) passed with 0 errors.
   - All 6 strictly isolated mocked Jest test suites passed (`6/6` suites, `56/56` tests; zero live MongoDB connections).
   - Verified zero inline HTML `on*=` event handler attributes in both modified HTML pages.

## Outcome

- ✅ Impact: Course-only enrollment is disallowed end-to-end; students must pick a valid course batch (with Apply disabled when no batch exists), and admin approval on `/protected/admin/enrollment-requests.html` automatically enrolls the student into their requested course batch while preserving backward compatibility for legacy pending requests.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked unit test suites PASS (56/56 tests).
- 📁 Files: `controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `controllers/admin.controller.ts`, `public/protected/student/index.html`, `public/protected/admin/enrollment-requests.html`, `tests/course.batch.enrollment.unit.test.ts`, `tests/portal.audit.unit.test.ts`.
- 🔁 Next prompts: Optional browser E2E check in staging/local preview against a non-production DB, or user confirmation to commit/deploy.
- 🧠 Reflection: Enforcing the invariant simultaneously in student UI, both enrollment APIs, admin approval API, and admin UI prevents course-only bypasses while still letting admins resolve any legacy pre-existing pending Course requests cleanly without mutating live production records.

## Evaluation notes (flywheel)

- Failure modes observed: Initial `Course.findOneAndUpdate` filter literal in `controllers/admin.controller.ts` triggered strict Mongoose `TS2769` overload mismatch; resolved by typing `courseBatchFilter` and `courseBatchUpdate` as `Record<string, unknown>` with an explicit `targetBatchId` guard.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest unit test suites (PASS — 56/56), CSP inline `on*=` handler scan on modified HTML pages (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add an isolated unit test explicitly verifying admin legacy-request approval via `req.body.batchId` override on a batchless historical `EnrollmentRequest`.
