# BID MI subscription and billing audit

**Audit date:** 25 October 2026  
**Scope:** Current local checkout at `J:\Iravya\Bidmi`; source and deployment configuration inspected without changing runtime state.  
**Status:** Phase 0 discovery complete; implementation not started.

## Executive summary

BID MI is an existing multi-tenant procurement SaaS application with plan-based entitlements and administrative plan management. It does not currently contain a customer subscription billing domain or Razorpay integration. A separate Iravya Procurement add-on subscription exists and must remain distinct from the core BID MI subscription.

The application can support a billing implementation without replacing authentication, tenant context, procurement modules, or its UI stack. The missing core pieces are price/version catalog, organization subscription lifecycle, Razorpay customer/subscription/payment linkage, signed webhook intake and durable processing, billing records and invoices, customer billing views, administrator billing operations, reconciliation, and billing-specific controls/tests/runbooks.

No prices, annual discount, trial policy, grace period, proration rules, GST treatment, invoice authority, or data-retention policy can safely be invented from the repository. Those are explicit product/finance decisions and are activation inputs. Live charging remains a separate release gate.

## Repository findings

| Area | Existing state | Billing implication |
|---|---|---|
| Frontend | React 19, Vite 8, React Router 7, Ant Design 6; buyer/vendor/platform portals and shared application styling exist. | Add routes/screens to the existing buyer and platform portals and reuse existing components. No billing/pricing customer flow was found. |
| Backend | Express 5, Node ESM, TypeScript 6, Zod 4; module routers mount below `/api/v1`. | Add a billing domain module and a public signed-webhook endpoint while preserving current middleware order and conventions. |
| Runtime | `.nvmrc` and backend Docker image use Node 24; package engines require `>=24 <25`. | Node 24 is an LTS line at audit time; retain the pinned major and verify the actual production runtime before release. |
| Data | PostgreSQL through Prisma 7.8 with a generated client; 76 existing migration directories. | Extend the current schema additively. Review generated SQL and migration lock behavior. Never reset an existing database. |
| Tenant model | `Organization.planId` references `Plan`; organization ID is in the auth context. Prisma tenant scoping and organization guards exist. | Store one authoritative core subscription owner per organization and enforce organization predicates at every customer billing lookup. Keep system billing records outside ordinary tenant interception only where intentionally designed. |
| Plan and entitlement | `Plan` has limits, feature booleans, `isActive` and `isInternal`. `planLimits` checks server-side quotas/features; `/api/v1/org-plan` returns usage. | Preserve existing feature keys and enforcement. Separate entitlement from payment state and define a controlled projection from subscription state to an effective plan. Existing admin plan CRUD is not price management. |
| Authentication and roles | Buyer, vendor, platform actor types; authenticated organization context, buyer/admin/platform guards, sessions and MFA are present. | Customer billing requires authenticated buyer organization admin. Platform billing operations require platform authorization. Webhooks are signature-authenticated machine requests, not user-authenticated routes. |
| Organization billing profile | Organization already has company name/address/state/pincode/phone/GSTIN fields and INR defaults. | Reuse where suitable but add a normalized, versioned billing profile/address snapshot for invoice correctness; do not silently change procurement contact semantics. |
| Existing subscription | `IravyaProcurementSubscription` is a separate, organization-linked catalog/service add-on with trial/status/limits. | Do not treat it as core billing or repurpose it; retain its independent lifecycle and naming. |
| Provider | No Razorpay package, keys, provider client, billing API, webhook route, or Razorpay environment variables found in manifests or env examples. | Add a narrow server-side provider adapter. Test mode only until a separately approved live release. Do not add secrets to frontend build variables. |
| UI/admin | Platform plan CRUD and organization plan assignment exist. No customer subscription dashboard, invoice/payment history, or billing metrics found. | Extend platform controls with audited subscription operations and build customer self-service under the buyer portal. Avoid arbitrary edits to historical financial records. |
| Jobs/ops | Cron jobs and mail infrastructure exist; there is no billing worker, durable billing event queue, reconciliation job, or billing alerts found. | Use durable database-backed webhook processing and retry-safe scheduled reconciliation. Queue/notification delivery must fit the current single-node/local-upload deployment constraints. |
| Tests/docs | Existing backend Node test runner and Playwright setup exist. Tests cover procurement, auth, tenancy, and Iravya add-on policy, not core billing. | Add pure domain tests, DB integration tests with an isolated test database, provider mocks, and Playwright customer/admin billing journeys before claiming readiness. |

### Relevant existing code

- `backend/prisma/schema.prisma`: `Plan`, `Organization`, `IravyaProcurementSubscription`, user/session and existing procurement/audit models.
- `backend/src/lib/planLimits.mts`, `backend/src/lib/orgContext.mts`: server-side quota and feature resolution.
- `backend/src/modules/org-plan/{router,controller}.mts`: authenticated buyer usage endpoint only.
- `backend/src/modules/platform/{router,service,controller,dto}.mts`: platform plan CRUD and organization administration.
- `frontend/src/config/planFeatures.js`, `frontend/src/components/PlanUsageCard/`: plan display and usage presentation.
- `frontend/src/views/Platform/Plans/`: plan metadata administration, without price or billing cadence.
- `backend/src/utils/mailer.mts`, `backend/src/jobs/`: reusable mail and scheduled-job patterns.
- `infra/docker-compose.yml`, `infra/scripts/validate-env-production.sh`: deployment and production environment validation to extend in a later release stage.

### Current checkout and evidence limits

The current checkout is on `main` tracking `origin/main`, but it has extensive pre-existing staged/unstaged user changes and untracked files. In particular, the Prisma schema/generated client, auth, platform service/API, procurement services, frontend routes/screens/styles, package locks, docs, and migrations are already modified. They were not created or reverted by this audit. Billing-related implementation must re-read the exact files immediately before editing and preserve these changes.

This was a source/configuration audit only. No database connection, migration state, production host, Razorpay account, live customer journey, or actual secret/configuration values were inspected. No tests/builds were run, and no production-readiness claim is made.

## Proposed architecture

```mermaid
flowchart LR
  UI[Buyer billing UI] --> API[Authenticated billing API]
  Admin[Platform billing UI] --> API
  API --> Domain[Billing domain and state transitions]
  Domain --> DB[(PostgreSQL via Prisma)]
  Domain --> RP[Razorpay server adapter]
  RP --> WH[Signed Razorpay webhook]
  WH --> Inbox[(Durable webhook inbox)]
  Inbox --> Worker[Idempotent processor and outbox]
  Worker --> DB
  Worker --> Mail[Existing notification and email infrastructure]
  Reconcile[Scheduled reconciliation] --> RP
  Reconcile --> DB
```

The database is the source of truth for organization ownership, selected catalog price, entitlements, invoice/payment history, and processed event IDs. Razorpay is authoritative for provider-side subscription/payment state; a verified provider event or server-side provider fetch is required before paid access is enabled. Browser callbacks only carry evidence to validate against server-created records and never grant entitlements themselves.

## Data model direction

Use the existing UUID conventions, Prisma/PostgreSQL, organization relation patterns, INR as an allowed currency (not a floating-point amount), UTC timestamps, immutable provider references, and append-only history/audit records. Prefer a small normalized model set that satisfies the lifecycle over creating every suggested entity as a separate table:

1. `BillingPlanPrice` (or equivalent price version): plan relation/code, interval, amount in minor units or fixed-precision Decimal, currency, tax mode, provider plan ID, active dates/status, immutable version. Do not edit a price referenced by a subscription; create a new version.
2. `OrganizationSubscription`: organization, price/version snapshot, lifecycle status, trial/period dates, cancel-at-period-end, provider customer/subscription IDs, optimistic version, idempotency key, timestamps. Enforce one current owner with a PostgreSQL partial unique index if multiple historical rows are retained.
3. `BillingProfile` and invoice address snapshot: legal name, GSTIN, email, address, state/place-of-supply, effective dates; invoice snapshots remain immutable when the profile changes.
4. `PaymentTransaction`/attempt and `BillingInvoice`/line items: provider IDs with uniqueness, amount/currency snapshots, explicit statuses, invoice number uniqueness, tax components and PDF metadata. Preserve financial references; refunds/credit notes are separate records.
5. `WebhookEvent` plus processing attempts: unique provider event/delivery identity where supplied, raw-body digest and minimally retained payload, signature-verification outcome, event type, attempts, state, timestamps, safe failure category. Never store secrets or expose payloads unnecessarily.
6. `SubscriptionStatusHistory`, `SubscriptionChangeRequest`, `AuditLog` linkage and an outbox/notification record where needed for reliable state changes and duplicate-free customer messages.
7. Usage counters/ledger only for metered billing or durable quota history not covered by existing counts. Do not duplicate existing current usage counts by default.

Model transitions explicitly and atomically. Provider calls must not be made inside long-running database transactions. Persist a pending operation/idempotency key before an external call; persist provider IDs/results in a short transaction. Handle ambiguous network outcomes by querying provider state with the same internal operation reference before retrying creation.

## API and security direction

Suggested customer resources under `/api/v1/billing`: public-safe plan/price listing; authenticated organization subscription summary; checkout/session initiation for a server-selected price; callback evidence verification; cancellation/change requests; billing profile; paginated payments/invoices and authorized invoice download. Suggested platform resources under `/api/v1/platform/billing`: plan prices, subscription lookup/actions, refund request/tracking, trial/contract actions, metrics, webhook failures, reconciliation and audit views. Reuse current module conventions and Zod validation.

The Razorpay webhook must be mounted with raw-body capture before JSON parsing for its route, verify `X-Razorpay-Signature` over the exact raw bytes using the webhook secret and a timing-safe comparison, then durably record the event before acknowledging it. Processing is asynchronous/retry-safe; duplicate and out-of-order events must not regress state. Do not trust client amount/plan/org/provider status. Resolve the organization only from a server-created provider reference. Require tenant admin authorization on customer actions and platform guard plus audit trail on platform actions. Add rate limits, safe errors, webhook replay/idempotency protection, least-privilege provider credentials and secret redaction.

## Repository-specific staged implementation plan

| Stage | Work | Exit evidence |
|---|---|---|
| 0. Discovery (complete) | Inventory repository, current tenancy/auth/plan systems, dependencies, migrations, deployment, missing billing, dirty-tree boundaries. | This document; no source/runtime mutation. |
| 1. Business rules and state machine | Confirm prices/cadence/annual discount, 30-day trial eligibility and conversion, grace/retry policy, upgrade/downgrade timing/proration, cancellation/access expiry, over-quota behavior, GST-inclusive/exclusive method and tax jurisdiction, invoice issuer/numbering, retention/refund rules. Specify allowed state transitions and effective entitlement mapping. | Approved decision table and finance/compliance sign-off; testable transition specification. |
| 2. Additive schema and migration | Add price versions, subscription owner/history, billing profile snapshots, payments/invoices, webhook inbox/attempts, and required indexes/constraints. Review SQL and data locking/backfill behavior; generate Prisma client without discarding pre-existing generated changes. | Prisma schema validates; SQL reviewed; isolated test DB migration and rollback/recovery notes; no production reset. |
| 3. Domain and provider adapter | Add typed Razorpay client boundary, test/live mode separation, idempotent checkout creation, callback verification, state machine, server-side entitlements, cancellation/change requests and transaction boundaries. | Unit/integration coverage for price authority, signatures, state transitions, duplicate/concurrent requests, tenant isolation, timeout ambiguity. |
| 4. Webhooks and operations | Raw-body signature route, durable inbox, replay/idempotency, outbox notifications, retry worker, provider/internal reconciliation, metrics and alerts. | Verified signature vectors, duplicate/out-of-order/failure integration coverage, retry/reconciliation runbook and observable backlog. |
| 5. Customer billing UI | Add pricing (only approved prices), trial eligibility, checkout disclosure/recovery, subscription/usage/status, billing profile, invoice/payment history, cancellation and renewal presentation to existing buyer portal. | Browser tests for paid/trial journeys, callback/webhook ordering, failures, access restrictions, responsive layouts and tenant invoice isolation. |
| 6. Platform administration | Secure price versioning, subscription lookup, audited trial extensions/contracts, refund tracking, event/reconciliation failure views, persisted MRR/ARR/churn definitions. | Role tests, audit assertions, financial metric fixtures and safe handling of irreversible provider actions. |
| 7. Verification and release preparation | Run focused tests, full backend tests/typecheck, Prisma validation, frontend lint/build, Playwright, isolated migration rehearsal, security review, test-mode Razorpay integration if credentials are available. Document environment settings, backups, deployment, rollback and alerts. | Exact passing commands/results, unresolved gaps, deployment and rollback guide. |
| 8. Test-mode release and separate live gate | Deploy only after user-controlled release process; verify test-mode lifecycle and operations. Live credentials/charging remain disabled until explicit approval and finance/compliance gates pass. | Live charging is not enabled by this plan. Separate explicit approval required. |

## Decisions required before customer-visible billing

The repository and pasted request do not establish these values/policies. The implementation must keep billing non-chargeable until they are supplied and recorded:

- Approved Basic, Business, Enterprise prices by monthly/annual interval, annual discount and whether Enterprise is quote-only.
- Whether the 30-day Basic trial is approved, eligibility/abuse rules, payment method requirement and post-trial entitlement behavior.
- Immediate versus scheduled upgrade/downgrade, proration/refund behavior supported by the selected Razorpay APIs, and downgrade-over-quota restrictions.
- Failed-renewal retry schedule, grace period, notification schedule, restrictions and restoration behavior.
- Cancellation timing, reactivation policy, retention period and deletion/export policy.
- Tax-inclusive/exclusive prices, GST classification/rate source, place-of-supply rules, invoice issuer, invoice numbering, credit note/refund treatment and authoritative invoice document. Obtain finance/compliance validation before production.
- Whether and how current organizations (including the default organization and manually assigned plans) map to paid, complimentary, internal, or grandfathered subscriptions. No silent entitlement conversion.
- Refund approval thresholds, platform administrator permission levels and MRR/ARR/churn definitions.
- Test-mode Razorpay account/webhook configuration and secure secret injection path; live account activation remains separate.

## Verification record

- Source discovery: completed for package manifests, lockfiles, TypeScript configs, Prisma schema/migrations, environment examples, auth/plan modules, portal routes, platform plan UI, jobs/mail and deployment files.
- Current lockfile dependency audit: no Razorpay billing SDK/dependency entries identified in package manifests; no billing variables found in checked environment templates.
- Git state: large pre-existing dirty tree detected and intentionally preserved.
- Database, provider credentials, live deployment, test/build commands, and billing journeys: not checked or executed.
- This document records an audit and plan only. It does not mark a billing feature or release criterion complete.

## Official technical references checked

- [Node.js release schedule](https://nodejs.org/en/about/previous-releases): Node 24 is an LTS line; keep the repository's existing Node 24 compatibility pin.
- [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/): validate the webhook signature against the raw request body and use the webhook secret.
- [Razorpay security checklist](https://razorpay.com/security/checklist/): provider-side amount/status must be verified from a trusted backend source and webhook signatures validated.
- [Prisma PostgreSQL Decimal and schema reference](https://docs.prisma.io/docs/orm/reference/prisma-schema-reference): use fixed-precision database numeric values for currency amounts; do not use binary floating point.
- [Prisma indexes](https://docs.prisma.io/docs/orm/prisma-schema/data-model/indexes): PostgreSQL partial indexes may be required for uniqueness across active/current lifecycle rows; review Prisma 7.8 compatibility and migration SQL before adoption.
