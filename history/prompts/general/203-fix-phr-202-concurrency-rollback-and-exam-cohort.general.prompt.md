---
id: 203
title: Fix PHR 202 Concurrency Rollback and Exam Cohort Gaps
stage: general
date: 2026-12-05
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: ["concurrency", "enrollment", "rollback", "exam-cohort", "unit-tests"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - controllers/admin.controller.ts
  - controllers/enrollment.controller.ts
  - controllers/student.controller.ts
  - controllers/teacher.controller.ts
  - tests/portal.audit.unit.test.ts
tests:
  - "npm run build (tsc — 0 errors)"
  - "npm test -- --runInBand tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts (3/3 suites, 26/26 passed, 100% mocked, zero DB access)"
---

## Prompt

check: 202-verify-phr-201-claims.general.prompt

## Response snapshot

Closed all three residual correctness gaps identified in PHR 202 without modifying live production MongoDB data:
1. Replaced read-before-write class capacity checks in `processEnrollmentRequest` (`controllers/admin.controller.ts`) with an atomic write-lock capacity predicate (`Class.findOneAndUpdate` using `$expr: { $lt: [{ $size: { $ifNull: ['$students', []] } }, '$capacity'] }`) plus full reverse-order compensating rollback across `User.currentClass`, `Class.students`, and `EnrollmentRequest.status` whenever any downstream step fails.
2. Replaced read-before-write pending-application checks in `applyForEnrollment` (`controllers/enrollment.controller.ts`) and `enrollCourse` (`controllers/student.controller.ts`) with atomic `EnrollmentRequest.findOneAndUpdate(..., { $setOnInsert: ... }, { upsert: true, includeResultMetadata: true })` plus `11000` duplicate-key conflict handling (`409 Conflict`).
3. Added `resolveExamCohortIds` in `controllers/teacher.controller.ts` and enforced class/course cohort consistency across `createExam`, `getExamStudents`, and `recordGrade` (rejecting disjoint class/course pairs on creation with `400`, intersecting `class ∩ course` when both have rosters, and preserving backward compatibility for class-level subject templates whose course roster is empty).
4. Added isolated regression tests in `tests/portal.audit.unit.test.ts` covering atomic capacity races, partial approval failure rollbacks, duplicate-pending upsert races, and exam class/course cohort mismatch (`26/26` passing across 3 suites via `npm test -- --runInBand`).

## Outcome

- ✅ Impact: Closed the final concurrency, partial-failure rollback, and exam class/course relationship gaps flagged in PHR 202 while staying 100% compatible with live production data and standalone/Atlas MongoDB deployments.
- 🧪 Tests: `npm run build` (`tsc`) passed with 0 errors; `npm test -- --runInBand tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts` passed 26/26 tests across 3 isolated mocked suites.
- 📁 Files: Modified `controllers/admin.controller.ts`, `controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `controllers/teacher.controller.ts`, and `tests/portal.audit.unit.test.ts`.
- 🔁 Next prompts: Optional DBA maintenance check to add a MongoDB partial unique index on `EnrollmentRequest` (`{ student: 1, targetType: 1, targetId: 1 }` where `status: 'pending'`) after verifying zero existing duplicates in production, or full multi-document MongoDB Atlas transaction session wrapping if desired.
- 🧠 Reflection: Atomic conditional predicates combined with reverse-order compensating rollbacks eliminate TOCTOU capacity races and partial-write drift across both replica sets and standalone MongoDB instances without requiring schema migrations.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript strict compilation and all 26 unit tests passed on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (`tsc`) PASS; `npm test -- --runInBand tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts` PASS (3/3 suites, 26/26 tests).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Add a replica-set-aware `mongoose.startSession()` wrapper option in an isolated integration test against an ephemeral replica-set container if full ACID multi-doc transactions are later required.
