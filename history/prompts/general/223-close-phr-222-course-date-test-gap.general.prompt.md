---
id: 223
title: Close PHR 222 Selected-Date-After-End Test Gap
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-verification-and-fix
labels: ["course-schedule", "attendance", "unit-tests", "phr-222"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - tests/course.batch.enrollment.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 64/64 tests)"
---

## Prompt

check phr 222

## Response snapshot

Reviewed `history/prompts/general/222-analyzing-course-schedule-record.general.prompt.md` and verified its single finding against `services/courseSchedule.service.ts` and `tests/course.batch.enrollment.unit.test.ts`:

- **Confirmed Accurate:** While `services/courseSchedule.service.ts` (`isAttendanceDateAllowedForCourse`) already enforced blocking selected attendance dates after `endDate` on an active course, `tests/course.batch.enrollment.unit.test.ts` had no explicit regression test covering a selected attendance date after `endDate` while the course is active.
- **Closed Gap:** Added focused regression assertions in `tests/course.batch.enrollment.unit.test.ts` for:
  1. `isAttendanceDateAllowedForCourse(courseDates, '2026-12-31', '2026-12-15')` returning `{ allowed: false, code: 'DATE_OUT_OF_RANGE' }`.
  2. `markAttendance` rejecting a selected date after `endDate` on an active course with `400` (`code: 'DATE_OUT_OF_RANGE'`) without calling `Attendance.bulkWrite`.
- **Re-Verified Build & Tests:** `npm run build` (`tsc`) passed with 0 errors and all 6 isolated mocked Jest unit test suites passed (`6/6` suites, `64/64` tests; 0 live DB calls).

## Outcome

- ✅ Impact: Closed the sole regression test gap flagged in PHR 222 and freshly re-verified build and all 6 isolated mocked unit test suites.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (64/64 tests).
- 📁 Files: `tests/course.batch.enrollment.unit.test.ts`.
- 🔁 Next prompts: Ready for user review or explicit commit/deploy instruction.
- 🧠 Reflection: Adding both pure-service and controller-level assertions for the post-`endDate` selected date makes all four attendance boundary violations (`COURSE_NOT_STARTED`, `COURSE_ENDED`, pre-`startDate`, post-`endDate`) explicitly regression-tested.

## Evaluation notes (flywheel)

- Failure modes observed: None.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 64/64).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): None needed for course schedule validation.
