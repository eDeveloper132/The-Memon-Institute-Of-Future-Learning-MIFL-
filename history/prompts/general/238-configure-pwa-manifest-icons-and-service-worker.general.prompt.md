---
id: 238
title: Configure PWA manifest, icons, and service worker
stage: general
date: 2026-12-10
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: [pwa, manifest, service-worker, icons, ios, android, windows, vercel]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - public/manifest.json
  - public/browserconfig.xml
  - public/sw.js
  - public/offline.html
  - public/js/pwa-register.js
  - public/icons/android/*
  - public/icons/ios/*
  - public/icons/windows/*
  - index.ts
  - middlewares/security.ts
  - public/**/*.html (55 live HTML pages updated with PWA head tags & SW registration)
  - tests/pwa.setup.unit.test.ts
tests:
  - npm run build (tsc) -> PASS (0 errors)
  - npm test -- --runInBand tests/pwa.setup.unit.test.ts tests/grading.system.unit.test.ts tests/stopwatch.activity.unit.test.ts tests/course.batch.enrollment.unit.test.ts tests/admin.portal.audit.unit.test.ts tests/portal.audit.unit.test.ts tests/email.system.unit.test.ts tests/socket.authz.unit.test.ts tests/role.service.unit.test.ts -> PASS (9/9 suites, 84/84 tests, mocked/no live DB)
---

## Prompt

I added PWA BUILDER manifest and icons like IOS, ANDROID, and WINDOWS. Please set this pwa setup.

## Response snapshot

- Relocated the PWABuilder `android/`, `ios/`, and `windows/` icon sets (112 PNGs total) from repo root into `public/icons/{android,ios,windows}` so Vercel (`vercel.json` `includeFiles: "public/**"`) and Express serve them reliably without returning 404.
- Replaced the unserved root `manifest.json` with a complete `public/manifest.json` preserving all user-configured metadata (`MIFL OFFICIAL`, `MIFL`, `fullscreen` + `display_override`, `#ffffff`, `education`) plus explicit `id: "/"` and 114 verified icon entries (exact PNG dimensions across Android, iOS, and Windows, including separate `any` and `maskable` entries for Android `192x192` and `512x512`).
- Added `public/browserconfig.xml` referencing the Windows Start/Edge tile icons (`SmallTile`, `Square150x150Logo`, `Wide310x150Logo`, `LargeTile`).
- Added a production/auth-safe Service Worker (`public/sw.js`), self-contained offline fallback page (`public/offline.html`), and registration script (`public/js/pwa-register.js`). `public/sw.js` precaches only public shell assets and explicitly NEVER caches `/api/`, `/socket.io/`, `/protected/`, `/home`, or `/auth/`, falling back to `/offline.html` only when offline during navigation.
- Wired `index.ts` (lines 51–77) to serve `/manifest.json` (`application/manifest+json`), `/sw.js` (`Service-Worker-Allowed: /`, `no-cache`), `/browserconfig.xml`, `/offline.html`, `/favicon.ico`, and `/icons/*` before MongoDB middleware while keeping `/protected/**` strictly behind `authenticate` + `authorize`, and added explicit `"worker-src": ["'self'"]` and `"manifest-src": ["'self'"]` directives in `middlewares/security.ts` (lines 37–38).
- Injected standard Android/iOS/Windows PWA `<head>` meta/link tags and `<script src="/js/pwa-register.js" defer></script>` across all 55 live HTML pages under `public/`.
- Added isolated verification suite `tests/pwa.setup.unit.test.ts` (5 tests) and verified `npm run build` (0 errors) + 9/9 isolated Jest suites passing (84/84 tests, 0 live DB calls).

## Outcome

- ✅ Impact: Full cross-platform PWA support (Android, iOS, Windows, Vercel production) with verified icons, manifest, auth-safe service worker, offline fallback, and CSP/Express headers.
- 🧪 Tests: `npm run build` passed (0 errors); 9 isolated Jest suites passed (84/84 tests, 0 live DB calls).
- 📁 Files: Created `public/manifest.json`, `public/browserconfig.xml`, `public/sw.js`, `public/offline.html`, `public/js/pwa-register.js`, `tests/pwa.setup.unit.test.ts`; moved 112 icons to `public/icons/`; updated `index.ts`, `middlewares/security.ts`, and 55 HTML pages.
- 🔁 Next prompts: Optional install-app button in `<ui-navbar>` using `window.promptMiflPwaInstall()`, or commit/deploy to Vercel and test with PWABuilder / Lighthouse.
- 🧠 Reflection: Serving public PWA shell files before DB middleware and excluding authenticated/API routes from Service Worker caches prevents both cold-start latency on install checks and cross-session data leaks on multi-role portals.

## Evaluation notes (flywheel)

- Failure modes observed: Inline PowerShell node `-e` quote escaping failed once on HTML injection; immediately moved to a clean ESM scratch script which updated all 55 HTML pages cleanly with zero errors.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), 9 isolated Jest suites (PASS — 84/84 tests).
- Prompt variant (if applicable): N/A
- Next experiment (smallest change to try): Optionally surface an "Install App" button in `<ui-navbar>` / `<ui-public-navbar>` when `mifl:pwa-install-available` fires.
