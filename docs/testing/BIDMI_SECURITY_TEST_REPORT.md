# BIDMI Security Test Report

**Run date:** 2026-10-25  
**Scope:** Local development only. No production systems or commercial records were accessed or changed.

## Verified controls and limits

- Anonymous requests to buyer RFQ, buyer Iravya Procurement requests, and vendor Iravya sourcing APIs returned HTTP 401. Buyer and Vendor protected routes redirected to their login pages.
- Local health returned HTTP 200 and reported the API and database healthy.
- Backend unit suite passed 94/94, including selected organization-scope, vendor invitation/access, file ownership, auth-token invalidation, and mail-header guard tests. These tests do not replace authenticated live authorization checks.
- The project Playwright browser successfully launched visible Chrome. The Windows computer-use bridge still fails to initialize its kernel assets (`The system cannot find the path specified`).
- Three isolated visible browser contexts were prepared for Buyer, Vendor, and Iravya Vendor. At the last status check all remained on login routes. No authenticated module or business workflow is claimed as tested.
- No test transaction, invitation, quote, award, PO, upload, or email was created. Local SMTP is configured and was not confirmed to route to a test sink, so email-triggering actions were avoided.

## Backend dependency audit

After non-breaking `npm audit fix`, npm reports **22 vulnerable package instances: 21 moderate, 1 high, 0 critical**. This is the current audit result; application mitigations below do not remove the package advisories.

| Dependency path | Severity and advisory | Affected behavior / exploitability | Action and residual risk |
|---|---|---|---|
| `bidmi_backend > nodemailer@9.1.1` | High: [GHSA-v53p-9fqp-m79j](https://github.com/advisories/GHSA-v53p-9fqp-m79j). Also related Nodemailer advisories include [GHSA-6vj9-mwq6-2f5v](https://github.com/advisories/GHSA-6vj9-mwq6-2f5v). | The high issue is quadratic-time parsing of crafted address input (ReDoS). Reachability is limited to address headers supplied to the mailer; user-managed address fields have application length validation, but legacy/malformed database values also need bounds. Nodemailer 10.0.6 contains the upstream parser fix; Nodemailer 10 is a major version change. | Added a pre-parser guard to the shared `sendMailSafe` path. It caps each address/name string at 1,024 characters, aggregate address text at 4,096 characters, recipient/address parts at 100, and nesting depth at 5; malformed/oversized input is rejected with a generic application error. Four focused tests cover ordinary headers and the bounds. This reduces exposure through the guarded app path but is **not equivalent to upgrading the vulnerable parser** and the high audit finding remains open. No forced major upgrade was applied. |
| `bidmi_backend > @sentry/node@9.47.2 > @opentelemetry/*` | 19 moderate package findings, including [GHSA-8988-4f7v-96qf](https://github.com/advisories/GHSA-8988-4f7v-96qf) and [GHSA-qqmp-wf37-98f9](https://github.com/advisories/GHSA-qqmp-wf37-98f9). | The advisories concern baggage propagation memory growth and database username exposure through instrumentation spans. The latter is relevant when affected DB instrumentation emits spans. Local `.env.development` has no Sentry DSN; production DSN, instrumentation activation, and trace export configuration were not inspected, so production exploitability is conditional and unverified. | No forced Sentry/OpenTelemetry major upgrade. Keep instrumentation disabled unless needed; if enabled, avoid capturing sensitive database attributes and upgrade through a compatible Sentry/OpenTelemetry release plan. Residual moderate findings remain. |
| `bidmi_backend > exceljs@4.4.0 > uuid@8.3.2` | 2 moderate package findings: [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq). | The advisory affects specific UUID versions/modes when a caller supplies an external output buffer. Reviewed ExcelJS call sites use UUID v4 without a caller-provided buffer; the vulnerable usage was not observed in this application path. | No override or breaking ExcelJS change applied. Keep the transitive finding listed until upstream dependency resolution or a safe compatible update removes it. |

The package versions and paths above come from the local lockfile/npm dependency tree and the local `npm audit` result. Upstream fixed versions are advisory information, not evidence that this repository has been upgraded.

## Tests performed

- Backend `npm run typecheck`: passed.
- Backend `npm test`: 94 passed, 0 failed.
- Backend `npm run build:production`: passed.
- Frontend dependency audit: 0 vulnerabilities.
- The existing 16-case production-mode browser suite was not repeated in this phase.
- No active authenticated security checks were possible because the visible contexts remained unauthenticated. Cross-tenant IDOR/BOLA, role isolation, session expiry, MFA, CSRF, live injection, upload scanning, rate limiting, and concurrent write behavior remain unverified.

## Credential handling

Passwords previously exposed in chat were not reused or copied into these reports. No password or MFA code was entered by automation. The three browser contexts remain available for fresh manual login; current status is recorded in the Buyer, Vendor, and cross-portal reports.

## Assessment

Unauthenticated boundaries passed only for the explicitly listed routes. Security sign-off is **not established**: authenticated authorization paths were not tested and one high plus 21 moderate backend package findings remain. The Nodemailer guard is a bounded-input mitigation, not a dependency resolution. Production observability settings were not inspected.
