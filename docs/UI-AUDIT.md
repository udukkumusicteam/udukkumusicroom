# Portal UI and maintainability audit

**Audit date:** 2026-12-10
**Scope:** repository/source inspection, dependency audit, TypeScript/lint/unit/build checks, and HTTP route smoke checks. No real Supabase project or browser automation environment is configured; pixel-level desktop/mobile screenshot review was not possible.

## Executive result

The app is still a prototype, not a production-ready portal. The member session list, next-session card, and shareable session-detail view now have a Supabase query seam, but the other member views are mostly static. All team CRUD currently uses browser local storage and does not call the database. No real attendance reconciliation, payout, or production analytics flow exists.

## Findings

### Critical before using real data

1. **Authentication can be bypassed in unconfigured preview mode.** If both public Supabase environment values are absent, middleware intentionally allows portal routes and the login screen exposes direct portal links. This is useful for local visual review only; it is not access control. Configure Supabase, verify middleware role gates, and test RLS before real accounts/data.
2. **Draft database migrations are not runtime-verified.** The repository has two migrations; neither has been applied or RLS-tested in PostgreSQL/Supabase. The external build prompt's third migration/functions are not present. Supabase reads/auth therefore cannot be treated as production-ready.
3. **Team data is not backend data.** Participants, batches, sessions, attendance notes, payment references, community content, settings, and analytics are currently local-storage prototype records. They do not synchronize between devices/users and must not be used as real records.

### High product/functionality gaps

4. **Member feature set is incomplete.** Sessions have a query/list/detail path; the progress calendar/ring, batch weekday strip, attendance streak, cashback state timeline, payout history, community feed, and profile details/goals do not yet read backend data. Several dashboard metrics are static empty values.
5. **Team feature set is incomplete.** The attendance module is a note-entry form rather than session reconciliation; there is no provider-evidence-vs-facilitator comparison, bulk attendance marking, discrepancy queue, or audit drawer. The new session-link query is provider-neutral, but legacy Zoom schema objects remain until a forward migration is applied and any required data is preserved. Cashback is a read-only hardcoded table; there is no run review/second-person approval. Payments are not split into subscription receipts and payouts. Analytics are local record counts, and settings are ordinary local entries.
6. **Search and work queues are not implemented to spec.** Search only filters the current local module; there is no global participant/batch/session search. Rail counts and overview metrics do not represent verified outstanding work or drill into filtered queues.
7. **Several actions are still UI-only or incomplete.** Personal-goal actions do not save goals. Community entries do not publish. Settings do not update portal configuration. Attendance notes do not alter attendance validity. No destructive or financial action can safely execute against a backend yet.
8. **Business configuration is duplicated in UI.** Package names/prices and cashback bands are rendered as literal UI copy in addition to the brochure helper/constants. This creates drift risk; move display copy to a single approved source once the policy model is settled.

### Accessibility, reliability, and maintainability

9. **Keyboard/focus behavior needs work.** Mobile navigation sheets lack Escape handling/focus restoration, and modal forms do not implement a focus trap. Add automated keyboard and screen-reader checks.
10. **Local storage is weakly validated.** Parsed entries are trusted after only checking that each module value is an array; malformed records can break rendering. Storage quota/write failures have no user-facing recovery path.
11. **End-to-end coverage is missing.** Current tests cover five cashback-helper cases only. No auth journey, RLS matrix, route-state, local-storage failure, reconciliation, or browser-responsive tests exist yet. CI covers typecheck/lint/unit/build only; there is no SQL test job because a PostgreSQL-compatible test setup has not been established.
12. **Visual screenshot verification is outstanding.** The required 1440px and 390×844 screenshots have not been captured or inspected in this workspace. Current checks do not establish zero horizontal overflow, exact visual match, or full contrast compliance.

## Fixes made during this audit

- Sign-out now calls Supabase Auth before navigating away.
- Partial Supabase configuration no longer silently enables unprotected portal routes; only the fully unconfigured local case stays in preview mode.
- Accounts without a recognized role no longer bounce between member/team routes.
- Cancelled, rescheduled, or completed sessions now show their state instead of an inaccurate join-window reason.
- Unknown member/team paths now return 404 rather than silently rendering Home/Overview.
- Removed an empty cashback paragraph and improved several low-contrast small-text colors.
- Fixed the mobile sign-in screen’s portal switch and secondary-link spacing so the Member/Udukku team choices and password-reset/portal links no longer run together.
- Updated the PostCSS dependency tree using overrides; `npm audit` reports zero known vulnerabilities.

## Recommended order

1. Choose and run the actual schema in an isolated disposable Supabase/Postgres environment; add SQL/RLS tests and reconcile the schema/functions with the Udukku source documents.
2. Configure Supabase in a non-production project; implement and test member/staff role access, sign-in, sign-out, password recovery, and route/RLS denial cases.
3. Replace local-storage management operations with domain query/server-action modules; add loading/error/empty states and audit records.
4. Build attendance reconciliation first, then the member session verdict/evidence views, keeping provider evidence distinct from facilitator input.
5. Add versioned cashback run calculation/review/approval only after policy and evidence are approved; otherwise keep the member amount pending and do not create payouts.
6. Complete remaining member features, global search, work queues, audit drawer, payment ledger, and settings.
7. Add Playwright flows, SQL tests, screenshot checks at 1440px and 390×844, keyboard/focus tests, and verify no horizontal overflow.
