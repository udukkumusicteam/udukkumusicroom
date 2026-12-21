# Database foundation and verification status

`supabase/migrations/` is the repository's versioned schema history. Migrations through `0026_central_platform_settings.sql` are present; migration `0027_net_refunds_in_invoice_balances.sql` is a new additive view correction and has not been applied. The project owner reported applying `0025` (structured Community) and `0026` (central Settings); this audit has no direct database connection and cannot independently confirm migration history or deployed policies.

## Key sources of truth

- `participants.participant_id`: canonical participant identity; one auth user may link to one active canonical participant.
- `memberships`: effective-dated membership history, with package name/price snapshots preserved on financial records.
- `participant_batch_assignments`: effective-dated assignment history; transfer should close an old assignment and create a new one, not overwrite historical rows.
- `sessions` and `session_participants`: scheduled occurrence and roster snapshot.
- `attendance` and `attendance_intervals`: attendance decision and separate presence evidence. Joining a meeting is not camera evidence.
- `invoices`, `payments`, `refunds`: distinct invoice, confirmed transaction and refund records. `invoice_balances` is a read model; migration 0027 adds confirmed refunds back to open balance.
- `community_messages` and `community_message_recipients`: message content and intended recipient/read-state rows. Individual messages must remain scoped by recipient RLS.
- `platform_settings` plus version/schedule/activity tables: central settings records. Not every value is currently wired into operational modules.

## Security design

Supabase RLS is intended to be the authoritative data boundary. Server actions also validate current user roles. The built-in roles are member, facilitator, admin, finance and community_growth. Arbitrary custom roles are not supported. Direct table grants are restricted for sensitive data; security-definer functions must remain narrowly scoped, use a fixed search path, validate `auth.uid()` and enforce audience/role boundaries.

## Required live verification

This workspace has no SQL client or connected Supabase credentials. The following checks remain blocked and must be run against a disposable copy of the target database before production certification:

1. Confirm actual migration history and compare the deployed catalog against all migration files.
2. Run duplicate participant/auth link and orphan/missing foreign-key reports; investigate, do not auto-delete.
3. Verify membership, assignment, roster and session status consistency across effective dates and transfers.
4. Reconcile payments, partial payments, refunds, invoice balances and receipts using transaction rows.
5. Reproduce cashback calculations from a saved approved policy version and validate payout status separation.
6. Attempt direct reads/writes as unauthenticated, member, facilitator (assigned and unassigned), finance, Community/Growth and admin. Include nested/RPC calls and private individual messages.
7. Test concurrent schedule/publication and transaction paths; inspect indexes and query plans on representative data volume.
8. Confirm backups/PITR and restore procedures with the Supabase project owner.

Use approved backup, review and deployment procedures. Do not apply migration 0027 to production without balance verification on a disposable clone and an approved release window.
