# Decisions

## 2026-12-10 — Cashback remains a conservative reference, not live automation

The UMR brochure is the source for package-specific attendance tiers and the Brand Guidelines are the source for visual identity. For Habit 24-Day, 13 sessions is left for manual review because the brochure does not assign a tier. The helper withholds calculations while required attendance evidence is pending or the tier/input is unlisted. No production calculation, eligibility decision, or payout is enabled until policy details and evidence requirements are resolved and verified.

## 2026-12-10 — Attendance evidence must not be inferred from a meeting click

A Zoom link click is not attendance. No Zoom verification integration is connected. Do not imply attendance from a join click or camera-on status. Facilitator-recorded checks and verified integrations require explicit evidence, secure processing, and auditability.

## 2026-12-10 — No fabricated operational records

Production screens show customer-appropriate empty states until real, authorized backend records exist. Browser-local team entries are clearly labelled preview-only and never feed production aggregates, attendance validity, or financial decisions.

## 2026-12-10 — Mobile member navigation has no bottom bar

The project owner selected the newer usability requirements while retaining the earlier explicit direction against mobile bottom navigation. Member navigation remains responsive page/sidebar navigation. The six destinations remain Home, Progress, Sessions, Rewards, Community, and Profile.

## 2026-12-10 — Database foundation is draft-only

The current schema/RLS migrations are local proposals, not applied migrations. They have not been executed or RLS-tested. Treat SQL parsing as syntax validation only, not evidence of database behavior or production readiness.
