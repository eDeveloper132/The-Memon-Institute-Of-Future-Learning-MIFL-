---
id: 235
title: Audit Overall Grading System
stage: general
date: 2026-12-08
surface: agent
model: unknown
feature: grading-system
branch: main
user: DELL
command: general-audit
labels: ["grading", "exams", "assignments", "quizzes", "audit"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - history/prompts/general/235-audit-overall-grading-system.general.prompt.md
tests:
  - "No tests run; read-only review of grading models, controllers, routes, and portal views."
---

## Prompt

Audit overall grading system

## Response snapshot

Reviewed exam, assignment, and quiz grading paths across schemas, teacher/student/parent controllers, routes, and portal pages. Key findings: `createExam` omits `type` and `weightage` required by the Exam schema, so model validation prevents exam creation; quiz creation accepts class/batch scoping but persists only the course, while student access is course-wide; and parent versus student result pages use different letter-grade thresholds. `passingMarks` is validated but not part of the Exam schema, and `weightage` has no final-grade aggregation consumer. Positive controls include mark-range checks, exam cohort checks, assignment ownership/range checks, server-side quiz scoring, and stripping quiz answer keys from student payloads. The teacher portal has no quiz authoring page. No tests were run.

## Outcome

- ✅ Impact: Identified exam-creation, quiz cohort, grading-scale, and overall-weighting gaps without changing application code.
- 🧪 Tests: None run.
- 📁 Files: Created this PHR only.
- 🔁 Next prompts: Prioritize restoring exam creation and deciding the intended grading scale, quiz cohort contract, and weighted-final-grade policy.
- 🧠 Reflection: A unified grading experience requires consistent assessment contracts and shared grading rules across every audience.

## Evaluation notes (flywheel)

- Failure modes observed: Required exam fields are missing from the create endpoint payload; targeted quiz cohorts are not persisted; parent/student letter grades can disagree.
- Graders run and results (PASS/FAIL): Not run.
- Prompt variant (if applicable): n/a
- Next experiment (smallest change to try): Add mocked controller tests for exam schema/payload validity, quiz cohort visibility, and shared letter-grade thresholds.
