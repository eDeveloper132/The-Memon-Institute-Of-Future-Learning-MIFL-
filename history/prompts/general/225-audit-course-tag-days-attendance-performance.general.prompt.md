---
id: 225
title: Audit Course Tag Days Attendance Performance
stage: general
date: 2026-12-08
surface: agent
model: unknown
feature: none
branch: main
user: DELL
command: general-audit
labels: ["course-schedule", "attendance", "performance", "audit"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - history/prompts/general/225-audit-course-tag-days-attendance-performance.general.prompt.md
tests:
  - "No tests run; read-only review of PHR 224, implementation, and focused tests."
---

## Prompt

[224-course-tag-days-attendance-and-performance.general.prompt.md](file:///d%3A/MIFL/The-Memon-Institute-Of-Future-Learning-MIFL-/history/prompts/general/224-course-tag-days-attendance-and-performance.general.prompt.md) audit

## Response snapshot

Audited PHR 224 against the implementation and focused test coverage. The main feature claims are supported, including server-side tag-day enforcement and the teacher/student schedule metadata. Two correctness risks remain in performance reporting: student course metrics are derived from a recent-record query capped at 200 by default and 500 maximum, and the performance helper does not exclude future-dated records even though expected sessions only count through the current date. The session-count helper also silently stops counting after 1,826 days. No tests were run.

## Outcome

- ✅ Impact: Identified incomplete student history metrics, inconsistent inclusion of future records, and an over-five-year count limitation.
- 🧪 Tests: None run.
- 📁 Files: Created this PHR only.
- 🔁 Next prompts: Confirm intended attendance percentage semantics and future-date policy, then address the identified calculation risks.
- 🧠 Reflection: Schedule-aligned filtering alone is not enough to guarantee complete or temporally consistent performance summaries.

## Evaluation notes (flywheel)

- Failure modes observed: Performance summaries can be incomplete or include sessions beyond the elapsed schedule window.
- Graders run and results (PASS/FAIL): Not run.
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add focused cases for a course with more attendance records than the API limit and for a future-dated attendance record.
