# Admin Portal and Cross-Portal Audit

**Date:** 2026-12-05  
**Scope:** Admin dashboard, account/parent/department management, classes/courses/batches, enrollment approvals, curriculum controls, attendance, fees, notices, oversight pages, and the connected student and teacher workflows.  
**Method:** Static review of current workspace source, routes, models, and portal API calls. No production data or secrets were read or changed.

## Executive Assessment

**Verdict: The admin portal has broad operational coverage and connects to the student and teacher portals, but its trust boundary and roster synchronization need urgent attention.** The most consequential issue is that public signup accepts a caller-selected role. Because the user model permits `admin` and the admin API authorizes from the JWT role claim, this can undermine every admin route unless a separate deployment control blocks the request.

Other high-impact gaps include the normal class-edit form clearing students' `currentClass`, class batch edits allowing stale cross-class membership, long-lived JWT role/status claims, unescaped user-generated content rendered by admin pages, and destructive deletes that leave references in academic and financial collections. Admin attendance records also do not carry the class/course/batch context used by teacher views.

The current source does include meaningful improvements in the connected portals: protected portal views are now gated before static serving; teacher academic targets are checked against ownership and roster; student quiz answers are stripped and attempt windows are checked server-side; student assignment submissions are allowlisted; and enrollment approval now counts flat and batch rosters atomically. Those are current-source observations and supersede corresponding stale claims in earlier audit notes.

## Admin Portal Inventory

| Area | Page/API | Connected workflow |
|---|---|---|
| Dashboard and alerts | `admin/index.html`, `/api/admin/stats`, `/api/notifications` | Admin overview and notification center |
| Students and teachers | `students.html`, `teachers.html`, `/api/admin/users` | Creates and edits identities used by all portals |
| Parents | `parents.html`, `/api/admin/parents/link` | Links students to parent portal and notification recipients |
| Classes and courses | `classes.html`, `courses.html`, `/api/admin/classes`, `/api/admin/courses` | Defines rosters, instructors, batches, fees, and curriculum ownership |
| Enrollment | `enrollment-requests.html`, `/api/admin/enrollment/requests` | Connects student applications to class/course membership and teacher notifications |
| Attendance | `student-attendance.html`, `teacher-attendance.html`, `/api/admin/attendance` | Reads or writes records consumed by student and teacher portals |
| Fees | `fees.html`, `/api/admin/fees` | Creates/records vouchers and sends student/parent notifications |
| Notices | `notices.html`, `/api/admin/notices` | Stores announcements and dispatches audience notifications |
| Oversight | `oversight/student.html`, `oversight/teacher.html`, `oversight/parent.html` | Aggregates academic, attendance, fee, and relationship data |
| Departments/curriculum | `departments.html`, class/course curriculum lock actions | Assigns department/HOD and controls teacher curriculum editing |

All `/api/admin` routes use authentication and `authorize('admin')`. Protected portal views also have authentication and role checks mounted before `express.static`; see [admin.routes.ts](../routes/admin.routes.ts#L16) and [index.ts](../index.ts#L66). The enforcement is only as trustworthy as the role in the JWT, which is the main exception described below.

## Questions Asked and Answers

### 1. Can an unauthenticated person obtain admin privileges through the public account flow?

**Answer: The source currently permits this.** `/api/auth/signup` is a public route. The handler copies `role` from the request into `User.create`, the user schema allows `admin`, and login later signs the stored role into a JWT. Email verification is required, but the registrant controls the email address used for that verification. No source-level role allowlist was found in the signup handler.

Evidence: [auth.routes.ts](../routes/auth.routes.ts#L52), [auth.controller.ts](../controllers/auth.controller.ts#L35), [user.model.ts](../schemas/models/user.model.ts#L9), [auth.controller.ts](../controllers/auth.controller.ts#L136).

### 2. Does a normal class edit preserve the student's portal connection?

**Answer: No. The current edit form omits roster fields, while the PATCH handler treats omitted roster fields as an empty roster for synchronization.** It then unsets `currentClass` for every user currently assigned to that class. The class's own `students`/`batches` data may remain unchanged, leaving the teacher roster and student's class context inconsistent. This can affect student class assignments, notices, roadmaps, enrollment displays, and teacher access to the same student.

Evidence: [classes.html](../public/protected/admin/classes.html#L149), [classes.html](../public/protected/admin/classes.html#L849), [admin.controller.ts](../controllers/admin.controller.ts#L322), [admin.controller.ts](../controllers/admin.controller.ts#L367).

### 3. Do class batch edits enforce one active class per student?

**Answer: No.** Batch editing sets `User.currentClass` for every student in the submitted batches, but does not remove that student from another class's `students` or `batches` roster. A student can therefore remain visible to one teacher while their `currentClass` points to another class.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L550), [class.model.ts](../schemas/models/class.model.ts#L36), [user.model.ts](../schemas/models/user.model.ts#L22).

### 4. Do student enrollment requests flow through admin approval into teacher/student views?

**Answer: Mostly.** Student course enrollment creates a pending `EnrollmentRequest`; admin approval conditionally claims the request, updates course enrollment or class membership, and sends notifications to the student, linked parent, and target teacher. The class-capacity write now counts unique students from both the flat roster and batch rosters. However, the request schema has no unique partial index for a pending `(student, targetType, targetId)` request, so concurrent upserts are not guaranteed to collapse to one request. There is also a partial-failure edge: role transition commits its transaction before sending a notification; if that post-commit notification write fails, the admin handler may roll back class membership/request status while the role change remains committed.

Evidence: [student.controller.ts](../controllers/student.controller.ts#L136), [admin.controller.ts](../controllers/admin.controller.ts#L1213), [admin.controller.ts](../controllers/admin.controller.ts#L1244), [enrollmentRequest.model.ts](../schemas/models/enrollmentRequest.model.ts#L33).

### 5. Does admin attendance appear consistently in student and teacher views?

**Answer: Not consistently.** Admin manual attendance creates a record from user, status, check-in/out, and remarks, but does not set class, course, or batch. Student history can include that record, but teacher attendance queries are target-scoped and filter by class/course (and sometimes batch), so the admin-created record will not appear in those target views. Manual writes also use `create`, while the schema's `{student, date}` index is not unique, allowing duplicates.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L627), [attendance.model.ts](../schemas/models/attendance.model.ts#L4), [attendance.model.ts](../schemas/models/attendance.model.ts#L25), [teacher.controller.ts](../controllers/teacher.controller.ts#L606), [student.controller.ts](../controllers/student.controller.ts#L242).

### 6. Do admin fee actions produce accurate student/parent-facing state?

**Answer: Voucher and payment notifications are connected, but the admin page metrics and controls are incomplete.** The “Collected (Month)” card remains hard-coded; “Overdue Accounts” is set to the count of all non-paid vouchers, including future-due and partially paid vouchers. The page has no call to the existing voucher-generation endpoint. The payment handler unconditionally sets the voucher to paid, so retries can update the paid date and resend receipts; no partial-payment amount is recorded.

Evidence: [fees.html](../public/protected/admin/fees.html#L30), [fees.html](../public/protected/admin/fees.html#L64), [fees.html](../public/protected/admin/fees.html#L70), [admin.controller.ts](../controllers/admin.controller.ts#L793), [admin.controller.ts](../controllers/admin.controller.ts#L882), [fee.model.ts](../schemas/models/fee.model.ts#L4).

### 7. Are changes to account status or role immediately enforced in connected portals?

**Answer: No.** Login checks account status, but the authentication middleware only verifies the signed JWT and `authorize` checks its embedded role; it does not reload the account. Tokens can last one day or 30 days with “remember me.” A suspended user or a user whose role changed can keep the old permissions until that token expires or is otherwise cleared.

Evidence: [auth.controller.ts](../controllers/auth.controller.ts#L136), [auth.controller.ts](../controllers/auth.controller.ts#L140), [auth.ts](../middlewares/auth.ts#L24), [auth.ts](../middlewares/auth.ts#L42).

### 8. Can student/teacher-authored text safely appear in the admin portal?

**Answer: Not consistently.** Admin pages interpolate values such as student names and notice content into `innerHTML`. Those values can originate from public signup or teacher-authored notices. The current CSP includes `'unsafe-inline'`, reducing the protection against script execution from unsafe HTML. Use safe DOM text rendering and a stricter CSP.

Evidence: [students.html](../public/protected/admin/students.html#L364), [students.html](../public/protected/admin/students.html#L396), [notices.html](../public/protected/admin/notices.html#L154), [notices.html](../public/protected/admin/notices.html#L190), [security.ts](../middlewares/security.ts#L28).

### 9. Do deletes preserve connected student, teacher, and parent records?

**Answer: No reliable cleanup is performed.** User deletion removes only the `User` document; class/course deletion removes only the target document (class deletion additionally clears `currentClass`). Attendance, fees, submissions, grades, notices, assignments, exams, and other references can remain populated with dangling IDs. Deleting a teacher can leave a class/course assigned to a missing user; deleting a parent can leave child records pointing to a missing parent.

Evidence: [admin.controller.ts](../controllers/admin.controller.ts#L166), [admin.controller.ts](../controllers/admin.controller.ts#L383), [admin.controller.ts](../controllers/admin.controller.ts#L439), [assignment.model.ts](../schemas/models/assignment.model.ts#L8), [exam.model.ts](../schemas/models/exam.model.ts#L7).

## Findings and Recommendations

### P0 — Public signup trusts a client-supplied role

The unauthenticated signup endpoint accepts `role` from the request and persists it. Since the model permits `admin` and the resulting role is used to sign authorization claims, an attacker can potentially create and verify an admin account and then reach all admin APIs. This is a direct break in the system's authorization boundary.

**Recommendation:** Force public signup to a single permitted role (normally `student`) regardless of request data. Reject unexpected role fields or ignore them, and keep privileged account creation behind an authenticated admin workflow. Add a regression test proving that a signup payload cannot create an admin, teacher, or parent account.

### P1 — Class edits clear student `currentClass`

The admin class form submits class metadata but no `students` or `batches`. The PATCH handler builds `finalStudentIds` only from those request fields, then unsets `currentClass` from all students in the updated class when the list is empty. The admin may see “Updated” even though student-facing class context was removed.

**Recommendation:** Treat PATCH as partial: only reconcile membership when membership fields are explicitly present. When synchronizing membership, read the persisted roster, validate student IDs and role, enforce one active class, and update the class and user references through a consistent/recoverable operation.

### P1 — Batch editing can create conflicting class membership

`updateClassBatches` assigns `currentClass` to submitted students but does not remove them from other class rosters or reject a student whose `currentClass` points elsewhere. The teacher's class roster and the student's single `currentClass` can disagree.

**Recommendation:** Centralize class membership changes in one validated service. Reject conflicting membership or explicitly remove the old class roster membership before assigning the new one; make class and user views converge on the same canonical membership.

### P1 — Role/status revocation is delayed by stateless JWTs

Authorization trusts the token's role without checking the current user record. Because tokens may last 30 days, an admin suspension or role change does not promptly revoke a previously issued token. The code also falls back to the literal JWT secret `'secret'`; deployment configuration was not inspected, so this is a conditional risk if `JWT_SECRET` is missing.

**Recommendation:** Fail startup if `JWT_SECRET` is absent, never use a known fallback, and add server-side revocation/status enforcement (for example, an account token version or DB-backed active-role check) for privileged routes.

### P1 — Stored HTML injection reaches admin pages

Publicly supplied profile values and teacher-authored notice content are rendered into HTML templates without output encoding. The CSP permits inline scripts. If an unsafe value is stored, it can execute or alter the admin page when viewed, exposing a privileged session.

**Recommendation:** Render untrusted values with `textContent`/safe DOM construction; sanitize explicitly supported rich text; remove `'unsafe-inline'` from script policy using nonces or hashes. Add tests for untrusted names, notices, and notification content.

### P1 — Hard deletes orphan connected data

Deleting a user, class, or course does not establish a retention or reference-cleanup policy. Records shown in student/teacher/parent portals can become incomplete, and historic academic/financial data may become difficult to attribute.

**Recommendation:** Prefer soft-delete/archive with status and audit trail. Define the handling for historical grades, submissions, attendance, fees, notifications, and parent links before allowing hard deletion. Return 404 for missing records rather than reporting a successful delete.

### P1 — Admin attendance is not target-scoped or idempotent

Manual admin attendance writes lack class/course/batch context and do not share the teacher endpoint's roster validation/upsert key. Repeated admin submissions can create duplicates and teacher target views cannot reconcile the result.

**Recommendation:** Require a valid target and student membership, store the same context used by teacher attendance, validate status/date/IDs, and use an idempotent upsert with a unique index matching the actual attendance key. Restrict updates to an allowlist and validate them.

### P1 — Pending enrollment upsert has no unique constraint

`findOneAndUpdate(..., {upsert:true})` checks for pending requests, but its filter is not backed by a unique partial index on student, target type, and target ID. MongoDB can allow simultaneous upserts to insert multiple matching documents when no unique index prevents it.

**Recommendation:** After checking existing duplicates and deployment compatibility, add the partial unique index for pending requests. Handle duplicate-key conflicts as `409`, and test concurrent requests against an isolated MongoDB instance rather than only mocked controller responses.

### P1 — Enrollment rollback can disagree with a committed role transition

`RoleService.transition` commits the role and audit-log transaction, then awaits notification persistence. If that post-commit notification operation fails, the service throws; `processEnrollmentRequest` compensates by reverting class membership, `currentClass`, and request status, but does not restore the already-committed role. This can leave a user with the `student` role while their enrollment remains pending.

Evidence: [role.service.ts](../services/role.service.ts#L53), [role.service.ts](../services/role.service.ts#L57), [admin.controller.ts](../controllers/admin.controller.ts#L1335), [notification.service.ts](../services/notification.service.ts#L255).

**Recommendation:** Do not report a role-transition failure after commit as if the transaction rolled back. Make post-commit notification delivery non-fatal/outbox-backed, or make enrollment and role changes share a deliberately supported transaction boundary; add a test where notification persistence fails after the role commit.

### P2 — Fee workflows are incomplete and can misstate balances

The fee page has misleading/hard-coded summaries and no voucher-generation UI, though a generation endpoint exists. Bulk generation has no visible safeguards against duplicate period vouchers and targets all non-suspended students rather than a selected class/course cohort. Payment recording is not conditional on unpaid status, has no idempotency key/audit record, and does not model partial amounts despite a `partially_paid` status.

**Recommendation:** Define a fee period and eligible cohort; validate amount/type/due date; prevent duplicate vouchers per student and period; calculate overdue and collected metrics from actual data; make payment recording idempotent and auditable; explicitly define whether payments are manual-only or gateway-backed.

### P2 — Notice audience controls are narrower than backend capabilities

The admin notice form supports role audiences but has no class selector, despite the model and controller supporting `targetClass`. The default selected “All Users” option can also cause a broadcast if it remains selected alongside role options.

**Recommendation:** Add an explicit audience mode (all, roles, class) with mutually exclusive validation, preview the recipient count, and show the final audience clearly before sending. Keep notification and persisted-notice targeting aligned.

### P2 — Oversight values can be misleading and expensive

Student/parent oversight calculates attendance as present records divided by all records and shows `0%` when there are no records. Parent oversight loads attendance and latest grade separately for every child, while student oversight returns full histories without limits. This can mislead administrators and increase query cost for larger families/history.

**Recommendation:** Define treatment of late/excused/absent and no-data states; return concise summaries with bounded history; batch parent child queries and paginate detail views.

### P2 — Admin list endpoints and pages are unbounded

User, class, course, notice, fee, and enrollment-request listings are generally returned as full collections. The parent user query also fetches children one parent at a time. This increases response sizes and dashboard latency as the school grows.

**Recommendation:** Add stable sorting, bounded pagination, field projections, and server-side filtering/search; replace N+1 relationship reads with bounded batch queries.

## Cross-Portal Connection Status (Current Source)

| Connection | Current assessment |
|---|---|
| Admin → protected views/API | **Good foundation:** `/api/admin` is admin-only and protected portal static paths are authenticated/role-gated before static serving. The JWT role escalation and revocation findings still weaken this boundary. |
| Student → enrollment → admin → teacher | **Mostly connected:** student applications create pending requests; admin approval updates class/course membership and notifies the relevant student, parent, and teacher. Pending-request uniqueness remains unresolved. |
| Admin class/batch roster → student and teacher | **Inconsistent:** teacher queries use class/course rosters; student class workflows use `User.currentClass`. The admin edit/batch synchronization paths can make these sources disagree. |
| Admin/teacher attendance → student history | **Partial:** student history reads by student ID; teacher endpoints are target-scoped. Admin manual records omit target context and can duplicate. Teacher attendance currently has explicit target authorization and batch-aware model/query support. |
| Teacher academic work → student view | **Improved:** teacher target authorization checks ownership and roster; student assignment submission checks eligibility and excludes grading fields; quiz DTOs omit answer keys and server-side attempts check enrollment/window. See [teacher.controller.ts](../controllers/teacher.controller.ts#L39), [student.controller.ts](../controllers/student.controller.ts#L386), [student.controller.ts](../controllers/student.controller.ts#L537). |
| Admin fee/parent links → student/parent | **Partially connected:** fees and parent-link flows send student/parent notifications, and parent oversight resolves children via the `parent` reference. Orphaned parent/user deletion and fee metrics are unresolved. |
| Admin notices → student/teacher | **Partially connected:** notices are persisted and notifications are sent; student notice reads now use the database's current class rather than a missing JWT class claim. The admin UI cannot choose a class target, and unsafe HTML rendering remains. See [student.controller.ts](../controllers/student.controller.ts#L757). |

## Prioritized Remediation Order

1. **Close the admin trust-boundary issue:** force public signup role, require a strong configured JWT secret, and implement prompt revocation for suspended/role-changed accounts.
2. **Repair class membership synchronization:** correct partial class updates, enforce one-class membership on batch edits, and add regression coverage for student and teacher roster agreement.
3. **Protect connected records and attendance:** archive instead of hard-delete, define referential retention, and unify admin/teacher attendance target keys and idempotency.
4. **Make admin outputs trustworthy:** escape/sanitize rendered values; correct fee and oversight metrics; add cohort/period validation and idempotent payment operations.
5. **Improve operational scale:** paginate large lists and bound oversight history/N+1 queries.

## Acceptance Checklist

- [ ] Public signup cannot create or request privileged roles; role is assigned server-side.
- [ ] Missing `JWT_SECRET` prevents startup; role/status changes revoke or promptly invalidate existing sessions.
- [ ] Editing class metadata with no roster fields leaves all student memberships unchanged.
- [ ] Moving a student between classes updates both class rosters and `User.currentClass` consistently.
- [ ] Repeated/concurrent enrollment applications create at most one pending request per student/target.
- [ ] Admin attendance records include a valid class/course/batch, pass membership validation, and cannot duplicate the same session key.
- [ ] Student and teacher attendance views show the same scoped records.
- [ ] Admin pages safely render public profile fields, notices, and notifications under a CSP without unsafe inline script execution.
- [ ] Deleting/archiving users, classes, and courses preserves or deliberately handles historical references.
- [ ] Fee creation is available through the UI or explicitly documented as API-only; duplicate periods and invalid amounts are rejected.
- [ ] Fee cards distinguish outstanding, overdue, paid-this-month, and partially paid amounts correctly.
- [ ] Admin notices support explicit audience selection and preview the recipient cohort.
- [ ] Oversight reports distinguish no data from zero performance and use bounded/paginated results.

## Validation and Limitations

- `npm run build` passed (`tsc`, exit code 0).
- No database-backed tests were run. The project guidance identifies the configured MongoDB database as production data; no production database was accessed.
- This is a static audit, not a penetration test. The actual production `JWT_SECRET` configuration and deployment-level controls were not inspected.
- Some previous student/teacher audit findings are now fixed in current source; this report records current code behavior, not an assurance of deployed production behavior.
