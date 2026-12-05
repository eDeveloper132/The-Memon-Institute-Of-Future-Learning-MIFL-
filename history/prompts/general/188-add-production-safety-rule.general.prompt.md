---
id: 188
title: Add Production Safety and Database Protection Rule
stage: general
date: 2026-12-05
surface: agent
model: Gemini 4 Neon
feature: none
branch: main
user: DELL
command: add project rule for production and database safety
labels: ["rules", "production", "database-safety", "vercel"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - GEMINI.md
tests:
 - Verified GEMINI.md content and rule discovery alignment
---

## Prompt

```text
Create a rule for yourself regarding this project that the data of this project is important so don't touch the original data of database and this project is deployed on vercel and currently in working so don't asume it like practice project.
```

## Response snapshot

Added a mandatory `CRITICAL: Live Production & Database Protection Rule (MANDATORY)` section at the top of `GEMINI.md` (the project-root rule file automatically loaded by Antigravity on every turn in this workspace). The rule explicitly prohibits touching, mutating, clearing, seeding, or running tests/scripts against the original MongoDB data, treats `.env` `MONGODB_URI` as live production data, requires backward-compatible schema changes (aligned with Constitution Principle VII), and enforces production-grade safety for the active Vercel deployment.

## Outcome

- ✅ Impact: Persisted a mandatory, always-active workspace rule in `GEMINI.md` protecting live production database data and Vercel deployment stability across all future sessions.
- 🧪 Tests: Verified `GEMINI.md` formatting, placement, and alignment with Antigravity rule discovery (`agy-customizations/docs/rules.md`).
- 📁 Files: Updated `GEMINI.md`.
- 🔁 Next prompts: Commit `GEMINI.md` along with pending fixes when ready.
- 🧠 Reflection: Placing project-wide safety rules directly in root `GEMINI.md` guarantees unconditional loading in both Antigravity and Gemini CLI without duplicating rules across multiple files.

## Evaluation notes (flywheel)

- Failure modes observed: None
- Graders run and results (PASS/FAIL): PASS
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
