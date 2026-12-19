# Operations Runbook

This runbook describes the current prototype boundary. No production attendance integration, Google Meet connection, attendance reconciliation, payment processor, or cashback payout is connected. The member link query is provider-neutral; legacy Zoom schema remains for preservation and has not been migrated in the dev project. See `docs/GOOGLE-MEET-INTEGRATION-PLAN.md` before applying migration `0003` or attempting provider integration.

## Local development

1. Install Node.js 20+ and npm.
2. Run `npm install`.
3. Run `npm run dev` and open the local preview URL.
4. Run `npm test`, `npm run lint`, and `npm run build` before sharing a change.

## Preview data

The team portal stores illustrative entries in browser local storage only. Use the Settings module to clear local preview entries. Clearing is irreversible for that browser. Do not enter real member, payment, or sensitive personal information in preview mode.

## Production work is intentionally blocked pending setup

- Do not run the draft migrations against a production or public-website database.
- Do not mark a session attended from a meeting-link click. Google Meet is not connected and no provider evidence is verified.
- Do not calculate or pay cashback from preview notes. Habit 24-Day attendance of 13 sessions remains manual review under the current conservative interpretation.
- Do not trust frontend route visibility for authorization. Secure authentication, roles, RLS testing, and server-side checks are required first.

## Month-end cashback, corrections, webhooks, and keys

No production procedure is defined yet because the required approved policy, executed/tested database functions, verified attendance source, payout controls, and secrets-management setup are not present. Document and review each procedure before enabling a live workflow; do not improvise it from preview behavior.
