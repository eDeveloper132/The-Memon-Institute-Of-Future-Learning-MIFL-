---
id: 195
title: Fix Student Enrollment Received Notification Leak
stage: green
date: 2026-12-05
surface: agent
model: Gemini 4 Neon
feature: notification-system
branch: main
user: DELL
command: fix enrollment application received notification showing on student portal
labels: ["notifications", "enrollment", "student", "ux-fix"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - controllers/enrollment.controller.ts
 - controllers/student.controller.ts
tests:
 - npm run build (tsc - 0 errors)
---

## Prompt

```text
student is logged-in and enrollment request received notification shows on student portal why fix it
```

## Response snapshot

Identified why `"Enrollment Application Received: ..."` appeared in the logged-in student's in-app notification bell: `applyForEnrollment` in `controllers/enrollment.controller.ts` called `NotificationService.send()` to the acting student (persisting an in-app bell notification and firing a socket alert right after the student clicked Apply), and the same self-notification pattern existed in `cancelEnrollmentRequest`, `enrollCourse`, and `submitAssignment`. Fixed all four so the acting student receives an email-only receipt via `mailService.sendMail()` (respecting `notificationPrefs.email`) with clear wording (`Enrollment Application Submitted`) and ZERO noisy in-app bell notifications, while Admins, Teachers, and Linked Parents continue receiving full in-app + email notifications, and the Student's bell only receives genuine updates from others (e.g., `"Enrollment Request Approved"` / `"Denied"`). Verified with `npm run build` (0 TypeScript errors).

## Outcome

- ✅ Impact: Eliminated confusing `"Enrollment Application Received"` (and other self-action) notifications from the Student's in-app notification bell while keeping email receipts intact.
- 🧪 Tests: `npm run build` (`tsc`) passed with 0 errors.
- 📁 Files: Updated `controllers/enrollment.controller.ts` and `controllers/student.controller.ts`.
- 🔁 Next prompts: Note that any already-persisted old notification in MongoDB can simply be clicked/dismissed in the bell UI (we did not touch live DB records).
- 🧠 Reflection: Self-initiated confirmation receipts belong in email (or immediate UI toast), not in the user's own unread notification bell.

## Evaluation notes (flywheel)

- Failure modes observed: Calling `NotificationService.send()` for the acting user created redundant unread in-app bell alerts alongside immediate UI toasts.
- Graders run and results (PASS/FAIL): `npm run build` PASS.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
