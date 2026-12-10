# Udukku Music Room portal — frontend

A responsive frontend foundation for the Udukku Music Room member and team portals. The brand palette, supplied logo artwork and Udukku language come from the documents provided for this project. No sample participant records, invented attendance figures or fake session schedules are displayed.

## Run locally

Requirements: Node.js 20+ and npm.

```sh
npm install
npm run dev
```

Routes:
- `/login` — member sign-in screen
- `/` — redirects to member sign-in
- `/room` — member Home
- `/room/progress`, `/room/sessions`, `/room/rewards`, `/room/community`, `/room/profile` — member sections
- `/manage` — management Overview
- `/manage/participants`, `/manage/attendance`, `/manage/batches`, `/manage/sessions`, `/manage/cashback`, `/manage/payments`, `/manage/community`, `/manage/analytics`, `/manage/settings` — management modules

The mobile navigation uses a slide-in menu; there is no fixed bottom tab bar. Empty states are shown when there is no connected data. Forms/actions are frontend-only and do not persist or authenticate.

## Confirmed visual references used

Udukku palette: Vivid Brown `#C13100`, Secondary Vivid Brown `#C44002`, Light Yellow `#FFF1C5`, Cream `#EDE9C5`, Light Orange `#FADFB5`, and Dark Azure `#082032`. Supplied logo artwork extracted from the Brand Guidelines is in `public/brand/udukku-logo-brown.png`. The guidelines identify HK Grotesk as primary typography, but the font file/licence was not supplied; the current frontend uses a system sans-serif fallback pending approved font delivery.

## Database foundation status

Local Supabase migrations and a role/RLS design are drafted in `supabase/migrations/`. They have not been executed or tested against PostgreSQL and have not been applied to any Supabase project. See `docs/DATABASE-FOUNDATION.md` before using them.

## Not implemented

- Supabase Auth connection, deployed database, verified RLS, APIs, data persistence, roles or authorization.
- Zoom meetings, webhook verification, attendance reconciliation or camera-state tracking.
- Production cashback calculations or payouts. A brochure-based helper and tests exist, but it is not connected to member records or payment workflows; no effective date is set.
- Production email/notifications, payment processing, reporting exports, or deployment.

The Source of Truth and Brand Guidelines contain decisions that must be confirmed before those systems are implemented. The Brand Guidelines are draft v0.1. The attached build prompt references absent design specs, SQL migrations, tests and screenshots; none were present in this checkout. This branch remains in the existing repository; no separate GitHub repository or production configuration has been created or changed.
