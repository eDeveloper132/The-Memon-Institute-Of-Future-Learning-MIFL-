---
id: 205
title: Fix PHR 204 Role Post-Commit, Batch Capacity, and Exam Alerts
stage: general
date: 2026-12-05
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: ["role-service", "enrollment", "batch-capacity", "exam-notifications", "unit-tests"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - services/role.service.ts
  - controllers/admin.controller.ts
  - controllers/teacher.controller.ts
  - tests/portal.audit.unit.test.ts
  - tests/role.service.unit.test.ts
tests:
  - "npm run build (tsc — 0 errors)"
  - "npm test -- --runInBand tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (4/4 suites, 28/28 passed, 100% mocked, zero DB access)"
---

## Prompt

204-verify-phr-203-claims.general.prompt

## Response snapshot

Addressed the three application-level findings from PHR 204 without touching live production MongoDB data, and documented the remaining storage-level constraint honestly:
1. **RoleService post-commit safety (`services/role.service.ts`):** Moved `NotificationService.send` outside the transaction `try/catch` into a best-effort post-commit block and guarded `session.abortTransaction()` with `!committed` so a notification failure after `commitTransaction()` never aborts a committed session or triggers false enrollment rollback.
2. **Batch-aware capacity filter (`controllers/admin.controller.ts`):** Updated `Class.findOneAndUpdate`'s `$expr` capacity predicate in `processEnrollmentRequest` to check `'batches.students'` membership and compute deduplicated total members via `$setUnion` + `$reduce` over `$students` and `$batches.students`.
3. **Exam-scheduling notification cohort scoping (`controllers/teacher.controller.ts`):** Updated `createExam` notifications to use `resolveExamCohortIds({ class: auth.classDoc, course: auth.courseDoc })` so only the `class ∩ course` intersection (and their parents) are notified when both rosters are populated.
4. **Unit regression tests:** Added `tests/role.service.unit.test.ts` (post-commit notification failure vs pre-commit DB abort) and expanded `tests/portal.audit.unit.test.ts` (verifying `$setUnion`/`$reduce` batch capacity predicate and intersection-only exam notifications). All 4 mocked suites (28/28 tests) and `npm run build` (`tsc`) pass. Explicitly noted that mocked unit tests verify controller/service logic and query shapes, not live MongoDB lock contention, and that a partial unique index on `EnrollmentRequest` requires a separate DBA-approved step after checking existing production data for duplicates.

## Outcome

- ✅ Impact: Resolved post-commit role notification rollback bug, batch-roster capacity undercounting in the write predicate, and over-broad exam scheduling notifications; verified all 28 mocked unit tests and strict TypeScript build.
- 🧪 Tests: `npm run build` (`tsc`) passed with 0 errors; `npm test -- --runInBand tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` passed 28/28 tests (100% mocked, zero DB access).
- 📁 Files: Modified `services/role.service.ts`, `controllers/admin.controller.ts`, `controllers/teacher.controller.ts`, `tests/portal.audit.unit.test.ts`; added `tests/role.service.unit.test.ts`.
- 🔁 Next prompts: Audit production `EnrollmentRequest` collection for any duplicate pending rows before creating a partial unique index (`{ student: 1, targetType: 1, targetId: 1 }` with `partialFilterExpression: { status: 'pending' }`), and validate real concurrent upserts/capacity writes against an isolated MongoDB replica-set test instance.
- 🧠 Reflection: Separating post-commit side effects from transaction error handling and scoping unit-test claims strictly to what mocks actually prove keeps both the implementation and verification record rock-solid.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript build and all 28 isolated tests passed on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (`tsc`) PASS; 4 isolated mocked Jest suites PASS (28/28 tests).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Run a real concurrent-upsert + concurrent-capacity integration test against an isolated ephemeral MongoDB replica set (`TEST_MONGODB_URI`) once the partial unique index is approved.
