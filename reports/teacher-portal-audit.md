# Teacher Portal Audit

**Date:** 2026-12-05  
**Scope:** Teacher dashboard and all teacher pages under `public/protected/teacher/`, the staff resource hub, teacher routes/controllers, and related class/course, attendance, assignment, exam/grade, quiz, material, activity, notice, and student-summary models.  
**Method:** Static source review. No production data was queried or changed; no test suite was run.

## Executive Assessment

**Verdict: The teacher portal has strong functional breadth, but it is not consistently safe or accurate enough to call “all great.”** Teachers have pages for classes, curriculum, attendance, assignments/submissions, quizzes, exams/results, student summaries, materials, notices, messages, and activity timers. Teacher routes require authentication and a teacher/admin role, and some writes correctly verify the teacher owns the resource.

The most important gap is that a role check is not the same as resource authorization. Several teacher APIs let any authenticated teacher query or mutate attendance, create academic resources against another teacher's class/course, or grade another teacher's submission. There are also incorrect dashboard figures, batch attendance that cannot be represented consistently, destructive assignment deletion, and screens that are placeholders or report no real data.

### Highest-priority findings

1. **Attendance read/write routes do not consistently verify the teacher owns the selected class/course or that students belong to it.**
2. **Assignment grading does not check the submission's assignment owner.**
3. **Assignment/material/quiz/notice creation can target resources outside the teacher's assignment.**
4. **Batch attendance uses a batch filter that the attendance model does not store, producing misleading stats.**
5. **Dashboard grading/feedback metrics and the reviews page are placeholder or incorrectly scoped.**
6. **Deleting an assignment deletes all associated submissions and grades.**

## Portal Inventory

| Area | Page | Primary APIs |
|---|---|---|
| Dashboard | [index.html](../public/protected/teacher/index.html) | `/api/teacher/stats`, `/classes`, `/api/notifications` |
| Attendance | [attendance.html](../public/protected/teacher/attendance.html) | `/api/teacher/attendance`, `/attendance/stats`, `/classes`, `/courses` |
| Assignments | [assignments.html](../public/protected/teacher/assignments.html) | `/api/teacher/assignments`, submissions, grading |
| Curriculum | [curriculum.html](../public/protected/teacher/curriculum.html) | `/api/teacher/courses`, `/classes`, curriculum updates, materials upload |
| Exams/results | [results.html](../public/protected/teacher/results.html) | `/api/teacher/results`, exams, exam students, grades |
| Student progress | [student-view.html](../public/protected/teacher/student-view.html) | `/api/teacher/students/:studentId/summary` |
| Resource distribution | [staff/index.html](../public/protected/staff/index.html) | `/api/teacher/materials*`, classes, courses |
| Notices | [notices.html](../public/protected/teacher/notices.html) | `/api/teacher/notices`, classes |
| Student reviews | [reviews.html](../public/protected/teacher/reviews.html) | `/api/teacher/results` (currently used as a fallback) |
| Activity timer | [stopwatch.html](../public/protected/teacher/stopwatch.html) | `/api/teacher/activities`, attendance data |
| Messaging | Shared messaging page | `/api/teacher/messages`, conversations, `/api/chat/*` |

Teacher API access is protected by `authenticate` and `authorize('teacher', 'admin')` at router level: [teacher.routes.ts](../routes/teacher.routes.ts#L38). This confirms role-level gating, but individual route handlers still need resource-level authorization.

## Findings

### P1 — Attendance APIs lack resource ownership and roster checks

The attendance read/stats handlers load the supplied `classId` or `courseId` without confirming it is assigned to the current teacher. The write handler accepts caller-provided class/course IDs and student IDs, then performs upserts. It does not confirm that the teacher owns the target, that each student is in the target class/batch/course, or that the status/date are valid. The UI lists teacher's own targets, but a client can call the API with different IDs.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L406), [teacher.controller.ts](../controllers/teacher.controller.ts#L450), [teacher.controller.ts](../controllers/teacher.controller.ts#L490), [teacher.routes.ts](../routes/teacher.routes.ts#L50).

**Improvement:** Resolve and authorize the target against `req.user.id` on every read and write. Validate every student against the target roster and validate date/status fields before writing. Enforce uniqueness for one attendance record per student/date/context.

### P1 — Batch attendance stats cannot match the stored attendance model

The teacher UI selects a course batch. `getAttendanceStats` queries by `{ course, batch }`, but the attendance schema has no `batch` field. The batch student list is used for the denominator while the query returns no matching records, so students can be reported at 100% attendance when they have no matching records. `markAttendance` also stores no batch, and its update filter is course-level, so the record cannot preserve which batch session it belongs to.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L406), [teacher.controller.ts](../controllers/teacher.controller.ts#L450), [teacher.controller.ts](../controllers/teacher.controller.ts#L490), [attendance.model.ts](../schemas/models/attendance.model.ts#L4), [attendance.html](../public/protected/teacher/attendance.html#L213).

**Improvement:** Decide whether attendance is class-, course-, or batch-scoped. Persist that context (including batch when relevant), query using the same key, and return “no data” rather than a default 100% when no records exist.

### P1 — Assignment grading omits assignment-owner authorization

`gradeSubmission` loads and updates a submission directly by `submissionId` without loading its assignment or checking `assignment.teacher === req.user.id`. Any authenticated teacher can attempt to grade a submission by ID, even though the submission-list endpoint does verify assignment ownership.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L729), [teacher.controller.ts](../controllers/teacher.controller.ts#L712).

**Improvement:** Load the submission and its assignment, authorize the assigned teacher (or explicit admin), validate grade range against `maxPoints`, then update. Use the same authorization helper for submission listing and grading.

### P1 — Content creation can target classes/courses not assigned to the teacher

`createAssignment`, `uploadMaterial`, and `createQuiz` accept caller-supplied course/class/batch IDs without checking the teacher owns those offerings. They also call `resolveTargetStudents`, which reads the target lists and sends notifications. `createNotice` checks audience categories but does not confirm that `targetClass` belongs to the teacher. This allows creation or distribution to unrelated cohorts through direct API calls.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L604), [teacher.controller.ts](../controllers/teacher.controller.ts#L812), [teacher.controller.ts](../controllers/teacher.controller.ts#L911), [teacher.controller.ts](../controllers/teacher.controller.ts#L1192).

**Improvement:** Add a shared target-authorization helper and apply it before creating or distributing each resource. Validate that the batch belongs to the selected course/class and that every recipient is currently eligible.

### P1 — Batch recipient fallback may notify the whole offering

`resolveTargetStudents` tries to select a requested batch, but when the selected batch is missing or has no students, the empty set triggers a fallback that adds students from the entire class/course and all batches. This helper is used for assignment, material, quiz, exam, and notice-related notifications.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L24), [teacher.controller.ts](../controllers/teacher.controller.ts#L38), [teacher.controller.ts](../controllers/teacher.controller.ts#L56).

**Improvement:** Distinguish “no batch requested” from “batch requested but invalid/empty.” Reject the latter or return no recipients with an explicit error; never widen the target silently.

### P1 — Assignment deletion removes student work and grades

Deleting an assignment immediately calls `Submission.deleteMany({ assignment: id })`. This removes the students' submitted work and any grades/feedback stored on those submission records. The assignment UI offers delete, but there is no archive or retention flow.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L683), [assignment.model.ts](../schemas/models/assignment.model.ts#L23).

**Improvement:** Prefer archiving/closing assignments. If deletion is required, block it once submissions exist or require a deliberate, audited action with an explicit retention policy.

### P1 — Teacher student-summary eligibility is incomplete and its assignment query is wrong

The summary authorization builds allowed students from `Class.students` and `Course.batches[].students`, but does not include class batch students or `Course.enrolledStudents`. A teacher with legitimate course-enrolled students may be denied access. The handler also queries `Assignment.find({ student: studentId })`, although the assignment model has no `student` field; this query cannot provide that student's assignments.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L333), [assignment.model.ts](../schemas/models/assignment.model.ts#L4), [course.model.ts](../schemas/models/course.model.ts#L42), [class.model.ts](../schemas/models/class.model.ts#L43).

**Improvement:** Resolve student access from the canonical enrollment relationships (including class/course rosters and batches). Load assignments through their class/course membership and submissions through `Submission.student`.

### P2 — Dashboard figures are inaccurate or hard-coded

- “Today's Classes” is populated from `classesCount`, which counts all classes where the user is class teacher; it is not a schedule for today.
- `totalStudents` counts only students in those classes, not students enrolled in courses taught by the teacher.
- `pendingExams` counts `Grade` documents with a missing `grade` property, but the grade schema stores `obtainedMarks` and has no `grade` field; the count is not scoped to the teacher's exams.
- `avgFeedback` is a placeholder, and the dashboard UI sets the feedback card to a hard-coded `"2"` instead of using the response.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L81), [exam.model.ts](../schemas/models/exam.model.ts#L20), [teacher/index.html](../public/protected/teacher/index.html#L76), [teacher/index.html](../public/protected/teacher/index.html#L194).

**Improvement:** Derive dashboard metrics from teacher-owned classes, courses, assignments, exams, and submissions. Rename metrics that lack schedule data or implement a real schedule. Remove placeholders until the metric has a defined source.

### P2 — Student reviews page is not connected to a reviews feature

The reviews page calls `/api/teacher/results` and expects a `{ reviews }` response, while the actual results endpoint returns `{ exams, grades }`. It then displays “No student reviews yet” rather than surfacing the response mismatch. The corresponding dashboard feedback metric is also a placeholder.

Evidence: [reviews.html](../public/protected/teacher/reviews.html#L32), [teacher.controller.ts](../controllers/teacher.controller.ts#L1120), [teacher.routes.ts](../routes/teacher.routes.ts#L56).

**Improvement:** Implement an authenticated reviews model/API with anonymous aggregation if reviews are a real feature, or remove/disable the page and feedback card until then.

### P2 — Grade APIs do not enforce mark limits consistently

The results page constrains marks in the browser, but `recordGrade` does not enforce `0 <= obtainedMarks <= exam.maxMarks` at the API boundary. `gradeSubmission` similarly lacks validation against assignment `maxPoints`. Requests made outside the UI can store invalid marks.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L729), [teacher.controller.ts](../controllers/teacher.controller.ts#L1032), [results.html](../public/protected/teacher/results.html#L160), [exam.model.ts](../schemas/models/exam.model.ts#L21).

**Improvement:** Validate numeric bounds, target student eligibility, exam/assignment existence, and update validators on the server. Return field-specific 400 errors.

### P2 — Material and curriculum inputs need target and content validation

Material creation requires a course or class but does not verify the teacher owns it; updates spread all request fields after checking current ownership. Curriculum save checks teacher assignment and lock state, which is good, but passes supplied structures directly to the document without a dedicated validation/allowlist contract. Several teacher pages interpolate stored titles, descriptions, notices, and curriculum values into `innerHTML`.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L812), [teacher.controller.ts](../controllers/teacher.controller.ts#L868), [teacher.controller.ts](../controllers/teacher.controller.ts#L216), [curriculum.html](../public/protected/teacher/curriculum.html#L330), [notices.html](../public/protected/teacher/notices.html#L228).

**Improvement:** Validate target ownership, fields, URL schemes, size/type limits, and curriculum structure at the API boundary. Render stored user-authored text safely instead of injecting raw strings into HTML.

### P2 — Activity time records trust submitted student, target, and duration

`saveActivityTime` stores the student, class/course target, and duration fields directly from the request body. It does not verify that the teacher is assigned to the target, that the student belongs to it, or that the recorded duration is plausible.

Evidence: [teacher.controller.ts](../controllers/teacher.controller.ts#L121), [activityTime.model.ts](../schemas/models/activityTime.model.ts#L4).

**Improvement:** Authorize target/student relationships and validate duration/target fields. Treat client timer values as untrusted; if activity timing is consequential, record server-side start/stop events.

### P2 — Teacher views are also served through public static middleware

As with other protected portal paths, `express.static(public)` is mounted before authenticated view routes. Teacher HTML files under `/protected/teacher/` and `/protected/staff/` can therefore be retrieved without first authenticating; the APIs remain separately guarded.

Evidence: [index.ts](../index.ts#L61).

**Improvement:** If teacher views are intended to require login, serve them through authenticated view routes or apply access control before static delivery.

### P2 — Stored content is inserted as HTML in teacher-facing views

Teacher pages construct `innerHTML` from database-backed values including assignment titles/descriptions, student names/feedback, material fields, notice content, curriculum text, and grades. Some values originate from other users, such as student submissions. Without output encoding/sanitization, this can create stored HTML/script injection in a teacher session.

Evidence: [assignments.html](../public/protected/teacher/assignments.html#L332), [student-view.html](../public/protected/teacher/student-view.html#L88), [notices.html](../public/protected/teacher/notices.html#L228), [curriculum.html](../public/protected/teacher/curriculum.html#L330).

**Improvement:** Use safe DOM APIs for text values and sanitize only explicitly supported rich text. Validate URLs before rendering links.

### P3 — Teacher page delivery and error handling are inconsistent

Some pages check `/api/auth/me` and redirect when it fails; several subordinate fetches handle network errors but not every non-2xx response. This can leave stale content or obscure authorization failures. The static-view issue above makes API guards the only consistent data boundary.

Evidence: [teacher/index.html](../public/protected/teacher/index.html#L182), [teacher/results.html](../public/protected/teacher/results.html#L95), [staff/index.html](../public/protected/staff/index.html#L127).

**Improvement:** Reuse a common teacher-page bootstrap and API error helper with explicit loading, empty, unauthorized, and retry states.

## What Is Already Good

- The portal covers a broad set of real teacher workflows and separates major work areas into focused views.
- Routes have authentication and teacher/admin role middleware.
- Curriculum updates verify teacher assignment and respect curriculum locks.
- Assignment edit/delete and submission listing verify the assigned teacher.
- Exam creation and grade recording verify course-teacher relationship.
- Material, activity update/delete, and notice deletion generally verify record ownership.
- Bulk notification delivery exists for assignments/materials/quizzes/exams and includes linked parents for some academic events.

## Prioritized Improvement Plan

### P0 — Authorization and data integrity

- Add resource ownership checks to attendance reads/writes, assignment/material/quiz/notice creation, and activity creation.
- Verify assignment ownership before grading submissions.
- Recheck student membership and numeric bounds before grading.
- Replace batch attendance queries with a model that stores the same batch context the UI selects.

### P1 — Preserve academic records and correct metrics

- Replace assignment hard deletion with archive/retention policy.
- Repair student-summary membership and assignment lookup logic.
- Rebuild teacher dashboard counts from teacher-owned data and remove placeholder metrics.
- Fix/remove the reviews page until a real reviews endpoint exists.

### P2 — Validation, reliability, and safe rendering

- Add request DTO validation, allowlists, and update validators.
- Validate class/course/batch selection and recipient sets before notifications.
- Render stored data safely in teacher pages.
- Add consistent API error handling and actionable form-level errors.
- Add pagination and server-side filters for submissions, grades, activities, and materials.

## Validation and Limitations

- This is a static code audit, not a penetration test or production-data review.
- No tests were run and no code was changed.
- Production behavior, deployment settings, and actual teacher/course assignments were not independently verified.

## Follow-up Acceptance Checklist

- [ ] A teacher cannot read or modify attendance for an unassigned class/course.
- [ ] Attendance writes reject students not enrolled in the selected target and store batch context consistently.
- [ ] A teacher cannot grade submissions for another teacher's assignment.
- [ ] Teachers cannot create or distribute assignments, quizzes, materials, or notices to targets they do not own.
- [ ] Invalid/empty batch selections never fall back to all offering students.
- [ ] Assignment deletion preserves student work and grade history.
- [ ] Dashboard metrics have documented definitions and match scoped source data.
- [ ] Student summary correctly includes eligible class/course/batch students and their submissions.
- [ ] Grade values are validated on the server against assessment maximums.
- [ ] Teacher views and stored content are protected/rendered safely.
- [ ] Reviews page and feedback metrics use a real endpoint or are removed until implemented.
