# Environment Variables

No production Supabase project is connected. Keep all secret values empty in `.env.example`; populate `.env.local` only for an isolated development project when one is approved.

| Variable | Purpose | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL used by the browser/server client | Public project endpoint; safe to expose |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key, constrained by RLS | Public; never a substitute for RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | Trusted server-only administrative operations, if approved and necessary | Secret; server only; never import into client code |

The first two variables are listed for the planned connection but are not currently consumed by the application. The service-role key is not currently used. Never paste secrets into source control, browser-visible code, screenshots, or chat.
