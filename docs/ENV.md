# Environment variables

Use `.env.local` only for local development; it is ignored by Git. Set production values in the hosting provider's encrypted environment configuration. Never commit or paste secret values into chat.

| Variable | Purpose | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL used by browser and server clients | Public endpoint |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/legacy anon key | Public; RLS is still mandatory |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only privileged operations used by selected invitation/account/session/webhook actions | Secret; never use in client code or a `NEXT_PUBLIC_` variable |
| `ZOOM_WEBHOOK_SECRET_TOKEN` | HMAC validation secret for the legacy Zoom webhook endpoint | Secret; configure only when the Zoom webhook is intentionally enabled |
| `APP_BASE_URL` | Canonical application origin for email invite redirects | Public URL; use `http://localhost:3000` locally and the approved HTTPS app origin in deployment |

The team member invitation action requires an administrator's authenticated session, checks the administrator role on the server, and only then uses `SUPABASE_SERVICE_ROLE_KEY` to call Supabase Admin Auth. The key is not used for member profile reads or edits; those use the signed-in user's JWT and RLS. Do not configure the service-role key in any browser-visible setting.

For local setup, copy `.env.example` to `.env.local`, add the project URL and publishable key, and leave the service-role key blank until you intentionally enable administrator invitations. To enable invitations, obtain the service-role/secret key from the Supabase project API settings and place it only in `.env.local` or the deployment secret store. Configure Supabase Auth's redirect allowlist to include `${APP_BASE_URL}/login/update-password`.
