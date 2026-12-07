---
id: 218
title: Enrich Admin Teachers Directory With Full Details
stage: general
date: 2026-12-07
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["admin-portal", "teachers", "faculty", "curriculum", "attendance", "ui"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - controllers/admin.controller.ts
  - public/protected/admin/teachers.html
  - tests/admin.portal.audit.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 59/59 tests)"
---

## Prompt

update this page also: /protected/admin/teachers.html

## Response snapshot

Enriched the Admin Faculty Directory (`/protected/admin/teachers.html`) and its backing API (`GET /api/admin/users?role=teacher&details=true`) to display comprehensive faculty details while keeping default teacher dropdown queries lightweight:

1. **Opt-In Batched Teacher Details API (`controllers/admin.controller.ts` — `getAllUsers`)**:
   - When `role === 'teacher' && details === 'true'`, runs parallel batched queries (zero N+1) to attach:
     - `assignedClasses` (name, section, gradeLevel, unique `studentCount`, `batchNames`, `curriculumModulesCount`, `curriculumLocked`),
     - `assignedCourses` (title, code, unique `studentCount`, `batchNames`, `curriculumModulesCount`, `curriculumLocked`),
     - `headedDepartments` (departments where the teacher is `headOfDepartment`),
     - `assignmentsCount`, `pendingGradingCount`, and `totalStudentsReached`,
     - `attendanceSummary` (total, present, absent, late, excused, percentage).
   - Default `GET /api/admin/users?role=teacher` without `details=true` remains lightweight for dropdown callers (`classes.html`, `courses.html`, `departments.html`, `teacher-attendance.html`).

2. **Upgraded Admin Faculty Directory UI (`public/protected/admin/teachers.html`)**:
   - Added a 5-card KPI summary strip (Total Faculty, Active / Verified, Department Heads, Teaching Courses / Classes, Pending Grading).
   - Expanded search across name, email, staff ID, phone, address, department, designation, qualifications, assigned classes, and courses/batches, plus Department and Teaching Load filters and live result count.
   - Upgraded the table to 7 columns: **Teacher & Contact**, **Department & Role** (with HOD & qualification preview), **Assigned Classes**, **Courses & Batches** (with student/batch/curriculum module counts), **Workload & Attendance**, **Status**, and **Actions**.
   - Added a **View Full Details Modal** (`viewTeacherModal`) displaying professional & contact info, qualifications, HOD departments, assigned classes & courses with curriculum module/lock status, workload & grading metrics, staff attendance breakdown, and emergency contact, plus quick links to Oversight Dashboard and Edit Profile.
   - Expanded Add & Edit Teacher modals with Department dropdown (loaded from `/api/admin/departments`), `staffId`, `designation`, `joiningDate`, `dateOfBirth`, `gender`, `bloodGroup`, comma-separated `qualification`, and `isEmailVerified`, omitting blank optional fields on submit.

3. **Verification**:
   - Added isolated mocked unit test in `tests/admin.portal.audit.unit.test.ts` verifying both lightweight default and `details=true` batched teacher enrichment.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `59/59` tests); 0 inline HTML `on*=` attributes in `public/protected/admin/teachers.html`.

## Outcome

- ✅ Impact: Admins can inspect complete faculty profiles—including department/HOD roles, qualifications, assigned classes, assigned courses & batches, curriculum module status, pending grading workload, and staff attendance—directly from `/protected/admin/teachers.html`.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (59/59 tests).
- 📁 Files: `controllers/admin.controller.ts`, `public/protected/admin/teachers.html`, `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Optional enrichment of `/protected/admin/parents.html` for parity or user confirmation to commit/deploy.
- 🧠 Reflection: Mirroring the opt-in `?details=true` batched aggregation architecture used for students gives both directories instant full-profile visibility with zero N+1 queries and zero impact on dropdown callers.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript build and all 59 unit tests passed on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 59/59), CSP inline `on*=` scan on `public/protected/admin/teachers.html` (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add server-side pagination or CSV export to both Student and Faculty directories if rosters grow beyond 250 active records.
