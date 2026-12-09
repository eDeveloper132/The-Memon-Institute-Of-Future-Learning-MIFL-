---
id: 239
title: Resolve PWABuilder optional manifest info items
stage: general
date: 2026-12-10
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: [pwa, manifest, pwabuilder, verification]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - public/manifest.json
  - tests/pwa.setup.unit.test.ts
tests:
  - npm test -- --runInBand tests/pwa.setup.unit.test.ts -> PASS (1/1 suite, 5/5 tests, no live DB)
  - npm run build (tsc) -> PASS (0 errors)
---

## Prompt

Check these pwa warnings, if possible than fix this issue.

(Attached PWABuilder Action Items screenshot showing 0 errors, 2 yellow warnings [not expanded], and 4 blue optional info items: prefer PWA vs native app, `related_applications`, IARC rating ID, and `scope_extensions`.)

## Response snapshot

- Reviewed the 4 blue PWABuilder optional info items from the screenshot:
  1. Added `"prefer_related_applications": false` to `public/manifest.json` so browsers/stores explicitly prefer the PWA over a native app.
  2. Added `"related_applications": []` to `public/manifest.json` (valid W3C syntax when no separate native store app exists).
  3. Added `"scope_extensions": []` to `public/manifest.json` (valid W3C syntax when no external origins are extended).
  4. Left `"iarc_rating_id"` unset because it must be an official IARC certificate ID issued through Google Play Console or Microsoft Partner Center (fabricating an ID would fail store validation).
- Updated `tests/pwa.setup.unit.test.ts` to assert `prefer_related_applications`, `related_applications`, and `scope_extensions`.
- Noted that the screenshot also shows a `2` badge on the yellow warning tab (not expanded in the screenshot) and invited the user to share those 2 items if they want them fixed too.
- Verified `tests/pwa.setup.unit.test.ts` (5/5 passed) and `npm run build` (`tsc`, 0 errors).

## Outcome

- ✅ Impact: Resolved 3 of the 4 optional PWABuilder manifest info items cleanly without fabricating store credentials, and documented the official IARC rating requirement.
- 🧪 Tests: `tests/pwa.setup.unit.test.ts` passed (5/5); `npm run build` passed (0 errors).
- 📁 Files: `public/manifest.json`, `tests/pwa.setup.unit.test.ts`.
- 🔁 Next prompts: User can optionally share the 2 yellow warning items from PWABuilder if they want those addressed too.
- 🧠 Reflection: Never invent store-issued identifiers like `iarc_rating_id` just to silence optional info hints; only add spec-valid truthful manifest metadata.

## Evaluation notes (flywheel)

- Failure modes observed: None.
- Graders run and results (PASS/FAIL): `tests/pwa.setup.unit.test.ts` (PASS — 5/5), `npm run build` (PASS).
- Prompt variant (if applicable): N/A
- Next experiment (smallest change to try): Inspect and address the 2 yellow warning items if the user shares that PWABuilder tab.
