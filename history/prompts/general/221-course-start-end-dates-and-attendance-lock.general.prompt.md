---
id: 221
title: Add Course Start/End Dates, Student Notice, and Teacher Attendance Lock
stage: general
date: 2026-12-08
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["courses", "schedule", "admin-portal", "student-portal", "teacher-attendance"]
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
  - controllers/enrollment.controller.ts
  - controllers/student.controller.ts
  - controllers/teacher.controller.ts
  - public/protected/admin/courses.html
  - public/protected/student/index.html
  - public/protected/student/curriculum.html
  - public/protected/teacher/attendance.html
  - tests/course.batch.enrollment.unit.test.ts
  - tests/admin.portal.audit.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 64/64 tests)"
---

## Prompt

The student enroll in any course and course is not started yet show that course is not started and show estimate start date to end date, and admin will has the functionality to add course start date and end date, while course not started yet so teacher will can't be able to make attendance of students unti course starts and when course end then also teacher will can't be able to make attendace of students.

## Response snapshot

Implemented full course start/end date scheduling across Admin Course Management, Student Portal views, and Teacher Attendance enforcement:

1. **Backward-Compatible Schema & Schedule Service**:
   - Added optional `startDate?: Date` and `endDate?: Date` fields to `schemas/types/course.type.ts` and `schemas/models/course.model.ts` (preserving full compatibility with existing live production courses without dates).
   - Created `services/courseSchedule.service.ts` with timezone-safe UTC calendar-day helpers (`parseCourseScheduleDates`, `evaluateCourseSchedule`, `isAttendanceDateAllowedForCourse`).

2. **Admin Course Start/End Date Management**:
   - Updated `controllers/admin.controller.ts` (`crudCourses.create` and `crudCourses.update`) to validate `startDate`/`endDate` (rejecting invalid dates or `endDate < startDate` with `400`, supporting clean `$unset` when cleared).
   - Updated `public/protected/admin/courses.html` to include Start Date and End Date inputs in the Add/Edit Course modal (with live `min` sync) and display schedule status badges (`Not Started`, `Active`, `Ended`, or `No start/end dates set`) with the date range on each course card.

3. **Student Portal Upcoming Course Notice & Schedule Display**:
   - Updated `controllers/enrollment.controller.ts` (`getAvailableOpportunities`) and `controllers/student.controller.ts` (`getMyRoadmaps`) to return `startDate`, `endDate`, and `courseScheduleStatus`.
   - Updated `public/protected/student/index.html` with a top **Enrolled Courses Not Started Yet** banner and per-course schedule banners showing **Course Not Started Yet** and **Estimated Schedule: `<startDate>` to `<endDate>`** (plus **Course Ended** and active schedule labels).
   - Updated `public/protected/student/curriculum.html` to show schedule status badges in the Course Outline Banner.

4. **Teacher Attendance Locking Before Start & After End**:
   - Updated `controllers/teacher.controller.ts` (`authorizeTeacherTarget`, `getTeacherCourses`, `getAttendanceData`, `markAttendance`) so `markAttendance` strictly rejects course attendance with `400` (`COURSE_NOT_STARTED`, `COURSE_ENDED`, or `DATE_OUT_OF_RANGE`) before `startDate`, after `endDate`, or for dates outside `[startDate, endDate]`, while `getAttendanceData` returns `attendanceLock`.
   - Updated `public/protected/teacher/attendance.html` to display a clear lock banner, disable all student status dropdowns, and disable the **Save Attendance** button whenever a course has not started yet or has ended.

5. **Verification**:
   - Added isolated unit tests in `tests/course.batch.enrollment.unit.test.ts` and `tests/admin.portal.audit.unit.test.ts`.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `64/64` tests); 0 inline HTML `on*=` attributes across all 4 modified HTML files.

## Outcome

- ✅ Impact: Admins can configure course start/end dates, students enrolled in upcoming courses immediately see that the course has not started along with its estimated start-to-end date range, and teachers are blocked both in UI and API from marking course attendance before the start date or after the end date.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (64/64 tests).
- 📁 Files: `schemas/types/course.type.ts`, `schemas/models/course.model.ts`, `services/courseSchedule.service.ts`, `controllers/admin.controller.ts`, `controllers/enrollment.controller.ts`, `controllers/student.controller.ts`, `controllers/teacher.controller.ts`, `public/protected/admin/courses.html`, `public/protected/student/index.html`, `public/protected/student/curriculum.html`, `public/protected/teacher/attendance.html`, `tests/course.batch.enrollment.unit.test.ts`, `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Optional end-to-end verification in a non-production environment or user confirmation to commit/deploy.
- 🧠 Reflection: Enforcing both current-day (`now`) and selected-attendance-date checks inside a single UTC calendar-day service guarantees teachers cannot bypass the start/end lock by changing the date picker, while keeping legacy unscheduled courses fully functional.

## Evaluation notes (flywheel)

- Failure modes observed: Initial `markAttendance` active-path unit test returned `500` in mock environment because `NotificationService.broadcast` was omitted from `tests/course.batch.enrollment.unit.test.ts`; added mock and all 64 tests passed.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 64/64), CSP inline `on*=` scan across 4 modified HTML pages (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Optionally add course start/end date display to `/protected/admin/students.html` course pills if admins want schedule visibility in the student directory too.
