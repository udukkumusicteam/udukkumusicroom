# Operations Runbook

## Current operating status

This repository contains database-backed staff workflows, but a complete production certification has not been performed. The repository owner reported applying migrations `0025` and `0026`; the audit sandbox has no connected Supabase credentials, SQL client, or production deployment access, so schema state, RLS behavior, data integrity, backup state, and external connections could not be independently checked. Treat production enablement as pending those verifications.

## Local checks

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Local development without Supabase credentials is an unauthenticated UI preview only. Never use it with real participant, financial, or attendance data.

## Migration and release controls

- `0027_net_refunds_in_invoice_balances.sql` adjusts invoice balance calculations to include confirmed refunds. Review and test it against a disposable copy before applying to a live database; it has not been applied in this audit.
- Do not edit or rerun historical migrations. Verify migration history and take the project's normal backup before any schema change.
- After migrations, run the role matrix for administrator, finance, facilitator, Community/Growth, and member directly against Supabase (including direct REST/RPC requests, not just UI visibility).
- Confirm database point-in-time recovery/backup configuration and test recovery through the organization's approved process. This repository does not configure backups.

## Integrations and financial/attendance operations

- Google Meet: not connected or verified. The Zoom webhook route is a separate legacy integration; it does not establish a Google Meet connection or verify camera-on state.
- Email: delivery depends on Supabase Auth/provider settings. A failed email must not alter an in-app published message.
- Payment gateway: not connected. Payment settings do not configure a gateway. Confirmed payment/refund records must be reconciled from the database before financial close.
- Cashback: use only approved policy versions and evidence. Do not treat a pending-review settings record as an active payout rule. The policy preview/configuration area is not the payout approval workflow.
- Attendance: session join/leave events are not camera evidence. Preserve facilitator verification and unresolved statuses.

## Settings

Settings are versioned and audited by `platform_settings`, `platform_setting_versions`, `platform_setting_schedules`, and `platform_activity_logs`. Admin-only, Finance-only payment, and Community/Growth-only communication access is enforced in the SQL RPC/RLS layer. However, several saved settings are not yet read by their corresponding module; the interface flags this and must not be represented as operational until integrated and separately tested.

## Incident response

Do not expose service-role keys in browser bundles, client logs, URLs, or issue reports. Revoke/rotate credentials using the project's secret-management process if exposure is suspected. Record relevant request IDs and sanitized error codes, not participant content or payment data. For data integrity issues, stop the affected workflow, preserve records, and use reviewed/audited corrections rather than deletion.
