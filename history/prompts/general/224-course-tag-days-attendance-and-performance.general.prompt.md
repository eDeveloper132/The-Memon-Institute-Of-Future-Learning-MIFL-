---
id: 224
title: Add Course Tag Days (MWF/TTS/Daily) for Attendance and Performance
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["courses", "schedule-days", "attendance", "performance", "admin-portal", "teacher-portal", "student-portal"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - schemas/types/course.type.ts
  - schemas/models/course.model.ts
  - services/courseSchedule.service.ts
  - controllers/admin.controller.ts
  - controllers/teacher.controller.ts
  - controllers/enrollment.controller.ts
  - controllers/student.controller.ts
  - public/protected/admin/courses.html
  - public/protected/teacher/attendance.html
  - public/protected/student/index.html
  - public/protected/student/registration-attendance.html
  - tests/course.batch.enrollment.unit.test.ts
  - tests/admin.portal.audit.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 65/65 tests)"
---

## Prompt

Admin can able to select course tag days like the course will be on TTS, MWF, or Daily. So system will keep attendance data according to this and making performance records according to this.

## Response snapshot

Implemented course schedule tag days (`MWF`, `TTS`, `Daily`) across Admin Course Management, Teacher Attendance & Stats, and Student Portal attendance performance:

1. **Backward-Compatible Schema & Schedule Performance Engine**:
   - Added optional `scheduleDays?: 'MWF' | 'TTS' | 'Daily'` to `schemas/types/course.type.ts` and `schemas/models/course.model.ts` (preserving full compatibility with legacy courses without tag days).
   - Extended `services/courseSchedule.service.ts` with `parseCourseScheduleDays`, `isDateOnCourseScheduleDay`, `countScheduledCourseSessions`, `classifyAttendanceStanding`, and `computeCourseAttendancePerformance`, and updated `isAttendanceDateAllowedForCourse` to reject non-scheduled days (`code: 'NON_SCHEDULED_DAY'`).

2. **Admin Course Tag Days Selection (`controllers/admin.controller.ts`, `public/protected/admin/courses.html`)**:
   - Validated and persisted `scheduleDays` (`MWF`, `TTS`, `Daily`, or `$unset` when cleared) in `crudCourses.create` and `crudCourses.update` (`400` on invalid value).
   - Added a **Course Tag Days (Schedule)** dropdown (`MWF (Mon, Wed, Fri)`, `TTS (Tue, Thu, Sat)`, `Daily (Every Day)`, or `Not Set`) to the Create/Edit Course modal and displayed the tag badge on every course card.

3. **Teacher Attendance Enforcement & Schedule-Aligned Performance Stats (`controllers/teacher.controller.ts`, `public/protected/teacher/attendance.html`)**:
   - `markAttendance` rejects attendance on non-scheduled days with `400` (`code: 'NON_SCHEDULED_DAY'`), and `getAttendanceData` exposes `scheduleDays` and `scheduleDaysLabel` in `attendanceLock`.
   - `getAttendanceStats` computes course attendance performance strictly from scheduled tag days and active course dates via `computeCourseAttendancePerformance`, returning `scheduleDays`, `scheduleDaysLabel`, `expectedScheduledSessions`, `conductedScheduledSessions`, and per-student `standing` (`Excellent`, `Good`, `At Risk`, `No Records`).
   - Updated `public/protected/teacher/attendance.html` to show tag days on course options & schedule banners, lock attendance controls on off-schedule days, and display per-student performance standings.

4. **Student Portal Tag Days & Course Attendance Performance (`controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `public/protected/student/index.html`, `public/protected/student/registration-attendance.html`)**:
   - Exposed `scheduleDays` / `scheduleDaysLabel` in `getAvailableOpportunities` and `getMyRoadmaps`, and added `coursePerformance` breakdown to `getMyAttendance`.
   - Displayed tag-day pills on course cards in `student/index.html` and added a **Course Attendance Performance** table on `student/registration-attendance.html` showing each enrolled course's tag days, elapsed scheduled sessions, present/marked counts, percentage, and standing.

5. **Verification**:
   - Added isolated unit tests in `tests/course.batch.enrollment.unit.test.ts` and `tests/admin.portal.audit.unit.test.ts`.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `65/65` tests); 0 inline HTML `on*=` attributes across all modified HTML pages.

## Outcome

- ✅ Impact: Admins can assign `MWF`, `TTS`, or `Daily` course tag days; teacher attendance is strictly gated to scheduled days, and both teacher and student attendance performance metrics are computed strictly against scheduled tag days and active course dates.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (65/65 tests).
- 📁 Files: `schemas/types/course.type.ts`, `schemas/models/course.model.ts`, `services/courseSchedule.service.ts`, `controllers/admin.controller.ts`, `controllers/teacher.controller.ts`, `controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `public/protected/admin/courses.html`, `public/protected/teacher/attendance.html`, `public/protected/student/index.html`, `public/protected/student/registration-attendance.html`, `tests/course.batch.enrollment.unit.test.ts`, `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Ready for user review or explicit commit/deploy instruction.
- 🧠 Reflection: Filtering off-schedule records inside `computeCourseAttendancePerformance` ensures both live attendance marking and historical performance calculations stay consistent with the course's `MWF` / `TTS` / `Daily` tag days.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript compilation and all 65 unit tests passed on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 65/65), CSP inline `on*=` scan on 4 modified HTML pages (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Optionally add custom day-of-week multi-select if courses ever need schedules outside `MWF`, `TTS`, and `Daily`.
