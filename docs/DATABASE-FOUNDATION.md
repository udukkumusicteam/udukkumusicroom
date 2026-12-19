# Supabase foundation — local migrations only

These migrations define a proposed UMR schema based on the supplied project requirements and UMR brochure. The project owner reports manually applying both migrations to an isolated development Supabase project; no production system was modified. This repository session has not independently connected to or inspected the live project. The SQL remains unverified for production use.

## Files

- `supabase/migrations/0001_core_schema.sql` — relational tables, foreign keys, useful indexes, timestamp fields, audit triggers, and the four package catalogue records copied from the brochure.
- `supabase/migrations/0002_rls.sql` — Auth-user profile/member-role provisioning, role helper functions, row-level policies, and deliberately restricted browser grants.
- `supabase/migrations/0003_provider_neutral_meeting_links.sql` — additive provider-neutral `session_meetings` read model, scoped authenticated read policy, and copy-forward of any existing Zoom meeting links. The project owner reported applying it successfully to the development project and confirmed RLS plus its SELECT policy.

No participants, subscriptions, batches, sessions, attendance, payments, cashback runs, or payouts are seeded.

## Security intent

- A newly created Auth user receives a `member` role only. The browser cannot grant itself facilitator, admin or finance roles.
- Member reads are scoped to their own profile, attendance, sessions, payment, cashback and notification rows. Facilitators are scoped to their assigned batches/sessions. Finance and admin access is limited by table policies.
- Attendance changes are limited to a session's assigned facilitator or admin and are written to `audit_logs` by a trigger. Financial data changes are audited.
- Raw meeting-provider payloads, provider identity mappings, cashback calculation/payout writes and audit inserts are not granted to authenticated browser clients; these are reserved for trusted server/Edge Function execution.
- The current historical schema uses Zoom-specific meeting, identity and webhook table names. Google Meet is the desired provider, but no Workspace integration is verified. Do not modify or rerun the already-applied migrations; use a reviewed additive migration after the discovery and security gates in `GOOGLE-MEET-INTEGRATION-PLAN.md`.
- Cashback policy versions have no seeded rule or effective date. The brochure rule helper remains disconnected from database runs and payouts.
- Records use UTC `timestamptz`; dates for monthly subscription periods are date values.

## Before applying anywhere

1. Create or identify an isolated development Supabase project. Do not point these migrations at the public website's database.
2. Inspect its schema and policies first and compare for collisions. These migrations use `create table if not exists` for some objects but are not a substitute for review or a production merge plan.
3. Install/use the Supabase CLI and run migrations against a local disposable Supabase instance; exercise member/facilitator/admin/finance RLS cases, signup provisioning, audit triggers, and maker-checker workflows.
4. Review SQL behavior in PostgreSQL and tighten role-specific column grants before staging. Then configure Edge Functions and secrets separately.

## Verification status

The project owner manually ran both migrations and reported `Success. No rows returned`; they also reported all 23 public tables have RLS enabled and the authenticated-context query returned the member role. Those checks do not establish a complete role/policy matrix or production readiness. The portal's role lookup in the embedded preview returned Supabase error `42501`, and sign-in has not been verified from a standalone local/staging URL. Repeat the full test matrix in a disposable environment before relying on the schema.
