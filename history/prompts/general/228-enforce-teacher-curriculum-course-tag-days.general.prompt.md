---
id: 228
title: Require Teacher Curriculum to Follow Course Tag Days
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["teacher-portal", "curriculum", "course-schedule", "schedule-days", "validation"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - services/courseSchedule.service.ts
  - controllers/teacher.controller.ts
  - public/protected/teacher/curriculum.html
  - tests/course.batch.enrollment.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 67/67 tests)"
---

## Prompt

Teacher will required to add curriculum according to course tag days.

## Response snapshot

Enforced course tag-day alignment (`MWF`, `TTS`, `Daily`) end-to-end when teachers author and deploy course curricula:

1. **Curriculum Tag-Day Validator (`services/courseSchedule.service.ts`)**:
   - Exported `getAllowedDayNamesForSchedule` and `validateCurriculumForCourseSchedule`.
   - When a course has `scheduleDays` configured (`MWF`, `TTS`, or `Daily`), requires every module to include at least one `daySchedules` entry on an allowed tag day (`MWF` -> Monday/Wednesday/Friday; `TTS` -> Tuesday/Thursday/Saturday; `Daily` -> Monday–Sunday), validates that optional `date` fields match both the course's tag days and the selected `dayOfWeek`, and validates `date` falls within `[startDate, endDate]` when set. Legacy courses without `scheduleDays` remain backward-compatible.

2. **Server-Side Enforcement (`controllers/teacher.controller.ts` — `updateCourseCurriculum`)**:
   - Runs `validateCurriculumForCourseSchedule(course, curriculumSections)` before saving and returns `400` with `{ message, violations }` if any module or day entry violates the course's tag days or schedule window.

3. **Teacher Curriculum Studio UI (`public/protected/teacher/curriculum.html`)**:
   - Displays `[MWF]` / `[TTS]` / `[Daily]` tags in the course dropdown and a prominent **Course Tag Days** banner at the top of the editor showing required days and start/end bounds.
   - Constrains the `.day-dow` dropdown to only the course's allowed tag days (flagging any legacy off-schedule day in red), pre-seeds new modules with the first allowed tag day, cycles `+ Add Day` through allowed tag days, constrains date inputs with `min`/`max`, auto-syncs `dayOfWeek` when a valid date is selected (warning on off-schedule dates), and runs pre-save client validation matching the backend rules.

4. **Verification**:
   - Added isolated unit tests in `tests/course.batch.enrollment.unit.test.ts` testing `validateCurriculumForCourseSchedule` and `updateCourseCurriculum`.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `67/67` tests); 0 inline HTML `on*=` attributes in `public/protected/teacher/curriculum.html`.

## Outcome

- ✅ Impact: Teachers are guided in Curriculum Studio and strictly required by the API to add daily curriculum schedules matching each course's configured tag days (`MWF`, `TTS`, or `Daily`) and start/end dates.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (67/67 tests).
- 📁 Files: `services/courseSchedule.service.ts`, `controllers/teacher.controller.ts`, `public/protected/teacher/curriculum.html`, `tests/course.batch.enrollment.unit.test.ts`.
- 🔁 Next prompts: Ready for user review or explicit commit/deploy instruction.
- 🧠 Reflection: Enforcing tag days in both the UI selector/date sync and `updateCourseCurriculum` prevents mismatched day/date entries while preserving backward compatibility for legacy courses without `scheduleDays`.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript compilation and all 67 unit tests passed on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 67/67), CSP inline `on*=` scan on `public/protected/teacher/curriculum.html` (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add a one-click "Populate Full Week" button in Teacher Curriculum Studio that inserts all 3 tag-day rows (`Mon/Wed/Fri` or `Tue/Thu/Sat`) for a module at once.
