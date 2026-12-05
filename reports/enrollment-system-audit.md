# Enrollment System Audit

**Date:** 2026-12-05  
**Scope:** Class and course creation, opportunity discovery, enrollment requests, approval/denial, class/course membership, fees, batches, downstream academic access, and associated tests.  
**Method:** Static review of application source, routes, models, UI, tests, and the enrollment feature specification. No production data was queried or changed. Tests were not run because the enrollment test setup deletes all documents from several collections and its database URL can come from `MONGODB_URI`.

## Executive Summary

**Overall assessment: partially aligned with the intended LMS workflow; not yet reliable as the sole source of enrollment truth.**

The project has the main user-facing pieces: admins manage classes and courses, students submit applications, admins review a pending queue, students can cancel pending requests, and successful class/course memberships unlock academic features. Role authorization is present on the main admin and enrollment routers, and class enrollment and multi-course enrollment are reflected in the feature specification.

The central concern is that the code has more than one way to establish enrollment. The request-based process can coexist with a direct course-enrollment endpoint, while class membership is represented in multiple documents and arrays. Approval is not atomic, and checks performed when the student applies are not reliably repeated at approval. This leaves openings for duplicate or contradictory states under retries, concurrent requests, later administrative edits, or partial failures.

### Highest-priority findings

1. **Direct course enrollment bypasses the application/approval workflow.**
2. **Approval changes the request and membership records through separate, non-transactional writes.**
3. **Class capacity and the one-active-class rule are not protected at approval time or under concurrency.**
4. **Class and batch membership are denormalized and can disagree.**
5. **The enrollment test suite has collection-wide deletes and must not run against a database that is not proven isolated.**

## Current Flow

### 1. Offering setup

- Admin routes create, edit, list, and delete classes and courses.
- Classes have an academic year, grade/section, teacher, optional capacity, student list, embedded batches, curriculum, and fees.
- Courses have a unique code, department, teacher, enrolled-student list, embedded batches, curriculum, and fees.
- Course code and class name/academic-year uniqueness are represented by schema indexes.
- Teacher curriculum endpoints check that the teacher is assigned to the entity, with an admin override and curriculum lock.

Evidence: [class.model.ts](../schemas/models/class.model.ts#L36), [course.model.ts](../schemas/models/course.model.ts#L35), [admin.routes.ts](../routes/admin.routes.ts#L40), [teacher.controller.ts](../controllers/teacher.controller.ts#L215).

### 2. Opportunity discovery

`GET /api/enrollment/available` returns classes and courses and decorates each with `enrollmentStatus` (`pending`, `enrolled`, or `none`). The student dashboard renders the options and lets students apply or cancel a pending request.

Evidence: [enrollment.controller.ts](../controllers/enrollment.controller.ts#L14), [student/index.html](../public/protected/student/index.html#L243).

### 3. Application

`POST /api/enrollment/apply` checks target type, target existence, an existing class assignment, existing membership, and a pending request for the same target. It creates an `EnrollmentRequest` and snapshots the target's enrollment fee. Admins, the student's linked parent, and the student by email are notified.

Evidence: [enrollment.routes.ts](../routes/enrollment.routes.ts#L11), [enrollment.controller.ts](../controllers/enrollment.controller.ts#L62), [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L14).

### 4. Review and decision

Admins see pending requests and can approve or deny them. Approval adds the student to `Class.students` and sets `User.currentClass` for a class, or adds the student to `Course.enrolledStudents` for a course. Class approval also transitions the user's role to `student`. Student, parent, and assigned teacher notifications follow.

Evidence: [admin.routes.ts](../routes/admin.routes.ts#L88), [admin.controller.ts](../controllers/admin.controller.ts#L1129), [admin.controller.ts](../controllers/admin.controller.ts#L1144), [enrollment-requests.html](../public/protected/admin/enrollment-requests.html#L150).

### 5. Academic access

Several student services derive access from the denormalized membership fields: course materials and quizzes use `Course.enrolledStudents`; class assignments and other class features use `User.currentClass` or `Class.students`.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L200), [student.controller.ts](../controllers/student.controller.ts#L295), [teacher.controller.ts](../controllers/teacher.controller.ts#L338).

## Findings

### P1 — Direct course enrollment bypasses the request workflow

`POST /api/student/enroll/:courseId` directly pushes the user into `Course.enrolledStudents`. It does not create an `EnrollmentRequest`, capture the fee on a request, or require an admin decision. The student router also authorizes both `student` and `admin` for all student routes.

This makes approval policy inconsistent: course access can be granted through a second path, and the admin queue cannot show or audit those enrollments as applications. The endpoint also permits admins to invoke student enrollment handlers under the student router.

Evidence: [student.routes.ts](../routes/student.routes.ts#L21), [student.controller.ts](../controllers/student.controller.ts#L54), [enrollment.controller.ts](../controllers/enrollment.controller.ts#L62).

**Recommendation:** Make the application/approval flow the only enrollment writer. If direct self-enrollment is intentionally allowed for some courses, model that policy explicitly on an offering and retain an enrollment record with actor, timestamp, fee/terms, and status.

### P1 — Approval is not atomic and does not guard state transitions

The admin handler writes `request.status`, `processedAt`, and `processedBy` before it updates the target membership. The request update, class/course membership updates, user `currentClass` update, and role transition are separate database operations without one encompassing transaction. A failure can therefore leave a request marked approved while membership is missing or only partly updated.

The handler does not require the request to still be `pending`. It accepts a valid status again for an already processed request; a later denial can change the request status while leaving membership in place. The pending-only UI hides processed requests but does not enforce the state machine at the API boundary.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L1144), [admin.controller.ts](../controllers/admin.controller.ts#L1171), [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L18).

**Recommendation:** Validate transitions (`pending` → `approved` or `denied` only), conditionally claim the pending request, verify the target and constraints again, and perform request/membership changes in a MongoDB transaction. Make retries idempotent and return a conflict for a request already processed.

### P1 — Class capacity and single-class membership are not guaranteed

`Class.capacity` is optional and there is no capacity check in application or approval. The existing `currentClass` check happens only when applying. Approval does not re-check it, and two pending requests for different classes may both be approved. Concurrent applications can also both pass the preflight check before either creates a request.

Evidence: [class.model.ts](../schemas/models/class.model.ts#L40), [enrollment.controller.ts](../controllers/enrollment.controller.ts#L72), [admin.controller.ts](../controllers/admin.controller.ts#L1176), [spec.md](../specs/103-student-enrollment-workflow/spec.md#L60).

**Recommendation:** Define whether capacity is mandatory and whether the system supports a waitlist. Enforce seat allocation and the one-active-class rule atomically at approval time; do not rely on an application-time check.

### P1 — Class membership has multiple, inconsistently updated representations

Class membership appears in `Class.students`, embedded `Class.batches[].students`, and `User.currentClass`. Class approval updates the flat list and `currentClass`, but not a batch. Batch updates try to derive/synchronize `currentClass`; ordinary class updates also rewrite user references. These code paths are not transactional and do not reliably remove a student from a previous class's lists when reassigning them.

As a result, class rosters, student dashboards, teacher visibility, and downstream class services can disagree about enrollment.

Evidence: [class.model.ts](../schemas/models/class.model.ts#L43), [user.model.ts](../schemas/models/user.model.ts#L28), [admin.controller.ts](../controllers/admin.controller.ts#L334), [admin.controller.ts](../controllers/admin.controller.ts#L562), [admin.controller.ts](../controllers/admin.controller.ts#L1176).

**Recommendation:** Select one authoritative enrollment record for class membership and derive rosters/current class from it, or centralize all writes in a transaction-backed service that updates every representation and checks previous membership.

### P1 — Enrollment tests are unsafe to run without a verified isolated database

`tests/enrollment_fix.test.ts` connects to `process.env.MONGODB_URI` when available (falling back to a local `test` database) and its `beforeEach` deletes all documents from `User`, `Course`, `Class`, `EnrollmentRequest`, and `Department`. If `MONGODB_URI` points to a real or shared database, running this test suite is destructive.

Evidence: [enrollment_fix.test.ts](../tests/enrollment_fix.test.ts#L24), [enrollment_fix.test.ts](../tests/enrollment_fix.test.ts#L36).

**Recommendation:** Require a dedicated test database name/URI and fail closed unless it is explicitly identified as test-only; replace collection-wide cleanup with test-owned fixtures. Do not run these tests against the configured live database.

### P2 — Offer discovery returns all records, not explicitly open offerings

The discovery endpoint uses `Class.find()` and `Course.find()` and the models have no enrollment-open/closed or active status. A student can see historical, full, or otherwise unavailable offerings; the UI has no status/capacity information to explain why an application should not be possible.

Evidence: [enrollment.controller.ts](../controllers/enrollment.controller.ts#L20), [class.model.ts](../schemas/models/class.model.ts#L36), [course.model.ts](../schemas/models/course.model.ts#L35), [student/index.html](../public/protected/student/index.html#L243).

**Recommendation:** Add an explicit offering lifecycle (for example draft/open/closed/completed) and filter the discovery endpoint by it. Return remaining seats and clear application eligibility reasons.

### P2 — Duplicate-prevention checks are not concurrency-safe

The handler queries for a pending request and then inserts. There is no unique constraint preventing two simultaneous requests for the same student and offering. Similar preflight membership checks can race with approval and the direct enrollment path.

Evidence: [enrollment.controller.ts](../controllers/enrollment.controller.ts#L86), [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L30).

**Recommendation:** Add a database-enforced uniqueness strategy for one pending request per student and target, accounting for target type, and treat duplicate-key errors as a conflict. Combine with transactional membership constraints.

### P2 — Enrollment status lookup does not account for target type

`getAvailableOpportunities` builds `requestMap` using only `targetId`. It does not include `targetType` in the key. Since class and course collections are separate namespaces, a matching ObjectId value could cause one target's pending request to appear on the other target.

Evidence: [enrollment.controller.ts](../controllers/enrollment.controller.ts#L24), [enrollment.controller.ts](../controllers/enrollment.controller.ts#L27).

**Recommendation:** Key by both `targetType` and `targetId`.

### P2 — Fee snapshot is not connected to a financial enrollment lifecycle

The request captures `feeAtTimeOfApplication`, and the admin UI displays it. The reviewed approval path does not create a fee voucher, record a payment condition, or clearly define whether a changed fee is honored or re-accepted. Class and course models also expose enrollment and monthly fees, but the request has only one fee snapshot.

Evidence: [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L22), [enrollment-requests.html](../public/protected/admin/enrollment-requests.html#L129), [admin.controller.ts](../controllers/admin.controller.ts#L1176).

**Recommendation:** Define fee terms at application and approval (including enrollment vs recurring fees), then create/link the fee obligation at the appropriate workflow stage. Do not treat a notification or fee snapshot as payment confirmation.

### P2 — Request history and resolution UX are limited

Admin retrieval returns only pending requests. The student opportunity endpoint includes pending requests only; denied, cancelled, and approved application history is not available through a dedicated request-history endpoint. This weakens appeal, support, and audit workflows.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L1129), [enrollment.controller.ts](../controllers/enrollment.controller.ts#L23), [enrollment.routes.ts](../routes/enrollment.routes.ts#L11).

**Recommendation:** Add paginated admin history and student-owned request history with status, timestamps, decision-maker, and optional denial reason.

### P2 — Offering edits/deletes can leave membership and request data orphaned

Class/course delete handlers remove the offering without an explicit policy for pending requests, approved memberships, fees, grades, or other dependent records. The class delete path unsets `User.currentClass`, but does not demonstrate lifecycle handling for embedded batches or request history. Course deletion removes the course record while references elsewhere may remain.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L395), [admin.controller.ts](../controllers/admin.controller.ts#L450), [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L14).

**Recommendation:** Prefer soft-close/archive for offerings. If hard deletion remains supported, define a controlled cleanup or block deletion while dependent records exist, and preserve an auditable enrollment record.

### P2 — Admin CRUD validation is inconsistent

Class/course creation passes the request body directly to Mongoose. Update paths use `findByIdAndUpdate` without `runValidators: true`. This weakens schema validation for updates and allows fields to be changed without a dedicated allowlist. Numeric fields such as fee and capacity have no shown minimum constraints.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L315), [admin.controller.ts](../controllers/admin.controller.ts#L336), [admin.controller.ts](../controllers/admin.controller.ts#L411), [admin.controller.ts](../controllers/admin.controller.ts#L432), [class.model.ts](../schemas/models/class.model.ts#L40), [course.model.ts](../schemas/models/course.model.ts#L37).

**Recommendation:** Validate DTOs at the route/controller boundary, allowlist mutable fields, enable validators on updates, and add non-negative constraints for fees/capacity/credits.

### P3 — Batch model/source of truth is unclear

There is a separate `Batch` model, while class and course batches are embedded subdocuments with their own student arrays. The enrollment flow addresses the top-level class/course student lists, not an explicit batch enrollment record. This creates ambiguity for batch-specific instruction, schedules, and reporting.

Evidence: [batch.model.ts](../schemas/models/batch.model.ts#L1), [class.model.ts](../schemas/models/class.model.ts#L4), [course.model.ts](../schemas/models/course.model.ts#L4), [admin.controller.ts](../controllers/admin.controller.ts#L456).

**Recommendation:** Decide whether batches are reusable entities or offering-specific groups, then keep one authoritative relationship instead of maintaining parallel representations.

## Best-Practice Alignment

| Capability | Assessment | Notes |
|---|---|---|
| Separate class and course offerings | **Aligned** | Distinct models and course/class-specific academic features exist. |
| Student-facing application | **Aligned** | Student UI supports apply and cancel for pending requests. |
| Admin approval and denial | **Partially aligned** | Queue and actions exist; state transitions are not safely guarded. |
| One active class, multiple courses | **Partially aligned** | Intended in the spec and partly checked at request creation; not enforced atomically. |
| Capacity management | **Not aligned** | Class field exists but is not enforced; no course capacity. |
| Consistent enrollment source of truth | **Not aligned** | Direct course path and duplicated class/batch/user membership fields. |
| Financial lifecycle | **Partially aligned** | Fees are configurable and snapshotted, but not connected to approval/payment lifecycle. |
| Audit/history | **Partially aligned** | Request records retain some processing metadata, but history endpoints and reasons are absent. |
| Authorization | **Mostly aligned with caveat** | Admin/enrollment routes have role guards; student router also allows admin and exposes direct enrollment. |
| Safe automated validation | **Not aligned** | Enrollment tests can delete data in whichever DB `MONGODB_URI` selects. |

## Recommended Target State

1. Admin publishes an offering with academic term/year, capacity, fees, teacher, and explicit open/closed state.
2. Student sees only offerings they are eligible to request, with capacity and fee terms disclosed.
3. Student submits one application record per offering; request is idempotent and records the quoted fee.
4. Admin processes only a pending request. At approval, the server rechecks target state, capacity, duplicate enrollment, and the one-class rule.
5. Request transition and enrollment allocation commit atomically. Class/course enrollment has one authoritative record and status.
6. Fee obligation is created/linked as defined by policy; payment state remains distinct from enrollment approval.
7. Student, parent, and teacher receive role-appropriate notifications after the committed outcome.
8. Student/admin can view enrollment history, including cancellation/denial reason and timestamps.
9. Withdrawal, transfer, completion, offering closure, and deletion follow explicit lifecycle rules.
10. Tests use an explicitly isolated database, focused fixtures, and concurrency/state-transition cases.

## Prioritized Remediation Plan

### P0 — Safety before running enrollment tests

- Put the enrollment test database behind a mandatory test-only guard.
- Remove collection-wide deletes or scope cleanup to fixtures created by each test.
- Confirm every test command uses the isolated database, never the production `.env` URI.

### P1 — Correctness and policy

- Remove or route `/api/student/enroll/:courseId` through the canonical enrollment flow.
- Implement guarded request state transitions and atomic approval.
- Enforce class capacity and one-active-class constraint at approval time.
- Centralize class/course membership writes and reconcile existing duplicate representations.

### P2 — Lifecycle and validation

- Add offering open/close state and capacity-aware eligibility.
- Add database-backed duplicate-request protection.
- Define fee/payment sequencing and enrollment history UX.
- Validate identifiers, statuses, fees, capacity, and allowed update fields.
- Define archive/delete behavior for dependent requests and academic records.

### P3 — Model simplification and operations

- Choose embedded vs standalone batch ownership and document the invariant.
- Add reconciliation reporting for mismatches between `Class.students`, `User.currentClass`, class batches, and course membership.
- Add audit events and metrics for application, decision, allocation failure, and notification failure.

## Validation and Limitations

- This was a static source review; no live database data was inspected.
- No tests were run. `tests/enrollment_fix.test.ts` performs collection-wide deletions and can connect through `MONGODB_URI`, so execution is unsafe until its isolation is proven.
- Findings describe behavior visible in the reviewed source; runtime infrastructure, deployment environment, and production data consistency were not independently verified.

## Acceptance Checklist for a Follow-up Fix

- [ ] One canonical path creates enrollment.
- [ ] Only `pending` requests can be approved/denied; duplicate decisions return a conflict.
- [ ] Approval is atomic and revalidates offering existence, capacity, and membership constraints.
- [ ] A student cannot be allocated to two active classes, including in concurrent approvals.
- [ ] Class/course/batch membership has a documented authoritative source and consistency checks.
- [ ] Fees and payment status have an explicit policy separate from approval status.
- [ ] Student and admin history shows resolved requests.
- [ ] Test suite refuses to run against any non-test database and never clears unrelated records.
