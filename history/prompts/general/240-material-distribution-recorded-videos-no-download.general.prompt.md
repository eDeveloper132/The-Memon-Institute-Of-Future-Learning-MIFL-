---
id: 240
title: Add recorded video uploads to material distribution without video download
stage: general
date: 2026-12-10
surface: agent
model: gemini-2.5-pro
feature: none
branch: main
user: DELL
command: general
labels: [teacher-portal, student-portal, materials, inventory, video, no-download, security, csp]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
  - middlewares/upload.ts
  - middlewares/security.ts
  - routes/teacher.routes.ts
  - controllers/teacher.controller.ts
  - public/protected/staff/index.html
  - public/protected/student/course-files.html
  - tests/material.video.unit.test.ts
tests:
  - npm run build (tsc) -> PASS (0 errors)
  - npm test -- --runInBand tests/material.video.unit.test.ts -> PASS (1/1 suite, 6/6 tests, mocked/no live DB)
  - All 9 other isolated mocked Jest suites (pwa.setup, grading.system, stopwatch.activity, course.batch.enrollment, admin.portal.audit, portal.audit, email.system, socket.authz, role.service) -> PASS (9/9 suites, 84/84 tests, total 90/90 across 10 suites)
---

## Prompt

Make sure that inventory system (material distribution) of teacher portal can upload recorded videos also, and students can see those videos, but only for videos don't add download functionality in videos.

## Response snapshot

- **Upload Middleware & Route (`middlewares/upload.ts`, `routes/teacher.routes.ts`):** Added dedicated `materialUpload` middleware supporting recorded videos (`MP4`, `WEBM`, `OGV`, `MOV`, `M4V` — `video/mp4`, `video/webm`, `video/ogg`, `video/quicktime`, `video/x-m4v`) alongside PDFs, DOC/DOCX, and images up to 100 MB (keeping `chatUpload` restricted to 10 MB docs/images). Wired `POST /api/teacher/materials/upload` to `materialUpload.single('file')`.
- **CSP Media Playback Support (`middlewares/security.ts`):** Added `"media-src": ["'self'", "https:", "blob:"]` so Sanity CDN `<video>` streams play without CSP blocks, and allowed YouTube/Vimeo/Google Drive embed hosts in `"frame-src"`.
- **Material Controller Classification (`controllers/teacher.controller.ts`):** Added `inferMaterialType()` so uploaded video files are always stored as `type: 'video'` (preventing accidental `'pdf'` fallback), updated `uploadMaterialAsset` to return `materialType`, hardened `uploadMaterial` validation and video notification copy, and preserved `type: 'video'` on metadata-only edits in `updateMaterial`.
- **Teacher Inventory / Material Distribution UI (`public/protected/staff/index.html`):** Enabled recorded video file uploads (`.mp4,.webm,.ogv,.mov,.m4v`) plus a **Recorded Video URL** toggle (gracefully handling Vercel's 4.5 MB serverless body limit for large HD lectures), auto-detected material types on save/edit, added `Recorded Video` badges/icons, and replaced the download link on video items with a no-download **Watch** preview modal.
- **Student Course Materials UI (`public/protected/student/course-files.html`):** For video materials (`type === 'video'` or video file extension), removed all download links/buttons and rendered a **Watch Video** button opening an inline stream-only modal (`controlsList="nodownload"`, `disablePictureInPicture`, right-click `contextmenu` blocked, plus clean iframe support for YouTube/Vimeo/Drive lecture links). Non-video resources (PDF, DOC, DOCX, etc.) keep their existing download button unchanged.
- **Verification:** Added 6 isolated mocked tests in `tests/material.video.unit.test.ts`; verified `npm run build` (`tsc`, 0 errors) and all 10 isolated mocked Jest suites passing (90/90 tests, 0 live DB calls).

## Outcome

- ✅ Impact: Teachers can upload and distribute recorded videos from Inventory (Material Distribution), and students can watch them inline with download controls disabled strictly for videos while retaining downloads for PDFs/documents.
- 🧪 Tests: `npm run build` passed (0 errors); 10 isolated mocked Jest suites passed (90/90 tests, 0 live DB calls).
- 📁 Files: `middlewares/upload.ts`, `middlewares/security.ts`, `routes/teacher.routes.ts`, `controllers/teacher.controller.ts`, `public/protected/staff/index.html`, `public/protected/student/course-files.html`, `tests/material.video.unit.test.ts`.
- 🔁 Next prompts: Optional direct-to-cloud signed video upload (e.g. Cloudflare Stream / Mux / S3 presigned URL) if teachers need direct browser uploads larger than Vercel's 4.5 MB serverless request limit without external video links.
- 🧠 Reflection: Updating Helmet's `media-src` directive alongside `<video>` playback prevents silent CSP media blocking in production, and keeping video classification enforced server-side guarantees download buttons are never mistakenly rendered for recorded lectures.

## Evaluation notes (flywheel)

- Failure modes observed: Initial `tsc` caught a missing opening parenthesis on `if` in `inferMaterialType`; CRLF line endings broke a multiline string literal assertion in `material.video.unit.test.ts` — both fixed immediately.
- Graders run and results (PASS/FAIL): `npm run build` (PASS), `tests/material.video.unit.test.ts` (PASS — 6/6), 9 existing isolated suites (PASS — 84/84).
- Prompt variant (if applicable): N/A
- Next experiment (smallest change to try): Add an optional client-side file-size indicator next to the selected video filename before upload so teachers immediately know when to use the Recorded Video URL tab on Vercel.
