---
id: 236
title: Remediate PHR 235 overall grading system findings
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: grading-system
branch: main
user: DELL
command: general
labels: [grading, exams, quizzes, results, teacher-portal, student-portal, parent-portal, phr-235]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - services/grading.service.ts
  - schemas/types/exam.type.ts
  - schemas/models/exam.model.ts
  - schemas/types/quiz.type.ts
  - schemas/models/quiz.model.ts
  - controllers/teacher.controller.ts
  - controllers/student.controller.ts
  - controllers/parent.controller.ts
  - public/protected/teacher/results.html
  - public/protected/student/results.html
  - public/protected/parent/results.html
  - tests/grading.system.unit.test.ts
  - tests/portal.audit.unit.test.ts
tests:
  - npm run build (tsc) -> PASS (0 errors)
  - npm test -- --runInBand tests/grading.system.unit.test.ts tests/stopwatch.activity.unit.test.ts tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (8/8 suites, 79/79 tests, mocked/no live DB)
---

## Prompt

check phr 235

(User confirmations via clarifying questions:
- Letter-grade scale: "(Recommended) 90/80/70/60 scale (A >= 90%, B >= 80%, C >= 70%, D >= 60%, F < 60%) — matches grading.service.ts & Student Portal"
- Scope: "(Recommended) Core Grading Fixes + Weighted Course Final Grade Summary + Teacher Create-Exam Modal (save Teacher Quiz Authoring UI for a separate task)"
- Quiz cohort scoping: "(Recommended) Persist optional class & batch on Quiz and enforce cohort visibility/attempts when set (legacy quizzes stay course-wide)")

## Response snapshot

- Audited PHR 235 (`history/prompts/general/235-audit-overall-grading-system.general.prompt.md`) and verified all findings across schemas, controllers, services, and teacher/student/parent results pages — plus caught two additional live defects (`parent/results.html` calling undefined `fetchResults()` which redirected parents to login, and `student/results.html` reading `r.comments` instead of `r.feedback`).
- **Exam Creation & Schema Alignment (`schemas/models/exam.model.ts`, `schemas/types/exam.type.ts`, `controllers/teacher.controller.ts`):** Added optional `passingMarks` and safe defaults/bounds on `Exam` schema, updated `createExam` to validate and persist `type`, `weightage`, `passingMarks`, and optional `description`, and updated `recordGrade` to compute and send the canonical `letterGrade` in student & parent notifications.
- **Quiz Cohort Scoping (`schemas/models/quiz.model.ts`, `schemas/types/quiz.type.ts`, `controllers/teacher.controller.ts`, `controllers/student.controller.ts`):** Added optional `class` and `batch` fields to `Quiz`, persisted them in `createQuiz` with full input validation, and enforced `isStudentEligibleForQuiz` across both `getAvailableQuizzes` and `attemptQuiz` while keeping legacy un-scoped quizzes course-wide.
- **Unified 90/80/70/60 Scale & Weighted Course Final Grades (`services/grading.service.ts`, `controllers/student.controller.ts`, `controllers/parent.controller.ts`):** Added `enrichGradeRecords` and `computeCourseWeightedSummaries` to compute weighted (or unweighted legacy fallback) course final percentages, canonical letter grades, weightage covered, and pass/fail counts, returned alongside `results` from both `/api/student/results` and `/api/parent/results`.
- **Portal UIs (`public/protected/teacher/results.html`, `public/protected/student/results.html`, `public/protected/parent/results.html`):** Added the Teacher Create-Exam modal and type/weightage/passingMarks columns + CSV export; added Weighted Course Final Grade summaries and fixed `r.feedback || r.comments` on Student Results; fixed the `fetchResults()` crash, unified the 90/80/70/60 scale, added Weighted Course Final Grade summaries, and escaped all rendered HTML on Parent Results.
- **Automated Mocked Tests (`tests/grading.system.unit.test.ts`, `tests/portal.audit.unit.test.ts`):** Added 6 isolated mocked unit tests (including offline `new Exam(payload).validateSync()` verification) and aligned the existing `attemptQuiz` mock in `portal.audit.unit.test.ts`. Verified `npm run build` (0 errors) and 8/8 mocked Jest suites (79/79 tests, 0 live DB calls).

## Outcome

- ✅ Impact: Restored broken exam creation, enforced optional quiz class/batch cohorts end-to-end, unified the 90/80/70/60 grading scale with weighted course final grades across student & parent portals, fixed the parent results page crash and student feedback display, and added teacher exam authoring UI.
- 🧪 Tests: `npm run build` passed (0 errors); 8 isolated mocked Jest suites passed (79/79 tests, 0 live DB calls).
- 📁 Files: Updated grading service, exam & quiz schemas/types, teacher/student/parent controllers, teacher/student/parent results pages, and isolated unit tests.
- 🔁 Next prompts: Optional Teacher Quiz Authoring UI in a dedicated task, or commit/deploy when requested.
- 🧠 Reflection: Testing controller payloads directly against Mongoose's offline `validateSync()` catches schema/controller drift without ever connecting to a live database.

## Evaluation notes (flywheel)

- Failure modes observed: Initial `tsc` caught implicit-`any` callback params in `attemptQuiz` and strict mock typing in the new test; existing `portal.audit.unit.test.ts` mocked `Course.exists` instead of `Course.findById` for `attemptQuiz` — all resolved cleanly.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 8 isolated mocked Jest suites (PASS — 79/79 tests).
- Prompt variant (if applicable): N/A
- Next experiment (smallest change to try): Build a dedicated Teacher Quiz Authoring page (`/protected/teacher/quizzes.html`) wired to `POST /api/teacher/quizzes` and `GET /api/teacher/quizzes`.
