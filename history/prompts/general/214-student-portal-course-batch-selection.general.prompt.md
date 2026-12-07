---
id: 214
title: Student Portal Course Batch Selection
stage: general
date: 2026-12-07
surface: agent
model: antigravity
feature: none
branch: main
user: DELL
command: "Update student portal base route page and make possible to select course batch also and make functionality for selecting course batch like selecting course."
labels: ["student-portal", "courses", "batches", "enrollment", "admin-approval"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - schemas/models/enrollmentRequest.model.ts
  - controllers/enrollment.controller.ts
  - controllers/student.controller.ts
  - controllers/admin.controller.ts
  - public/protected/student/index.html
  - public/protected/admin/enrollment-requests.html
  - tests/course.batch.enrollment.unit.test.ts
tests:
  - npm run build (tsc — 0 errors)
  - npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (6 suites, 56/56 tests passed, 100% mocked, zero DB access)
---

## Prompt

Update student portal base route page and make possible to select course batch also and make functionality for selecting course batch like selecting course.

## Response snapshot

Implemented full end-to-end course batch selection on the student portal base route page (`/protected/student/index.html`) through the enrollment API and admin approval flow while preserving 100% backward compatibility with existing production MongoDB records:

- **Backward-Compatible Schema Extension (`schemas/models/enrollmentRequest.model.ts`):** Added optional `batchId?: ObjectId` and `batchName?: string` fields to `IEnrollmentRequest` and `enrollmentRequestSchema`.
- **Enrollment & Student API Support (`controllers/enrollment.controller.ts`, `controllers/student.controller.ts`):**
  - Updated `getAvailableOpportunities` (`GET /api/enrollment/available`) to return sanitized `availableBatches` (`{ _id, name, enrolledCount, isEnrolled }`), `enrolledBatchId`, `enrolledBatchName`, `requestedBatchId`, and `requestedBatchName` for every course.
  - Updated `applyForEnrollment` (`POST /api/enrollment/apply`) and `enrollCourse` (`POST /api/student/courses/:courseId/enroll`) to accept optional `batchId`, validate that it is a valid ObjectId belonging to the target course's `batches` (rejecting foreign batches or `batchId` on `Class` targets with `400`), persist `batchId` + `batchName` atomically in `$setOnInsert`, and include `(Batch: <batchName>)` in admin/student/parent notifications and emails.
- **Admin Approval & Requests UI (`controllers/admin.controller.ts`, `public/protected/admin/enrollment-requests.html`):**
  - Updated `processEnrollmentRequest` to verify the requested batch still exists (`409 Conflict` if removed) and atomically enroll the student into BOTH `enrolledStudents` and `batches.$[b].students` via `Course.findOneAndUpdate(..., { arrayFilters: [{ 'b._id': request.batchId }] })`, while keeping legacy batchless course approvals unchanged.
  - Displayed a `Batch: <batchName>` badge in `public/protected/admin/enrollment-requests.html` for pending requests that include a selected course batch.
- **Student Portal Base Route Page (`public/protected/student/index.html`):**
  - Added a "Select Course Batch" selector inside each Specialized Course card that has batches (auto-selecting when only 1 batch exists; prompting when multiple batches exist), submitting `{ targetType: 'Course', targetId, batchId }` on **Apply**, and rendering `Batch: <name>` badges for pending and enrolled states (all HTML-escaped with zero inline `on*=` handlers).
- **Verification:** Added isolated mocked unit test suite `tests/course.batch.enrollment.unit.test.ts` (3 tests); `npm run build` (`tsc`) passed with 0 errors and all 6 isolated mocked Jest suites (`56/56` tests) passed without touching live MongoDB.

## Outcome

- ✅ Impact: Students can now select their preferred course batch directly from the student portal dashboard when applying for a course, admins see the selected batch in pending requests, and approval atomically enrolls the student into both the course and the chosen batch.
- 🧪 Tests: `npm run build` (`tsc`, 0 errors) PASS; `npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` — 6/6 suites, 56/56 tests PASS (100% mocked, zero DB access).
- 📁 Files: Modified `schemas/models/enrollmentRequest.model.ts`, `controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `controllers/admin.controller.ts`, `public/protected/student/index.html`, and `public/protected/admin/enrollment-requests.html`; created `tests/course.batch.enrollment.unit.test.ts`.
- 🔁 Next prompts: Consider adding optional per-batch seat capacity limits on `Course.batches` or allowing already-enrolled students without a batch to request a batch assignment.
- 🧠 Reflection: Wiring batch selection across all four layers (schema -> enrollment API -> admin approval -> student & admin UIs) guarantees students' chosen batches actually land in `Course.batches.$.students` instead of remaining UI-only metadata.

## Evaluation notes (flywheel)

- Failure modes observed: None in TypeScript compilation or Jest suites (all 56 tests passed on first run).
- Graders run and results (PASS/FAIL): `npm run build` (PASS, 0 errors); 6 isolated mocked Jest suites (PASS, 56/56 tests).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add an optional `capacity` field to `Course.batches` if batches later need independent seat caps.
