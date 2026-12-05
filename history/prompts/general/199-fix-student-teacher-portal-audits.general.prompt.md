---
id: 199
title: Fix Student and Teacher Portal Audit Issues
stage: general
date: 2026-12-05
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: ["security", "student-portal", "teacher-portal", "audit-remediation", "xss", "authorization"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - index.ts
  - routes/student.routes.ts
  - controllers/student.controller.ts
  - controllers/teacher.controller.ts
  - schemas/models/assignment.model.ts
  - schemas/types/assignment.type.ts
  - schemas/models/attendance.model.ts
  - schemas/types/attendance.type.ts
  - public/protected/student/assignments.html
  - public/protected/student/quizzes.html
  - public/protected/student/notices.html
  - public/protected/student/curriculum.html
  - public/protected/student/vouchers.html
  - public/protected/student/registration-attendance.html
  - public/protected/student/results.html
  - public/protected/student/course-files.html
  - public/protected/student/index.html
  - public/protected/teacher/index.html
  - public/protected/teacher/attendance.html
  - public/protected/teacher/assignments.html
  - public/protected/teacher/results.html
  - public/protected/teacher/student-view.html
  - public/protected/teacher/notices.html
  - public/protected/teacher/curriculum.html
  - public/protected/teacher/reviews.html
  - public/protected/staff/index.html
  - tests/portal.audit.unit.test.ts
tests:
  - "npm run build (tsc — 0 errors)"
  - "node --experimental-vm-modules node_modules/jest/bin/jest.js tests/email.system.unit.test.js tests/portal.audit.unit.test.js (16/16 passed, 100% mocked, zero DB access)"
---

## Prompt

Analyze this: 197-audit-student-portal.general.prompt and 198-audit-teacher-portal.explainer.prompt. Fix all issues by making tasks list and checks list.

## Response snapshot

Created a master Tasks List and 21-item Acceptance Checks List artifact (`student_teacher_portal_remediation.md`) covering every P0–P3 finding from PHR 197 (`reports/student-portal-audit.md`, S1–S10) and PHR 198 (`reports/teacher-portal-audit.md`, T1–T11), and implemented all fixes across backend routes, controllers, schemas, and all 18 Student/Teacher/Staff protected HTML views while keeping 100% backward compatibility with live production MongoDB data and Vercel deployment. Verified strict TypeScript build (`npm run build` — 0 errors), zero inline `onclick` CSP violations, and 16/16 passing isolated mocked unit tests (`tests/email.system.unit.test.js` + `tests/portal.audit.unit.test.js`).

## Outcome

- ✅ Impact: Closed all 21 audit acceptance checks (S1–S10 and T1–T11) including server-side `/protected/**` auth/role guards, quiz answer stripping, strict assignment submission allowlisting & real Sanity uploads, DB-backed class notice scoping, teacher resource ownership (`authorizeTeacherTarget`), batch attendance persistence without fake 100% stats, non-destructive assignment archiving, grade bounds validation, XSS escaping & URL sanitization across 18 portal views, mobile roadmap selector, receipt printing, and CSV export.
- 🧪 Tests: `npm run build` (`tsc`) passed with 0 errors; strictly isolated mocked Jest suites (`tests/email.system.unit.test.js` and `tests/portal.audit.unit.test.js`) passed 16/16 tests with zero MongoDB connections.
- 📁 Files: 26 modified production files + 1 new isolated unit test file (`tests/portal.audit.unit.test.ts`).
- 🔁 Next prompts: Optional smoke test on a staging deployment or manual browser verification of Student assignment upload, Teacher batch attendance, and Teacher assignment archiving; consider documenting the `/protected/**` static-guard & non-destructive archiving strategy in an ADR.
- 🧠 Reflection: Enforcing `authorizeTeacherTarget` centrally and keeping `batch` & `isArchived` strictly optional preserved full backward compatibility with live production records while resolving authorization, data-loss, and stats-accuracy flaws cleanly.

## Evaluation notes (flywheel)

- Failure modes observed: Initial `tsc` run surfaced 3 `exactOptionalPropertyTypes` Mongoose typing errors (`buildStudentNoticeQuery` filter union and optional `undefined` properties in `Material.create`/`Quiz.create`), resolved cleanly by conditional payload keys; initial mocked unit tests required chained `.populate()` stubs matching Mongoose query chains.
- Graders run and results (PASS/FAIL): `npm run build` (`tsc`) PASS; Jest isolated mocked unit suites (2 suites, 16 tests) PASS; inline `onclick="` CSP scan across student/teacher/staff HTML PASS (0 hits).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Extract shared frontend `escapeHtml`/`safeUrl` helpers into `public/components/ui-components.js` in a future refactor to reduce per-page duplication.
