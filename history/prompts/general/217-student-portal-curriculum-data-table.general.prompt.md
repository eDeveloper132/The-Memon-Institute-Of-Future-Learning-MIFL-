---
id: 217
title: Display Teacher Curriculum in Student Portal Data Table
stage: general
date: 2026-12-07
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["student-portal", "teacher-portal", "curriculum", "data-table", "bugfix"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - public/protected/teacher/curriculum.html
  - controllers/student.controller.ts
  - public/protected/student/curriculum.html
  - public/protected/student/index.html
  - tests/course.batch.enrollment.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 58/58 tests)"
---

## Prompt

If teacher adds curriculum than the curriculum will be show on student portal in standard data table form

## Response snapshot

Updated the curriculum pipeline end-to-end so any curriculum added by a teacher displays immediately in standard data table form on the Student Portal:

1. **Fixed Teacher Class Curriculum Save Bug (`public/protected/teacher/curriculum.html`)**:
   - Fixed the endpoint typo where saving a Class curriculum hit `/api/teacher/classs/:id/curriculum` (`404`) instead of `/api/teacher/classes/:id/curriculum`, and synced local `allCourses`/`myClass` state after save.

2. **Enriched Student Roadmaps API (`controllers/student.controller.ts` — `getMyRoadmaps`)**:
   - Populates `teacher`/`classTeacher` names, includes `code`, `section`, `gradeLevel`, `updatedAt`, derives `enrolledBatchName` for each course and class, adds a fallback `Class.findOne` lookup when `user.currentClass` is unset on legacy student records, and strips raw `batches` student arrays so peer student IDs are never exposed.

3. **Standard Data Table on Student Curriculum Page (`public/protected/student/curriculum.html`)**:
   - Auto-loads all enrolled Class and Course curriculums immediately on page load (no forced empty state).
   - Displays a 5-card KPI strip, Course/Class filter, Section filter, live search, sortable column headers (`#`, `Course / Class`, `Section`, `Module & Description`, `Duration`), page-size selector (`10`/`25`/`50`/`All`), pagination footer, Course/Class outline banner, and a 9-column standard data table (`#`, `Course / Class`, `Section`, `Module & Description`, `Duration`, `Daily Schedule`, `Objectives`, `Resources`, `Details`) plus a **Module Detail Modal** for full breakdowns and safe resource downloads.

4. **Curriculum Data Table on Student Portal Dashboard (`public/protected/student/index.html`)**:
   - Added a **My Curriculum** standard data table section right on the main Student Portal dashboard with search, Course/Class filter, live module count, and a `Full Table ->` link to `/protected/student/curriculum.html`.

5. **Verification**:
   - Added an isolated mocked unit test for `getMyRoadmaps` in `tests/course.batch.enrollment.unit.test.ts`.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `58/58` tests); 0 inline HTML `on*=` attributes in both student HTML pages.

## Outcome

- ✅ Impact: Teachers can reliably publish both Course and Class curriculums, and students immediately see them in a searchable, filterable, sortable standard data table on both `/protected/student/index.html` and `/protected/student/curriculum.html`.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (58/58 tests).
- 📁 Files: `public/protected/teacher/curriculum.html`, `controllers/student.controller.ts`, `public/protected/student/curriculum.html`, `public/protected/student/index.html`, `tests/course.batch.enrollment.unit.test.ts`.
- 🔁 Next prompts: Optional live preview test in a non-production environment or user confirmation to commit/deploy.
- 🧠 Reflection: Inspecting the teacher save flow alongside the student view uncovered the latent `/api/teacher/classs/:id/curriculum` 404 bug that would have prevented class curriculums from ever reaching students.

## Evaluation notes (flywheel)

- Failure modes observed: Teacher Class curriculum save previously formed `/api/teacher/classs/...` via `${activeEntity.type}s`; fixed via explicit `activeEntity.type === 'class' ? 'classes' : 'courses'` mapping.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 58/58), CSP inline `on*=` scan on student HTML pages (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add a real-time socket or in-app notification to enrolled students when a teacher deploys a curriculum update.
