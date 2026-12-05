---
id: 197
title: Audit student portal
stage: explainer
date: 2026-12-05
surface: agent
model: GPT-6 Luna
feature: student-portal
branch: main
user: eDeveloper132
command: "Audit the full student portal and analyze which thing is needed and overall all things are great ??? which specific improvements needed ???"
labels: ["student-portal","audit","academics","ux","access-control"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - "reports/student-portal-audit.md"
tests:
  - "Static source review only; tests not run"
---

## Prompt

Audit the full student portal and analyze which thing is needed and overall all things are great ??? which specific improvements needed ???

## Response snapshot

Reviewed all student portal HTML views, student routes/controllers, shared navigation, and supporting schemas. Created a referenced report ranking academic-integrity, notice scoping, assignment, access-control, UX, and scaling issues, with strengths and a prioritized remediation checklist.

## Outcome

- ✅ Impact: Delivered a full student-portal audit report and targeted follow-up acceptance checklist.
- 🧪 Tests: Not run; the task was a static audit and no code was changed.
- 📁 Files: Added `reports/student-portal-audit.md`.
- 🔁 Next prompts: Address quiz answer secrecy, assignment submission authorization/integrity, and notice target scoping first.
- 🧠 Reflection: The portal has broad feature coverage, but multiple backend/UI mismatches make important functions unreliable and some academic data improperly exposed.

## Evaluation notes (flywheel)

- Failure modes observed: Quiz documents expose `correctAnswer`; submission updates accept uncontrolled fields; JWT omits `currentClass` while notice filtering relies on it; assignment file upload is UI-only.
- Graders run and results (PASS/FAIL): Static review complete; no tests run.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
