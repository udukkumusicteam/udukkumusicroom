# Supabase foundation — local migrations only

These migrations are a proposed new UMR schema based on the supplied project requirements and UMR brochure. They have **not** been applied to any Supabase project; no Supabase credentials/project were supplied. No existing production schema has been inspected or changed.

## Files

- `supabase/migrations/0001_core_schema.sql` — relational tables, foreign keys, useful indexes, timestamp fields, audit triggers, and the four package catalogue records copied from the brochure.
- `supabase/migrations/0002_rls.sql` — Auth-user profile/member-role provisioning, role helper functions, row-level policies, and deliberately restricted browser grants.

No participants, subscriptions, batches, sessions, attendance, payments, cashback runs, or payouts are seeded.

## Security intent

- A newly created Auth user receives a `member` role only. The browser cannot grant itself facilitator, admin or finance roles.
- Member reads are scoped to their own profile, attendance, sessions, payment, cashback and notification rows. Facilitators are scoped to their assigned batches/sessions. Finance and admin access is limited by table policies.
- Attendance changes are limited to a session's assigned facilitator or admin and are written to `audit_logs` by a trigger. Financial data changes are audited.
- Raw Zoom webhook payloads, Zoom identity mappings, cashback calculation/payout writes and audit inserts are not granted to authenticated browser clients; those are reserved for trusted server/Edge Function execution.
- Cashback policy versions have no seeded rule or effective date. The brochure rule helper remains disconnected from database runs and payouts.
- Records use UTC `timestamptz`; dates for monthly subscription periods are date values.

## Before applying anywhere

1. Create or identify an isolated development Supabase project. Do not point these migrations at the public website's database.
2. Inspect its schema and policies first and compare for collisions. These migrations use `create table if not exists` for some objects but are not a substitute for review or a production merge plan.
3. Install/use the Supabase CLI and run migrations against a local disposable Supabase instance; exercise member/facilitator/admin/finance RLS cases, signup provisioning, audit triggers, and maker-checker workflows.
4. Review SQL behavior in PostgreSQL and tighten role-specific column grants before staging. Then configure Edge Functions and secrets separately.

## Verification status

The workspace has no Supabase CLI, PostgreSQL client, Docker or database credentials. Both migration files pass a PostgreSQL grammar parse, but they are **not SQL-executed or RLS-tested** in this turn. The independent cashback helper unit tests and frontend build/lint pass. Do not treat the migrations as production-ready until they run cleanly and the database test matrix passes in a disposable Supabase environment.
