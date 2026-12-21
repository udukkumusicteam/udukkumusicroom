# Team Portal production audit status

**Audit date:** 2026-12-10
**Scope:** repository-level review of Team Portal routes, components, server actions, Supabase client boundaries, migration definitions, navigation, integration routes, tests, and production build. This is not a live database or production-environment certification.

## Executive result

**Not certified production-ready yet.** The Team Portal has real Supabase-backed workflows, but this audit sandbox had no Supabase URL/key, database connection, SQL client, deployed environment configuration, or browser automation. We could not verify production data integrity, execute RLS denial tests, or complete the cross-module workflows against a real database. Build success alone does not satisfy the requested production audit.

## Work completed in this audit

- Replaced the generic browser-local CRUD branch in the management shell and removed the unused `portal-demo-store`; this removes fake local module records and the misleading “clear all entries” action from Team Portal navigation.
- Removed the obsolete Analytics route/shortcut instead of presenting local-storage counts as analytics.
- Connected the top-bar notification control to the signed-in user's `notifications` rows, with per-row mark-read updates. Reads/writes remain subject to existing notification RLS.
- Fixed Community recipient display lookup to use the targeted participant query instead of the unrelated active-participant list.
- Removed server console logging of participant query errors to avoid leaking database messages/hints into application logs.
- Added migration `0027_net_refunds_in_invoice_balances.sql`: confirmed refunds reduce net receipts and reopen the invoice balance without changing historical transactions.
- Updated operational docs to remove outdated prototype descriptions and state the current verification boundary.
- Added production HTTP hardening headers (MIME sniffing, frame embedding, referrer, permissions, and HSTS controls) and disabled the `X-Powered-By` banner.

## Checks run

- `npm run typecheck` — passed.
- `npm run lint` — passed with no lint warnings after cleanup.
- `npm test` — passed, 5/5 tests. These test the cashback helper only; they do not test workflows or database behavior.
- `npm run build` — passed, including the client-secret scan.
- `npm audit --omit=dev` — 0 production dependency vulnerabilities reported (does not cover runtime misconfiguration or application logic).
- `git diff --check` — passed.
- Production build smoke request to `/login` returned 200 with the configured security headers. Additional production-server smoke requests to `/manage` on ports 3000 and 3001 returned 200. These unauthenticated responses do not validate protected server actions or database-backed rendering.
- HTTP smoke checks against local development server: `/manage`, `/manage/settings`, `/manage/settings/payment`, `/manage/community`, `/manage/participants`, `/manage/batches`, `/manage/sessions`, `/manage/attendance`, `/manage/cashback`, `/manage/payments`, and `/login/team` returned 200; `/auth/confirm` redirected as expected without credentials; the POST-only Zoom webhook returned 405 to GET. `/manage/analytics` is intentionally removed.

## Module-by-module status

| Area | Repository-level finding | Live verification |
|---|---|---|
| Overview | Uses a Supabase server action for counts; failures now use neutral wording. | Query and role matrix not tested against database. |
| Participants | Uses canonical `participants` IDs, role-checked server actions, enrollment and batch/member relations, and protected-detail workflows. Query is capped at 500; UI does not yet provide robust server pagination. | Duplicate/orphan scans and member/team role leakage tests blocked. |
| Batches | Uses `participant_batch_assignments`, active memberships, effective dates and historical assignments. | Counts/transfers/schedule workflows not exercised against live data. |
| Sessions | Session CRUD, batch linkage, roster sync, notifications, meeting links and delete workflow exist. Historical session deletion is intentionally destructive and has safeguards, but production behavior needs database verification. | No Google Meet integration; Zoom webhook is not equivalent. Session/attendance end-to-end test blocked. |
| Attendance | Supabase-backed records, verification states, intervals and review actions exist. Camera evidence is not inferred from meeting duration. | No live reconciliation or RLS test; E2E workflow blocked. |
| Cashback | Versioned policy/run/review/payout schema and workflows exist; unknown brochure tier remains manual review. | No active approved live policy or payout certification. Settings proposals do not activate payout rules. |
| Payments | Invoice, payment, proof, refund and dispute flows exist. Migration 0027 corrects refunded-balance math. | 0027 was applied and key catalog/security predicates were verified in production. No refunds exist to reconcile; no payment/refund lifecycle was exercised. |
| Community | Recipient rows, audience targeting, read state, scheduling, RLS functions and private replies are defined in migration 0025. | User reported 0025 applied, but privacy/recipient-targeting RLS tests are not independently verified. |
| Settings | Settings sections, role-checked read/write RPCs, immutable version/audit records and effective-date schedules are defined by migration 0026. | User reported SQL applied. Some configuration records are explicitly not wired to operational module behavior; team invitations/custom roles and live integration controls are incomplete. |
| Auth / access | Middleware checks Supabase user and role before protected routes; server actions perform their own role checks. Local unconfigured preview is intentionally non-production only. | Production env, redirects, cookie settings, role matrix, direct API/RPC attacks and sign-in recovery not independently tested. |

## Material remaining blockers

1. **Database and data consistency:** production SQL access was available for the payments/auth checks recorded below, but canonical uniqueness, participant/batch/session orphan records, and roster consistency were not audited. Run read-only duplicate/orphan diagnostics on a production snapshot and investigate before any repair.
2. **RLS and backend authorization:** live inspection covered financial table policies, invoice-balance view grants/draft filtering, role-helper definitions, user_roles RLS/privileges, and signup-review authorization. A member-context view read returned zero rows. This is not a full live matrix; test every action as admin, finance, facilitator, Community/Growth, member, and unauthenticated user through direct Supabase REST/RPC calls. The role enum has fixed built-in roles; arbitrary custom roles are not implemented.
3. **Cross-module settings:** package, batch, attendance, notification, client-dashboard and integration values can be stored, but not all operational modules consume them. Do not tell operators that saving these settings changes live module behavior.
4. **Team administration:** settings describe roles but do not provide a complete team invite/deactivate/resend/custom-role permission-management workflow.
5. **External integrations:** Google Meet OAuth/API, email provider and payment gateway are not verified/configured in this workspace. No credentials should be entered into frontend settings.
6. **Data management:** retention, backups/recovery and permission-controlled exports are not fully implemented or verified. Confirm Supabase backup/PITR configuration and recovery procedures with the project operator.
7. **Browser QA:** no Playwright/browser session was available for keyboard, screen-reader, modal focus, desktop/tablet/mobile overflow or screenshot verification. Local HTTP route responses are only smoke checks.
8. **Pagination/performance:** several action queries have fixed limits (for example participant lists 500, payment lists 500, community messages 250, session lists 500). Large operational datasets may be silently truncated; proper server-side pagination and workload/index profiling remain necessary.

## Database changes and live checks

- Migration `0027_net_refunds_in_invoice_balances.sql` was applied by the project operator to the production database during this audit. The SQL Editor reported success. Live catalog checks confirmed the refund trigger, refund-aware balance view, revised status function, `SECURITY DEFINER`, empty `search_path`, security barrier, and draft-invoice filter.
- Live aggregate checks found 0 confirmed refunds, 0 missing invoice links, 0 invoice/payment mismatches, and 0 confirmed over-refunds. The invoice status comparison returned no non-draft/non-cancelled rows; the invoice status count showed one draft invoice. Thus the migration reconciliation updated no historical invoice rows. The migration is additive and historical payment/refund records were not edited.
- Live financial RLS checks confirmed RLS enabled on invoices, invoice adjustments, payments, refunds, and refund requests; finance/admin write policies; participant-scoped read policies; no direct anon view access; authenticated view access. `user_roles` RLS allows self/admin reads and direct authenticated insert/update/delete privileges were false. The `has_role` and `is_finance_or_admin` helpers are `STABLE SECURITY DEFINER` with empty `search_path`; signup and signup-review functions were inspected and are admin-gated/member-only as appropriate. A temporary authenticated member context observed zero invoice-balance rows, consistent with the sole draft invoice being hidden; no financial rows were created or changed for this check.
- `supabase_migrations.schema_migrations` was absent, so production migration history is not independently recorded in the standard table. Record migration 0027 in the project’s deployment/change log. A refund lifecycle was not exercised because there are no test refunds and synthetic financial entries must not be created in production.
- The owner previously confirmed migrations `0025` and `0026` were applied; this audit did not independently verify those migration definitions beyond relevant live schema/function checks.

## Release recommendation

The audit remains **incomplete and is not production certification**. Static code checks and the financial migration’s production structure/RLS predicates were reviewed, but actual refund behavior, the full role/RLS matrix across modules, cross-module transactions, and live persistence are not end-to-end tested. Remaining blockers: test the payment/refund lifecycle in a disposable clone; exercise every role and transaction workflow with test accounts; verify other modules’ deployed migration/RLS state; verify integrations/configuration and backup recovery; add browser/E2E coverage plus keyboard, screen-reader, responsive, and runtime checks. Pagination/performance limitations and incomplete team administration noted above remain. No Client-Side Portal work was started as part of this audit.
