---
id: 230
title: Enforce non-empty curriculum on scheduled courses (PHR 229)
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: [curriculum, course-schedule, tag-days, validation, phr-229, teacher-portal]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - services/courseSchedule.service.ts
  - public/protected/teacher/curriculum.html
  - tests/course.batch.enrollment.unit.test.ts
tests:
  - npm run build (tsc) -> PASS (0 errors)
  - npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 67/67 tests, mocked/no live DB)
---

## Prompt

check phr 229

(User confirmation via clarifying question: "(Recommended) Require at least 1 module, and each module needs at least 1 allowed tag-day entry (e.g. Mon, Wed, or Fri for MWF)".)

## Response snapshot

- Audited PHR 229 (`history/prompts/general/229-audit-teacher-curriculum-tag-day-enforcement.general.prompt.md`) and confirmed the edge-case gap: `validateCurriculumForCourseSchedule` previously only iterated over existing modules, allowing empty `curriculumSections: []` or sections with `0` modules to pass validation on courses with `scheduleDays` (`MWF`, `TTS`, or `Daily`).
- Confirmed product rule with the user: require at least 1 module across the curriculum on scheduled courses, with each module having at least 1 allowed tag-day entry, while preserving full backward compatibility for legacy courses without `scheduleDays`.
- Updated `validateCurriculumForCourseSchedule` in `services/courseSchedule.service.ts` (lines 477–556) to count `totalModules` across sections and fail with a clear tag-day violation if `totalModules === 0` on any scheduled course (`updateCourseCurriculum` now returns HTTP `400`).
- Updated the client-side pre-save guard in `public/protected/teacher/curriculum.html` (lines 736–740) to mirror backend validation and surface an error toast when saving `0` modules on a scheduled course.
- Added isolated mocked regression tests in `tests/course.batch.enrollment.unit.test.ts` (lines 907–911, 968, 1005–1021) covering `[]`, `0`-module sections, legacy unscheduled `[]` compatibility, and controller-level `updateCourseCurriculum` HTTP `400` rejection without calling `course.save()`.
- Verified zero TypeScript build errors (`npm run build`) and 6/6 mocked Jest suites passing (67/67 tests) with zero live MongoDB interactions.

## Outcome

- ✅ Impact: Closed the PHR 229 empty-curriculum / 0-module bypass on scheduled (`MWF`/`TTS`/`Daily`) courses on both backend and teacher portal UI while keeping legacy unscheduled courses backward-compatible.
- 🧪 Tests: `npm run build` passed (0 errors); 6 isolated mocked unit test suites passed (67/67 tests, 0 live DB calls).
- 📁 Files: `services/courseSchedule.service.ts`, `public/protected/teacher/curriculum.html`, `tests/course.batch.enrollment.unit.test.ts`.
- 🔁 Next prompts: Optional manual UI smoke test on `/protected/teacher/curriculum.html` or deploy when ready.
- 🧠 Reflection: Validating container emptiness alongside per-element invariants closes an easy bypass in array-based validators without breaking legacy unscheduled records.

## Evaluation notes (flywheel)

- Failure modes observed: None during implementation or verification.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 67/67 tests).
- Prompt variant (if applicable): N/A
- Next experiment (smallest change to try): Consider surfacing an inline visual hint in the teacher curriculum builder whenever `totalModules === 0` on a scheduled course before clicking Deploy.
