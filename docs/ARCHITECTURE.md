# Architecture and current verification boundary

The portal is a Next.js 15 App Router application using Supabase Auth, Postgres, RLS, server actions and client components.

## Layers

- `src/app/` defines team/member/auth routes, server actions and the Zoom webhook route.
- `src/components/manage/` contains Team Portal module interfaces; `src/components/member/` contains the existing member portal UI. This audit did not extend the client portal.
- `src/lib/supabase/` creates request-scoped Supabase clients using the public anon key. Administrative operations use server-only code and server-side secrets where required.
- `supabase/migrations/` contains the evolving relational schema, RLS policies and database procedures. Apply reviewed additive migrations; do not rerun historical migrations.

## Canonical data model

`public.participants.participant_id` is the canonical member identity. Memberships, effective-dated batch assignments, session rosters, attendance, invoices/payments, and community recipients should reference that ID and their owning entities. Legacy auth-user columns are retained for compatibility and must not become parallel sources of member identity.

Financial amounts are integer paise. Membership package snapshots and invoice rows preserve historical amounts. Attendance evidence, facilitator verification, cashback approval state, payment confirmation and refund state are separate concepts and must remain distinct.

## Roles and security

The built-in database roles are `member`, `facilitator`, `admin`, `finance`, and `community_growth`. Middleware gates protected route groups, but it is not a substitute for server-action authorization and Postgres RLS. The repository owner reported applying Community migration 0025 and Settings migration 0026; this environment did not connect to Supabase to inspect the deployed schema or execute role-denial tests. Custom module/action roles are not implemented.

Never expose `SUPABASE_SERVICE_ROLE_KEY`, webhook secrets, OAuth secrets, or gateway credentials in browser code, logs, URLs, or settings JSON. `.env.example` contains blank placeholders only.

## Integrations

The webhook endpoint is Zoom-specific and signature-verified. It does not establish Google Meet support. Google Meet OAuth, meeting-space management, attendance/camera evidence verification, payment gateway connectivity and outbound email-provider status are not verified. Do not claim these integrations are operational.

## Settings

Migration 0026 provides a role-scoped JSON settings store, version history, activity logs, and effective-date scheduling. Some saved settings remain informational/configuration records and are not yet read by the related operational modules. The Settings UI identifies this limitation. Package catalogue synchronization, custom role permissions, external integration controls, and several workflow preferences require future implementation before staff rely on those values operationally.

## Audit status

See `docs/UI-AUDIT.md` for completed checks, fixes, and release blockers. The latest local typecheck/lint/unit/build and route smoke checks passed, but database RLS, integrity, E2E, backup recovery, production environment and browser responsiveness have not been certified.
