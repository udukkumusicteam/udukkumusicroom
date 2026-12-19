# Architecture

The repository currently contains a Next.js 15 App Router prototype with member and management route families. Production persistence, authentication, and server-side authorization are not yet connected.

## Layers

- `src/app/` owns routes and page composition. `/room/*` is the member portal; `/manage/*` is the team portal; `/login` and `/login/team` use Supabase Auth when environment configuration exists and expose clearly labelled UI-preview links otherwise.
- `src/components/ui/`, `src/components/member/`, and `src/components/manage/` are the intended homes for extracted reusable UI and portal-specific blocks. Existing pages are being split into these smaller units as the feature implementation proceeds.
- `src/lib/queries/` is the intended only seam for database reads/writes. Components must not import a Supabase client directly.
- `src/lib/format/` contains timezone/currency/date helpers; `src/lib/constants/` contains approved shared copy and package definitions; `src/types/` will contain generated database types after the schema is validated.
- `supabase/migrations/` is the source of the current local schema/RLS draft. No cashback calculation or payout implementation is currently connected to the UI.

## Current schema and meeting-provider status

Migrations `0001_core_schema.sql` and `0002_rls.sql` were manually applied to the isolated development Supabase project according to the project owner; the owner reported all 23 tables have RLS enabled and the member-role SQL test returned `member`. This was not an independent live database or full role-matrix test. Migration `0003_provider_neutral_meeting_links.sql` adds the provider-neutral `session_meetings` table and copies any existing links from the legacy Zoom table. It has not been applied to Supabase. Never edit or rerun the historical migrations; apply reviewed additive migrations only after testing them against a disposable database.

The member session query now reads provider-neutral meeting links. The old Zoom tables remain as legacy schema for rollback/data preservation. Google Meet is not integrated: there is no Google Workspace authorization, meeting creation, artifact ingestion, attendance verification, or camera-state verification. See `docs/GOOGLE-MEET-INTEGRATION-PLAN.md` for discovery gates and further implementation criteria.

## Preview data boundary

Team preview entries are browser-local (`src/lib/portal-demo-store.ts`) and are explicitly labelled. They are not operational data, cross-device data, or verified records. Attendance notes are not attendance evidence; payment references do not confirm payment; community drafts are not published. The cashback view is read-only. Never use this store for production authentication, authorization, attendance validity, or money decisions.

## Target production request path

Route/page → named portal component → `src/lib/queries/<domain>.ts` → Supabase server client/SQL RPC. Keep business decisions in reviewed database functions and immutable additive migrations, not React components. RLS is required in addition to server-side role checks. Untrusted webhook data must enter only through verified server/Edge Function handlers.

## Navigation

Member routes use responsive page/sidebar navigation with no fixed mobile bottom bar, as directed by the project owner. The team portal keeps its ten modules in a fixed rail; on narrow screens it becomes a slide-in navigation panel. Deep links should be represented by routes/search parameters, not transient-only modal state.
