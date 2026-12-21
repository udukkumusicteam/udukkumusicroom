# Product and operational decisions

## Cashback policy remains conservative

The UMR brochure is the source for package attendance tiers. Habit 24-Day at 13 sessions remains manual review because the brochure does not specify that tier. Never invent percentages or payout amounts, and never infer camera-on time from join/leave events. The database has versioned policy/run/review/payout workflows, but a production-approved policy and end-to-end payout certification have not been verified in this audit.

## Google Meet is intended; no unsupported attendance inference

Google Meet is the intended provider. The repository contains a legacy Zoom webhook path and provider-neutral session links, but no verified Google Workspace OAuth/Meet integration or evidence source. A meeting link click or participant join/leave interval alone is not verified attendance or camera-on evidence.

## Preserve historical records and use canonical identity

`participants.participant_id` is the canonical participant key. Memberships, batch assignments, rosters, attendance, invoices and community recipients link to it. Transfers and policy changes are effective-dated/versioned; do not overwrite historical membership, attendance or financial facts. Financial corrections must be audited and use additive adjustments/refunds rather than deleting ledger history.

## No fabricated operational values

Use meaningful empty states where source data is absent. Do not invent UPI/bank details, package prices beyond approved brochure values, integration status, attendance, payout, or member records. Show external integrations as unverified until a real connection check succeeds.

## Settings are not automatically operational

Migration 0026 provides versioned, role-scoped settings storage and effective-date scheduling. Some sections are configuration records only and have not yet been wired into all runtime modules. Until each module reads and validates its setting source, operators must continue using the module's established source of truth.

## Verification and deployment safety

The project owner reported applying migrations 0025 and 0026. This audit workspace did not connect to the target database and cannot verify that claim. Migration 0027 is an un-applied additive invoice-balance correction. Use a disposable clone, backups, and a tested migration process before applying it to production.
