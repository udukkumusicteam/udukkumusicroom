# Architecture

The repository contains a Next.js 15 App Router portal. The isolated development Supabase project is connected for authentication and selected member reads, but it is not a production deployment and has not passed a full authorization/RLS matrix.

## Layers

- `src/app/` owns routes and page composition. `/room/*` is the member portal; `/manage/*` is the team portal; `/login` and `/login/team` use Supabase Auth when environment configuration exists and expose clearly labelled UI-preview links otherwise.
- `src/components/ui/`, `src/components/member/`, and `src/components/manage/` are the intended homes for extracted reusable UI and portal-specific blocks. Existing pages are being split into these smaller units as the feature implementation proceeds.
- `src/lib/queries/` and server actions under route/domain folders are the approved data-access seams. Components must not import an administrative Supabase client directly.
- `src/lib/format/` contains timezone/currency/date helpers; `src/lib/constants/` contains approved shared copy and package definitions; `src/types/` will contain generated database types after the schema is validated.
- `supabase/migrations/` is the source of the current local schema/RLS draft. No cashback calculation or payout implementation is currently connected to the UI.

## Current schema and meeting-provider status

Migrations `0001_core_schema.sql`, `0002_rls.sql`, and `0003_provider_neutral_meeting_links.sql` were manually applied to the isolated development Supabase project according to the project owner. The owner reported all original 23 tables have RLS enabled, the member-role SQL test returned `member`, and `session_meetings` has RLS plus the scoped SELECT policy. This is not a full authorization/RLS matrix or independent database audit. Migration 0003 adds provider-neutral meeting links and copies valid legacy links. Never edit or rerun historical migrations; apply reviewed additive migrations only after testing them against a disposable database.

The member session query now reads provider-neutral meeting links. The old Zoom tables remain as legacy schema for rollback/data preservation. Google Meet is not integrated: there is no Google Workspace authorization, meeting creation, artifact ingestion, attendance verification, or camera-state verification. See `docs/GOOGLE-MEET-INTEGRATION-PLAN.md` for discovery gates and further implementation criteria.

## Member management and remaining preview boundary

The Participants route now uses a Supabase-backed member manager (`src/components/manage/MembersManager.tsx`) with server actions for role-checked listing, administrator-only profile updates, and administrator-only email invitations. Invites use the Supabase Admin Auth API from the server with `SUPABASE_SERVICE_ROLE_KEY`; newly invited accounts receive the `member` role through the existing auth-user trigger. The service key is never sent to the browser. Invitation delivery still depends on Supabase Auth email/SMTP configuration.

Other team modules still use browser-local storage (`src/lib/portal-demo-store.ts`) and are not operational, cross-device or verified records. Attendance notes are not attendance evidence; payment references do not confirm payment; community drafts are not published. Cashback remains read-only. Do not use preview data for attendance or financial decisions.

## Target production request path

Route/page → named portal component → `src/lib/queries/<domain>.ts` → Supabase server client/SQL RPC. Keep business decisions in reviewed database functions and immutable additive migrations, not React components. RLS is required in addition to server-side role checks. Untrusted webhook data must enter only through verified server/Edge Function handlers.

## Navigation

Member routes use responsive page/sidebar navigation with no fixed mobile bottom bar, as directed by the project owner. The team portal keeps its ten modules in a fixed rail; on narrow screens it becomes a slide-in navigation panel. Deep links should be represented by routes/search parameters, not transient-only modal state.
