---
id: 219
title: Add Print Export Button to Every Admin Portal Table
stage: general
date: 2026-12-07
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general-implementation
labels: ["admin-portal", "export", "print", "tables", "ui-components"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - public/components/ui-components.ts
  - public/components/ui-components.js
  - public/protected/admin/students.html
  - public/protected/admin/teachers.html
  - public/protected/admin/parents.html
  - public/protected/admin/departments.html
  - public/protected/admin/enrollment-requests.html
  - public/protected/admin/fees.html
  - public/protected/admin/student-attendance.html
  - public/protected/admin/teacher-attendance.html
  - tests/admin.portal.audit.unit.test.ts
tests:
  - "npm run build (tsc) -> PASS (0 errors)"
  - "npm test -- --runInBand tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (6/6 suites, 60/60 tests)"
---

## Prompt

Add export button in every table in admin portal to export as a print.

## Response snapshot

Added a unified, popup-blocker-safe **Export / Print** toolbar and print engine to every table in the Admin Portal:

1. **Shared Admin Table Print Engine (`public/components/ui-components.ts` -> compiled `public/components/ui-components.js`)**:
   - Exported `extractTablePrintData`, `buildPrintableTableHtml`, `exportTableAsPrint`, and `initAdminTablePrintExports`.
   - Automatically detects every `<table>` and `[data-printable-table]` container on `/protected/admin/*` pages (plus dynamically added tables via `MutationObserver`) and injects a clean toolbar bar above each table with an **Export / Print** button (hidden in `@media print`).
   - Strips `Actions` columns, skips full-width loading/empty `colspan` rows, extracts selected option text from inline `<select>` elements, escapes all content via `escapeUiHtml`, and prints via a hidden same-origin `<iframe>` (avoiding browser popup blockers and complying with Helmet CSP).
   - Generates executive-ready MIFL printouts with report title, timestamp, record count, active page filters/date, repeating `<thead>`, clean borders, and zebra striping.

2. **Admin Portal Table Metadata & Attendance Log Tables**:
   - Added explicit `data-print-title` attributes to all 6 standard admin tables (`students.html`, `teachers.html`, `parents.html`, `departments.html`, `enrollment-requests.html`, `fees.html`) and bumped `/components/ui-components.js?v=1.7` to prevent stale browser caching.
   - Added `data-printable-table`, `data-print-columns`, `data-print-row`, and `data-print-cell` markup to both `student-attendance.html` and `teacher-attendance.html` so their `#logTable` logs also receive the Export / Print button and export as structured multi-column tables.

3. **Verification**:
   - Added isolated unit tests in `tests/admin.portal.audit.unit.test.ts` verifying XSS escaping in `buildPrintableTableHtml`, `Actions` column removal, `colspan` placeholder row skipping, and `[data-printable-table]` extraction.
   - `npm run build` (`tsc`) passed with 0 errors; all 6 isolated mocked Jest suites passed (`6/6` suites, `60/60` tests); 0 inline HTML `on*=` attributes across all 8 modified admin HTML pages.

## Outcome

- ✅ Impact: Every table and attendance log across the Admin Portal now features an **Export / Print** button that produces clean, filter-aware, print/PDF-ready MIFL reports without triggering popup blockers.
- 🧪 Tests: `npm run build` PASS (0 errors); 6 isolated mocked Jest test suites PASS (60/60 tests).
- 📁 Files: `public/components/ui-components.ts`, `public/components/ui-components.js`, `public/protected/admin/students.html`, `public/protected/admin/teachers.html`, `public/protected/admin/parents.html`, `public/protected/admin/departments.html`, `public/protected/admin/enrollment-requests.html`, `public/protected/admin/fees.html`, `public/protected/admin/student-attendance.html`, `public/protected/admin/teacher-attendance.html`, `tests/admin.portal.audit.unit.test.ts`.
- 🔁 Next prompts: Optional addition of CSV export alongside Print export, or user confirmation to commit/deploy.
- 🧠 Reflection: Centralizing the print engine in `ui-components.ts` with automatic DOM + `MutationObserver` attachment guarantees consistent behavior across all existing and future admin tables with minimal per-page markup.

## Evaluation notes (flywheel)

- Failure modes observed: None — TypeScript compilation and all 60 unit tests passed cleanly on the first run.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 6 isolated mocked Jest suites (PASS — 60/60), CSP inline `on*=` scan on all 8 admin pages (PASS — 0 matches).
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add an optional `Export CSV` button beside `Export / Print` in the same shared toolbar if spreadsheet downloads are requested.
