# Udukku Music Room

Udukku Music Room is a responsive member and team portal prototype for the Udukku online music practice community. This repository currently provides the UI, a browser-local team preview, a conservative brochure-derived cashback helper, and draft Supabase schema/RLS migrations. It is not connected to production authentication or data.

## Requirements

- Node.js 20 or later
- npm

## Run locally

```sh
npm install
npm run dev
```

Open the URL printed by Next.js. If Supabase URL and anon key are configured, login calls Supabase Auth and checks `user_roles` before routing. Without those environment values, real sign-in is unavailable; clearly labelled preview links remain for UI review and are not access control.

## Routes

- `/login` — member preview entry
- `/login/team` — team preview entry
- `/room` — member Home
- `/room/progress`, `/room/sessions`, `/room/sessions/[sessionId]`, `/room/rewards`, `/room/community`, `/room/profile` — member sections and shareable session detail
- `/manage` — team overview
- `/manage/participants`, `/manage/attendance`, `/manage/batches`, `/manage/sessions`, `/manage/cashback`, `/manage/payments`, `/manage/community`, `/manage/analytics`, `/manage/settings` — team modules

Member navigation uses responsive page/sidebar navigation, not a fixed bottom bar. The team portal keeps its modules in a fixed order, with a slide-in rail on small screens.

## Tests and quality checks

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

The existing cashback helper tests cover brochure tiers, manual review, and evidence-pending behavior. Tailwind CSS v4 is configured; the portal's visual styling is predominantly hand-authored CSS.

## Preview data and security boundary

Team entries are stored in the current browser's local storage and labelled as preview-only. They are not real member records, not shared across devices, and not reliable backups. Do not enter real personal or payment information. Attendance notes are not evidence; payment references do not confirm payment; community drafts are not published; cashback is a read-only brochure reference.

## Database foundation

`supabase/migrations/0001_core_schema.sql` and `0002_rls.sql` are draft local migrations. They have not been applied to a Supabase project or SQL-executed/RLS-tested. The syntax was grammar-parsed only. No production system or public Udukku website has been changed. See [`docs/DATABASE-FOUNDATION.md`](docs/DATABASE-FOUNDATION.md), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and [`docs/RUNBOOK.md`](docs/RUNBOOK.md) before any backend work.

## Branding

The supplied Brand Guidelines identify Hanken Grotesk and Bodoni FLF Italic. Their subset-embedded PDF fonts are included as assets with a full Hanken fallback for missing glyphs. The visual tokens and Udukku language are based on the supplied Brand Guidelines and UMR brochure.

## Production work still required

- Reconcile the proposed schema with the approved data model and source documents; run migrations in an isolated disposable Supabase/Postgres environment and verify the full RLS role matrix.
- Implement real Supabase Auth, server-side role checks, and route protection before real member data is used.
- Add verified attendance evidence integration and an auditable reconciliation workflow. A meeting click is not attendance.
- Resolve/approve cashback policy and evidence requirements before any production calculation or payout flow.
- Replace browser-local preview persistence with tested server queries/actions, audit visibility, and authorized RLS-protected records.
- Complete responsive/accessibility and end-to-end tests, and provide desktop/mobile screenshot evidence before release.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — application layers and planned query boundary
- [`docs/DECISIONS.md`](docs/DECISIONS.md) — dated policy and product decisions
- [`docs/RUNBOOK.md`](docs/RUNBOOK.md) — current safe operating boundary
- [`docs/ENV.md`](docs/ENV.md) — environment variables and exposure
- [`.env.example`](.env.example) — empty placeholders for the planned isolated Supabase connection
