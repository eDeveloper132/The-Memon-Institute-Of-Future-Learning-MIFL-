---
id: 207
title: Fix Admin Portal Audit Issues
stage: general
date: 2026-12-05
surface: agent
model: antigravity
feature: none
branch: main
user: DELL
command: "analyze this: 206-audit-admin-portal-connections.general.prompt and this: admin-portal-audit. Analyze approaches to fix issues and fix the issues."
labels: ["admin-portal", "security", "auth", "jwt", "xss", "referential-integrity", "audit-remediation"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - .gitignore
  - index.ts
  - middlewares/auth.ts
  - controllers/auth.controller.ts
  - socket.ts
  - controllers/admin.controller.ts
  - public/auth/signup.html
  - public/protected/admin/index.html
  - public/protected/admin/students.html
  - public/protected/admin/teachers.html
  - public/protected/admin/parents.html
  - public/protected/admin/departments.html
  - public/protected/admin/enrollment-requests.html
  - public/protected/admin/classes.html
  - public/protected/admin/courses.html
  - public/protected/admin/fees.html
  - public/protected/admin/notices.html
  - public/protected/admin/student-attendance.html
  - public/protected/admin/teacher-attendance.html
  - public/protected/admin/oversight/header.js
  - public/protected/admin/oversight/student.html
  - public/protected/admin/oversight/teacher.html
  - public/protected/admin/oversight/parent.html
  - tests/admin.portal.audit.unit.test.ts
tests:
  - npm run build (tsc — 0 errors)
  - npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts (5 suites, 43/43 tests passed, 100% mocked, zero DB access)
---

## Prompt

analyze this: 206-audit-admin-portal-connections.general.prompt and this: admin-portal-audit. Analyze approaches to fix issues and fix the issues.

## Response snapshot

Analyzed all P0–P2 findings in `reports/admin-portal-audit.md` and `history/prompts/general/206-audit-admin-portal-connections.general.prompt.md`, weighed production-safe approaches compatible with Vercel serverless hosting and live MongoDB data (zero live DB mutations or index builds), and implemented the complete remediation across auth, JWT/Socket revocation, admin controller integrity, and all 16 admin/oversight frontend files:

- **P0 Auth, Public Signup & Live Session Revocation:** Exported fail-closed `getJwtSecret()` in `middlewares/auth.ts` (invoked on startup in `index.ts` and used across `controllers/auth.controller.ts` and `socket.ts`, eliminating every `'secret'` fallback). Upgraded `authenticate` and `socket.ts` handshake to query live DB `User.findById(decoded.id).select('role status')` so suspended/inactive users are rejected immediately and role demotions take effect without waiting for 7-day JWT expiry. Locked down public `signup` to reject any non-student role with `403`, hardcode `role: 'student'`, and removed the role `<select>` from `public/auth/signup.html`. Fixed `/api/*` auth error responses so API calls always return `401` JSON rather than HTML redirects.
- **P0/P1 Roster & Referential Integrity:** Fixed `crudClasses.update` to allowlist mutable fields, enforce `runValidators: true`, and only run student `currentClass` reconciliation when `students` or `batches` is explicitly included in the PATCH payload. Updated `updateClassBatches` to preserve unbatched enrolled students while honoring batch removals and pulling moved students out of all other classes (`Class.updateMany({ _id: { $ne: id } }, { $pull: ... })`) to enforce the one-active-class invariant. Updated `deleteUser` to archive (`status: 'inactive'`, unset `currentClass`, `{ archived: true }`) whenever linked academic/financial records exist, and guarded `crudClasses.delete` / `crudCourses.delete` with `409 Conflict` when linked attendance, assignments, exams, or quizzes exist.
- **P1 Attendance, Fees & Deduplication:** Updated `manualRecordAttendance` to validate targets, auto-bind a student's `currentClass` when omitted, and perform idempotent `Attendance.findOneAndUpdate(..., { upsert: true })`. Added real `summary` metrics (`totalPending`, `totalOverdue`, `overdueCount`, `collectedThisMonth`, etc.) in `getPendingFees`, cohort targeting and same-month duplicate prevention (`409`) in `generateFeeVoucher`, and atomic `status: { $ne: 'paid' }` race protection (`409`) in `recordFeePayment`.
- **P2 Oversight, Notices & Frontend XSS Hardening:** Replaced N+1 queries in `getAllUsers` and `getParentOversightData` with batched `$in` queries, bounded admin queries with `parseAdminLimit`, returned `'N/A'` instead of `'0%'` when 0 attendance records exist, rejected mutually exclusive `all` + specific roles in `crudNotices.create`, added the "Generate Voucher(s)" modal + real KPI cards to `fees.html`, upgraded `notices.html` with explicit audience modes + class selector + live cohort preview, escaped all DB-rendered fields across all 15 admin/oversight HTML pages (verified zero inline HTML event handlers), and restored the missing XSS-safe `public/protected/admin/oversight/header.js` (un-ignored in `.gitignore`).
- **Verification & Honest Limitations:** `npm run build` (`tsc`) passed with 0 errors; 5 strictly isolated, 100% mocked Jest test suites (`43/43` tests, including 15 new tests in `tests/admin.portal.audit.unit.test.ts`) passed without touching live MongoDB. Explicitly flagged DBA-approved partial unique index on `EnrollmentRequest` and externalizing inline `<script type="module">` blocks to remove CSP `'unsafe-inline'` as staged follow-ups.

## Outcome

- ✅ Impact: Closed P0 public-signup admin privilege escalation, hardcoded JWT `'secret'` fallback, stale JWT/Socket session revocation, class metadata PATCH roster-wipe bug, destructive hard-delete orphaning, duplicate attendance/fee race conditions, missing oversight header module, and stored XSS sinks across all admin/oversight views.
- 🧪 Tests: `npm run build` (`tsc`, 0 errors) PASS; `npm test -- --runInBand tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts` — 5/5 suites, 43/43 tests PASS (100% mocked, zero DB access).
- 📁 Files: Modified `.gitignore`, `index.ts`, `middlewares/auth.ts`, `controllers/auth.controller.ts`, `socket.ts`, `controllers/admin.controller.ts`, `public/auth/signup.html`, and 15 admin/oversight HTML pages; created `public/protected/admin/oversight/header.js` and `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Review/approve DBA maintenance window to add a MongoDB partial unique index on `EnrollmentRequest(student, targetType, targetId)` for `status: 'pending'`, and plan externalizing inline `<script>` tags to remove `'unsafe-inline'` from `middlewares/security.ts`.
- 🧠 Reflection: Auditing `public/protected/admin/oversight/` revealed `header.js` was missing because root `.gitignore` had `*.js`, which would have broken all three oversight pages on load; explicit `!public/protected/admin/oversight/header.js` fixes both local and Vercel deployments.

## Evaluation notes (flywheel)

- Failure modes observed: Express v5 `req.params.id` typing (`string | string[] | undefined`) triggered strict Mongoose `_QueryFilter` overload errors under `exactOptionalPropertyTypes: true` until narrowed with `String(req.params.id || '')`; root `.gitignore` `*.js` pattern initially hid `public/protected/admin/oversight/header.js`.
- Graders run and results (PASS/FAIL): `npm run build` (PASS, 0 errors); isolated mocked Jest suites 5/5 (PASS, 43/43 tests); PowerShell grep for inline HTML event handlers in `public/protected/admin/**/*.html` (PASS, 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add a lightweight static-HTML asset check to CI ensuring every relative ES module import (`./*.js`) under `public/` exists and is tracked by git.
