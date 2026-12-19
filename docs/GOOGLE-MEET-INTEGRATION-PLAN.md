# Google Meet integration plan

**Status:** design and verification plan only. No Google Meet integration is implemented or connected.

## Audit findings

The current code and draft schema are Zoom-specific in several places:

- `public.zoom_meetings`, `public.zoom_identity_mappings`, and `public.zoom_webhook_events` are declared in `supabase/migrations/0001_core_schema.sql`.
- `attendance_intervals.source` accepts `zoom_webhook` and `zoom_report` values.
- RLS policies, grants, and the updated-at trigger in `0002_rls.sql` refer directly to Zoom table names.
- Before this change, `src/lib/queries/member-sessions.ts` read `zoom_meetings` and its interval type named Zoom sources. The session-link query now reads provider-neutral `session_meetings`; the legacy attendance interval source values remain in the applied schema until a separately reviewed forward migration updates them.
- Historical migrations and some audit notes still mention Zoom because those objects are retained for data preservation/rollback, not because Zoom remains the product direction.
- `video_state_events` and cashback validity logic imply that video-on time could be verified, but there is no provider integration or evidence pipeline that establishes this.

The deployed development database has already had migrations 0001/0002 applied manually. **Do not edit or rerun those historical migrations against that project.** Any eventual schema adaptation must be a reviewed, additive forward migration and first tested against a disposable database.

## Recommended target design

Keep the application domain provider-neutral. A session has an optional meeting reference; a provider adapter is responsible for linking it to Google Meet and importing any available artifacts. Avoid baking Google-specific event semantics into the core attendance decision until the provider capabilities and account eligibility have been proven.

Potential domain concepts (names are illustrative, not a finalized migration):

- `session_meetings`: session ID, provider identifier, provider meeting ID/code, join URL, lifecycle timestamps, created/updated timestamps.
- Provider identity association: application user ID, provider identity, verification method and timestamp. Keep sensitive identity data server-only and minimize retention.
- Provider artifact/import records: source artifact ID, event/artifact type, occurred/received timestamps, verification/processing state, and a protected raw payload or a minimized normalized record where justified.
- Attendance evidence intervals/events: provider-neutral source enum such as `provider_artifact`, `facilitator_record`, or `manual_correction`; retain provenance and verification state. Provider evidence is evidence for review, not an automatic cashback decision.

Exact names, fields, indexes, retention, and RLS policies require a separate schema review. Do not create these tables or migrate production data as part of this planning document.

## Google Workspace discovery gate

Before implementation, the project owner must confirm with the Google Workspace administrator and official Google documentation:

1. Which Google account/Workspace tenant owns the meetings and whether the relevant API products are available for that tenant and account type.
2. Whether the intended account can create and manage meetings for the required sessions, and how OAuth consent, scopes, user authorization, and credential rotation will be handled.
3. What participant/session artifacts or reports can actually be obtained for the tenant, under what permissions, timing, retention and quotas. Do not assume a Zoom-style webhook exists or that a join URL exposes attendance data.
4. Whether participant identities can be reliably matched to portal accounts, what happens with anonymous/alternate Google accounts, and how mismatches or missing reports will be reviewed.
5. Whether any artifact contains camera/video state. Do not infer camera-on duration from participant join/leave records. If the API cannot support the approved evidence standard, mark video evidence unavailable and keep the case pending/manual; do not claim automatic verification.
6. Privacy, consent, data minimization, access, retention/deletion, incident handling, and audit requirements for participant metadata and raw artifacts.

Record the answers, API product/version, approved scopes, and administrator approval in an implementation decision before writing integration code. Never place OAuth client secrets or refresh tokens in browser code or repository files; use a trusted server/Edge Function secret store.

## Safe implementation sequence

1. **Discovery and proof of capability:** use a non-production Workspace account and minimal test meeting. Validate meeting creation/linking and artifact retrieval with no real member records. Save only redacted test evidence.
2. **Provider-neutral meeting links:** migration `0003_provider_neutral_meeting_links.sql` introduces a session-to-provider meeting-link read model, migrates any existing links as provider `zoom`, and applies scoped read-only RLS. Test this migration on a disposable database before applying it to the existing development project. Future provider identity/artifact tables should be separately designed only if a verified API source is approved.
3. **Trusted server adapter:** implement OAuth/token handling and artifact ingestion server-side only. Verify authenticity/integrity as supported by the approved API; make ingestion idempotent; validate event IDs and timestamps; reject replay/duplicate data; log minimally; never expose raw provider artifacts to browser clients.
4. **Identity and review workflow:** require an explicitly verified account mapping or a facilitator review path. Keep provider evidence and facilitator observations distinct; support disputes/corrections with reasons and audit history.
5. **Attendance policy gate:** have Udukku approve what constitutes valid attendance, including treatment of absent/late/early joins, duplicate identities, missing reports, connectivity gaps, and any video requirement. The current brochure-derived threshold is not proof that Google Meet can produce suitable video evidence.
6. **Financial firewall:** until policy and evidence are both approved and the reconciliation tests pass, do not calculate production eligibility, create payouts, or show a guaranteed amount. A meeting link click is never attendance.
7. **Test and rollout:** add automated SQL/RLS tests for member, facilitator, admin, and finance roles; adapter unit/contract tests; replay/idempotency tests; missing-artifact and identity-mismatch tests; audit and privacy checks. Pilot with synthetic/test data, then obtain explicit operational approval before any real-data rollout.

## Acceptance criteria before live use

- Workspace administrator has approved the integration, scopes, account ownership and data handling.
- Google Meet capabilities and artifact availability have been demonstrated for the actual tenant; no assumed webhook or camera signal remains undocumented.
- Provider credentials are server-side; least privilege, rotation and incident procedures are documented.
- Identity matching, RLS, audit logging, idempotency, retention/deletion and discrepancy review have passing tests.
- Attendance and cashback rules are approved by Udukku; the system fails closed to pending/manual review when evidence is missing or ambiguous.
- No meeting-click, attendance, camera, eligibility or payout claim is presented without the corresponding verified source and approved policy.

## Current limitation

The existing portal has a Zoom-specific query and schema, while Google Meet is not integrated. The member meeting-link display now reads the provider-neutral `session_meetings` table introduced by migration `0003_provider_neutral_meeting_links.sql`. This supports storing/displaying an approved meeting URL but is **not** a Google Meet API integration: no Google Workspace authorization, automatic meeting creation, artifact ingestion, attendance verification, or camera-state verification is implemented. The new migration has not yet been applied to the development Supabase project.
