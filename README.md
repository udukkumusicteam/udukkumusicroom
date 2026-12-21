# Udukku Music Room Team Portal

Next.js 15 App Router application backed by Supabase Auth, PostgreSQL, and server actions. The management portal includes overview, canonical participant management, attendance, batch operations, session scheduling, cashback workflows, payment workflows, structured Community messaging, and a sectioned Settings workspace.

## Development

Requirements: Node.js 20+ and npm.

```sh
npm ci
npm run dev
```

Copy `.env.example` to `.env.local` only for an isolated development Supabase project. Production URLs and keys are deployment secrets; never commit them. Without both public Supabase settings, non-production builds intentionally allow a UI preview without authentication. That preview is not a security boundary and must never contain real data. In production, protected routes fail closed when configuration is missing.

## Team routes

- `/manage` — live team overview metrics and module shortcuts
- `/manage/participants`
- `/manage/attendance`
- `/manage/batches`
- `/manage/sessions`
- `/manage/cashback`
- `/manage/payments`
- `/manage/community`
- `/manage/settings` — settings index; each section has its own route

`/room` and `/login` routes exist in this repository, but this handover audit does not certify the member portal for release. Do not start additional client-portal development as part of the Team Portal audit.

## Data and security boundaries

- The canonical participant is `public.participants.participant_id`; memberships, assignments, sessions, attendance, invoices and community recipient rows link to their owning records. Legacy user-based columns remain for compatibility and must not be treated as independent member identities.
- Browser code uses the Supabase anon key only. Admin/service keys are server-only. All writes that touch sensitive records must use authenticated server actions and database-enforced role/RLS rules.
- Google Meet is not connected or verified. Historical Zoom webhook handling is separate and must not be represented as Google Meet functionality or proof of camera-on attendance.
- Cashback policy and payout processing require approved policy/evidence. A draft or pending-review policy must not authorize a payout.
- Payment settings must use real, administrator-approved values. No UPI ID, bank account, tax treatment, gateway secret, or integration state is invented by this repository.
- Settings migration `0026` provides role-scoped, versioned configuration storage and scheduled effective-date activation. Several settings are currently records only and are not yet wired into each operational module; the Settings overview identifies this. Do not assume changing those values changes package/batch/attendance/invoice behavior until that module's runtime integration is complete.

## Migrations

Apply reviewed additive migrations in order using the target project's approved process. The repository owner reported applying migration `0025` (Community) and migration `0026` (Settings); this workspace cannot independently verify the target database. Migration `0027_net_refunds_in_invoice_balances.sql` corrects invoice balance calculations after confirmed refunds and still needs to be reviewed/applied to the target database. Never rerun historical migrations or execute an unreviewed migration against production.

## Quality checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Current automated unit coverage is limited to cashback calculation helper cases; passing these checks is not equivalent to Supabase RLS, data integrity, integration, or end-to-end workflow certification. See `docs/UI-AUDIT.md` and `docs/RUNBOOK.md` for the current status and external verification requirements.
