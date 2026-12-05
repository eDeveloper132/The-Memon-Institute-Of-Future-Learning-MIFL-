---
id: 196
title: Fix Messaging and Sanity Issues From PHR 191
stage: green
date: 2026-12-05
surface: agent
model: Gemini 4 Neon
feature: messaging-sanity
branch: main
user: DELL
command: analyze PHR 191 and fix messaging and Sanity issues
labels: ["messaging", "sanity", "security", "attachments", "read-receipts", "xss"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - services/sanity.service.ts
 - middlewares/upload.ts
 - services/messaging.service.ts
 - controllers/chat.controller.ts
 - routes/chat.routes.ts
 - routes/auth.routes.ts
 - routes/teacher.routes.ts
 - controllers/auth.controller.ts
 - controllers/teacher.controller.ts
 - controllers/student.controller.ts
 - socket.ts
 - public/protected/messages.html
 - public/components/ui-components.ts
 - tests/email.system.unit.test.ts
tests:
 - npm run build (tsc - 0 errors)
 - node --experimental-vm-modules node_modules/jest/bin/jest.js tests/email.system.unit.test.js (9/9 PASS, 100% mocked, no DB access)
---

## Prompt

```text
Analyze PHR general 191 and fix issues
```

## Response snapshot

Analyzed PHR 191 (`history/prompts/general/191-analyze-messaging-and-sanity.general.prompt.md`) and resolved all remaining Messaging and Sanity infrastructure issues across the portal:
1. **Sanity & Upload Hardening (`services/sanity.service.ts`, `middlewares/upload.ts`, `routes/auth.routes.ts`, `routes/chat.routes.ts`, `routes/teacher.routes.ts`)**: Replaced eager Sanity client initialization with lazy credential-validated initialization (`isConfigured()`), added `sanitizeFilename()`, `extractSanityAssetId()`, `isSafeAssetUrl()`, and best-effort `deleteAssetByUrl()` cleanup (on avatar replacement/removal, admin message deletion, and material deletion when unreferenced). Split strict 5MB image-only `avatarUpload` from 10MB `chatUpload`, added extension + MIME validation, and added `withUploadErrorHandling()` so upload errors return clean 400 JSON instead of HTML 500s.
2. **Centralized Messaging Authorization & Attachment Validation (`services/messaging.service.ts`, `controllers/chat.controller.ts`, `controllers/teacher.controller.ts`, `controllers/student.controller.ts`, `socket.ts`)**: Created batched `getAllowedContactIds()` (eliminating N+1 parent lookups and adding batch + course student/teacher contacts), enforced `canDirectMessage()` across REST chat, Socket.IO, Teacher, and Student messaging endpoints (preserving existing conversations), fixed `isGroupMember()` stringified ObjectId matching, and validated attachment URLs (max 5, HTTPS/Sanity only, blocking `javascript:`/`data:`).
3. **Unread Counts ObjectId Bug & REST Read Receipts (`controllers/chat.controller.ts`, `routes/chat.routes.ts`, `public/components/ui-components.ts`)**: Fixed `getUnreadCounts()` MongoDB `aggregate()` `$match` to cast `userId` to `ObjectId` and exclude own group messages (`sender: { $ne: userObjectId }`). Added `PATCH /api/chat/messages/read` and wired it into both `messages.html` and the Vercel serverless polling fallback (`ui-components.ts`).
4. **Frontend Chat Fixes (`public/protected/messages.html`)**: Escaped message text, sender names, and URLs to prevent XSS; added `.message-bubble-container` so admin message deletion updates the DOM immediately; added `activeChat` guard before file upload; fixed read-receipt tick updates (`data-msg-id` + `text-[#34b7f1]`).

## Outcome

- ✅ Impact: Hardened messaging authorization, fixed broken unread counts and Vercel read receipts, secured Sanity uploads and asset lifecycle cleanup, and closed chat XSS/UI bugs.
- 🧪 Tests: `npm run build` (`tsc`) passed with 0 errors; `tests/email.system.unit.test.js` passed 9/9 with full mocks (zero live MongoDB access).
- 📁 Files: Added `services/messaging.service.ts` and updated 13 existing files across services, middlewares, routes, controllers, socket, frontend UI, and unit tests.
- 🔁 Next prompts: Review `git status` / `git diff` and commit when ready to deploy to Vercel.
- 🧠 Reflection: Auditing PHR 191 caught high-impact production bugs that silent runtime failures hid—most notably string-vs-ObjectId mismatch in MongoDB `aggregate()` for unread counts and unvalidated `javascript:` attachment URLs.

## Evaluation notes (flywheel)

- Failure modes observed: String-vs-ObjectId mismatch in `Message.aggregate`, missing DM authorization, PDF/DOCX allowed as avatars, unescaped chat innerHTML, broken `.message-bubble-container` delete selector, and dropped `messagesRead` on Vercel polling fallback.
- Graders run and results (PASS/FAIL): `npm run build` PASS; `tests/email.system.unit.test.js` PASS (9/9).
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
