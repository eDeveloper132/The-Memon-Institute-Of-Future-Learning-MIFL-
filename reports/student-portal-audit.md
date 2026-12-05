# Student Portal Audit

**Date:** 2026-12-05  
**Scope:** Student dashboard and all `public/protected/student/` pages, student API routes/controllers, shared navbar behavior, and relevant quiz, assignment, notice, attendance, and enrollment models.  
**Method:** Static source review. No production data was queried or changed; no test suite was run.

## Executive Assessment

**Verdict: The portal has good feature breadth, but it is not yet “all great” or consistently reliable.** It contains the expected student areas—dashboard, profile, class/course applications, curriculum, assignments, quizzes, results, attendance, fees, notices, materials, messaging, and notifications. Student-facing APIs are behind authentication and role middleware, and many pages provide useful loading, empty, and error states.

However, several source-level issues affect academic integrity, correctness, privacy, and essential UX. The most urgent are:

1. Quiz answers are included in the quiz data returned to students; quiz eligibility and schedule are not enforced by the attempt endpoint.
2. Assignment submission accepts a broad request body that can include teacher-owned grading fields, and the saved status does not match the submission model enum.
3. Class-targeted notices are filtered using a class ID absent from the issued JWT, which can return notices for every class to a student.
4. Assignment uploads are shown in the UI but are never uploaded or included in the request; course-only assignments can also be omitted.
5. Student page HTML is served by the public static middleware without a page-level authentication check. Student APIs remain protected, but the views themselves are not.

## Portal Inventory and Flow

| Area | Page | Primary API |
|---|---|---|
| Dashboard / overview | [index.html](../public/protected/student/index.html) | `/api/student/profile`, `/attendance`, `/fees`, `/assignments`, `/notices`, `/api/notifications`, `/api/enrollment/available` |
| Personal details | [details.html](../public/protected/student/details.html) | `/api/student/profile` |
| Enrollment | Dashboard | `/api/enrollment/available`, `/api/enrollment/apply`, `/api/enrollment/requests/:id/cancel` |
| Curriculum / roadmaps | [curriculum.html](../public/protected/student/curriculum.html) | `/api/student/roadmaps` |
| Assignments | [assignments.html](../public/protected/student/assignments.html) | `/api/student/assignments`, `/api/student/assignments/:assignmentId` |
| Quizzes | [quizzes.html](../public/protected/student/quizzes.html) | `/api/student/quizzes`, `/api/student/quizzes/:quizId` |
| Results | [results.html](../public/protected/student/results.html) | `/api/student/results` |
| Attendance | [registration-attendance.html](../public/protected/student/registration-attendance.html) | `/api/student/attendance` |
| Fees | [vouchers.html](../public/protected/student/vouchers.html) | `/api/student/fees` |
| Notices | [notices.html](../public/protected/student/notices.html) | `/api/student/notices` |
| Course materials | [course-files.html](../public/protected/student/course-files.html) | `/api/student/materials` |
| Messaging | Shared portal page | `/api/student/messages`, `/api/student/conversations`, `/api/chat/*` |

The shared API router applies authentication and `authorize('student', 'admin')` to all student endpoints. The more restricted enrollment API separately requires the student role. See [student.routes.ts](../routes/student.routes.ts#L19) and [enrollment.routes.ts](../routes/enrollment.routes.ts#L11).

## Findings

### P1 — Quiz answer keys are returned to students

`getAvailableQuizzes` returns full quiz documents. The quiz schema stores `correctAnswer` inside each question, and the student UI fetches the same quiz list when opening a quiz. Those correct answer indices are therefore present in the student-facing response before submission.

The attempt endpoint also checks only that the quiz exists and is active; it does not verify course enrollment or that `startTime` has arrived. `duration` and the countdown are enforced only in the browser, not by the API.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L324), [student.controller.ts](../controllers/student.controller.ts#L339), [quiz.model.ts](../schemas/models/quiz.model.ts#L6), [quizzes.html](../public/protected/student/quizzes.html#L126).

**Improvement:** Return a student-safe quiz DTO that omits answers and grading metadata. On submission, verify enrollment, availability window, allowed attempt state, and answer shape on the server. Enforce time limits server-side and retain the unique attempt constraint as a backstop.

### P1 — Assignment submission exposes grade fields and writes an invalid status

The submission endpoint spreads all of `req.body` into the database update. The submission model includes fields such as `grade`, `feedback`, and `gradedBy`, which are teacher-controlled values. A client can also resubmit an already graded record through the same upsert path. The endpoint then sets status to `pending`, but the schema enum is `submitted`, `late`, or `graded`; update validators are not enabled in the shown options.

The endpoint also does not verify that the assignment exists or belongs to the student's class/course before accepting the submission.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L223), [assignment.model.ts](../schemas/models/assignment.model.ts#L23), [student.routes.ts](../routes/student.routes.ts#L40).

**Improvement:** Allowlist only student-editable fields (for example content and validated attachment references); never accept grade, feedback, or grader identity from a student. Verify assignment eligibility and submission window on the server. Use the model's valid status values and prevent a student update from overwriting grading data.

### P1 — Class-specific notice filtering uses a class ID not present in the JWT

Authentication tokens are generated with only `id` and `role`, but `getMyNotices` reads `req.user.currentClass`. Since that claim is absent from the issued token, the endpoint normally leaves out the class filter and can return class-targeted notices for every class. If a class claim is later added, setting `targetClass` to only that class would then exclude general notices without a target class.

Evidence: [auth.controller.ts](../controllers/auth.controller.ts#L17), [student.controller.ts](../controllers/student.controller.ts#L462).

**Improvement:** Load the student's current class from the database, then query for notices addressed to all/students **and** either global (`targetClass` absent) or that exact class. Add tests for global, matching-class, and other-class notices.

### P1 — Student views are served as public static files

`express.static(public)` is mounted before the route section and serves files beneath `public`, including `/protected/student/*.html`, without first invoking `authenticate`. The data APIs themselves are protected, so this finding is about view/page delivery, not proof that protected API data is exposed.

Evidence: [index.ts](../index.ts#L61).

**Improvement:** If these pages are intended to be protected, route them through authenticated view handlers or otherwise enforce access before static delivery. Keep genuinely public assets separately addressable.

### P1 — Student-rendered content is interpolated into `innerHTML`

Notices, notification text, curriculum fields, assignment fields, and other database-backed values are interpolated into HTML templates in the browser. Notice content is authored through administrative/teacher workflows, and the notice model does not itself sanitize HTML. This creates a stored HTML/script injection risk if a writer can save malicious markup.

Evidence: [notices.html](../public/protected/student/notices.html#L87), [index.html](../public/protected/student/index.html#L193), [curriculum.html](../public/protected/student/curriculum.html#L145), [notice.model.ts](../schemas/models/notice.model.ts#L4).

**Improvement:** Render plain-text values using DOM `textContent`/safe element construction or apply a vetted HTML sanitizer with an explicit allowlist where rich text is a product requirement. Validate link schemes before using stored resource URLs in `href`.

### P2 — Assignment upload controls are nonfunctional

The assignment page lets a student select files and displays them, but the submit handler explicitly says it simulates submission and sends only `{ content }`. The selected files are never uploaded or included. The page advertises PDF/DOC/ZIP, while the shared upload middleware shown elsewhere allows a different set and does not establish assignment-submission storage.

Evidence: [assignments.html](../public/protected/student/assignments.html#L151), [assignments.html](../public/protected/student/assignments.html#L182), [assignment.model.ts](../schemas/models/assignment.model.ts#L28).

**Improvement:** Either implement a validated upload-to-storage flow and persist attachment references, or remove the file picker and supported-file claims until it works. Keep size/type limits consistent in UI and server.

### P2 — Course-only assignments are not loaded

The student assignments endpoint returns an empty result whenever the student has no `currentClass`, and otherwise queries only `Assignment.class`. The model makes `class` optional and requires a `course`; course-enrolled students without a class, and course assignments not linked to their class, can be missing.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L203), [assignment.model.ts](../schemas/models/assignment.model.ts#L5).

**Improvement:** Build eligible assignments from both the student's current class and enrolled courses/batches. Scope the submissions response to those assignments and paginate if records can grow large.

### P2 — Quiz result display can disagree with score semantics

The server scores questions by their configured `points`, but the quiz card displays `attempt.score / q.questions.length`. For quizzes with non-unit question points, the displayed denominator is wrong. The answer selection page also describes all questions as required, while the server accepts missing answers.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L353), [quizzes.html](../public/protected/student/quizzes.html#L95), [quiz.model.ts](../schemas/models/quiz.model.ts#L15).

**Improvement:** Return maximum points with the attempt or calculate it from a safe DTO; enforce the unanswered-question policy on the server if all answers are required.

### P2 — Fee page actions are presentation-only

The fee page advertises “Request Support” and shows a receipt/download icon, but neither button has a handler or a connected receipt endpoint in the reviewed page. Users may reasonably expect payment support and downloadable receipts that are not delivered.

Evidence: [vouchers.html](../public/protected/student/vouchers.html#L25), [vouchers.html](../public/protected/student/vouchers.html#L98).

**Improvement:** Wire these controls to real support/receipt flows, or make them explicitly disabled/labelled as unavailable until supported.

### P2 — Attendance page omits class context and has a course-only filter

The student API populates only `course`, while attendance records can reference either a course or class. The page labels the filter “All Courses” and renders `N/A` when the record has no course. Class attendance is consequently hard to interpret and cannot be filtered by class.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L142), [attendance.model.ts](../schemas/models/attendance.model.ts#L5), [registration-attendance.html](../public/protected/student/registration-attendance.html#L31).

**Improvement:** Populate both class and course, show the correct context per record, and use an “All activity” or context-aware filter.

### P2 — Several page scripts suppress profile/API failures

Several pages call `/api/student/profile` without checking `response.ok`, and some catch blocks are empty. This can leave pages in a blank or stale state instead of showing an authentication or service error. The dashboard's notification/notice fetch also treats failed responses as empty content.

Evidence: [results.html](../public/protected/student/results.html#L109), [vouchers.html](../public/protected/student/vouchers.html#L110), [course-files.html](../public/protected/student/course-files.html#L127), [index.html](../public/protected/student/index.html#L177).

**Improvement:** Use a shared authenticated page bootstrap/fetch helper that handles 401/403, network failures, and explicit empty states. Avoid empty catches.

### P2 — Data retrieval is unbounded on high-volume student views

Attendance, results, fees, assignment, notice, material, and quiz handlers return entire matching collections without pagination or explicit limits. That may be acceptable at low volumes but will increase response size, query work, and page rendering cost as histories accumulate.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L142), [student.controller.ts](../controllers/student.controller.ts#L152), [student.controller.ts](../controllers/student.controller.ts#L164), [student.controller.ts](../controllers/student.controller.ts#L329), [student.controller.ts](../controllers/student.controller.ts#L476).

**Improvement:** Add stable sorting, pagination/cursors, and server-side filtering for historical lists; keep dashboard summary endpoints small.

### P3 — Roadmap selector is hidden on smaller screens

The roadmap selector lives in an aside with `hidden lg:flex`. No alternate selector is visible in the reviewed main content on smaller widths, so students on mobile cannot choose a class/course roadmap.

Evidence: [curriculum.html](../public/protected/student/curriculum.html#L17).

**Improvement:** Add a responsive selector above the roadmap content or make the sidebar drawer accessible on mobile.

### P3 — Dashboard and route authorization are broader/inconsistent

The student router allows both `student` and `admin` for every endpoint, while the dedicated enrollment routes allow only `student`. This may be intentional for admin support, but it is a broad permission on student-specific mutation routes such as enrollment and quiz attempts.

Evidence: [student.routes.ts](../routes/student.routes.ts#L23), [enrollment.routes.ts](../routes/enrollment.routes.ts#L13).

**Improvement:** Decide which admin actions are needed and scope them to explicit routes rather than granting admin access across the entire student router.

## What Is Already Good

- The portal covers the principal student journeys in separate pages and shares consistent navigation and visual components.
- The main API routes require authentication; user-scoped reads generally query by `req.user.id`.
- Enrollment, attendance, fees, results, notices, curriculum, materials, assignments, quizzes, and messaging have dedicated API/controller paths.
- Quiz attempts have a unique `(student, quiz)` schema index, which is a useful duplicate-attempt safeguard when the database index is present.
- Curriculum rendering uses `textContent` for the roadmap title/outline rather than injecting those particular values through HTML.
- The dashboard provides direct application/cancellation affordances and gives the student status feedback.

## Prioritized Improvement Plan

### P0 — Academic integrity and access correctness

- Remove answer keys from student quiz responses; enforce enrollment, quiz window, and duration server-side.
- Restrict assignment submissions to student-editable fields and eligible assignments; preserve grading fields.
- Correct class/global notice scoping using the database's current student class.

### P1 — Functional reliability

- Implement the assignment file upload flow end-to-end.
- Include course and batch assignments in student assignment queries.
- Protect student page delivery if it is meant to require login.
- Escape/sanitize database-backed values rendered into HTML.

### P2 — Student experience and scale

- Connect fee support and receipt actions or clearly mark them unavailable.
- Show class vs course attendance context and correct the filter.
- Standardize loading, unauthorized, error, and empty states across pages.
- Paginate long histories and return only fields needed by student views.
- Correct quiz score denominator and define/enforce unanswered-question behavior.

### P3 — Responsive and role polish

- Make roadmaps usable on mobile.
- Narrow admin access to student-only endpoints to explicit support use cases.
- Add portal-level regression tests for role access, class/global notices, course-only assignments, quiz DTO secrecy, and assignment submission field protection.

## Validation and Limitations

- This is a static audit, not a penetration test or a live-data review.
- No tests were run and no code was changed.
- Review was limited to source visible in the workspace; behavior of external storage, payment integrations, and production configuration was not independently verified.

## Follow-up Acceptance Checklist

- [ ] Student quiz responses contain no correct answers or internal grading keys.
- [ ] Quiz attempts enforce student enrollment, schedule, duration, and answer validation on the server.
- [ ] Student submissions cannot create/change grade, feedback, grader, or status fields.
- [ ] Students see only global notices and notices targeted to their actual class.
- [ ] Course-only assignments appear for eligible enrolled students.
- [ ] Assignment file selection results in a persisted, validated attachment or is removed from the UI.
- [ ] Protected student views cannot be retrieved anonymously, if page protection is required.
- [ ] Database-backed text is rendered safely.
- [ ] Fee support/receipt controls work or do not imply unsupported actions.
- [ ] Student pages present usable loading, unauthorized, failure, and empty states.
