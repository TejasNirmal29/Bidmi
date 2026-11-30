# Phase 3A — Core Checkout and Procurement Trial Hardening

## Procurement behavior

`GET /api/v1/iravya-procurement/subscription` is now read-only. When no row exists it returns a `null` tier/limit/default industry and an empty catalog configuration; repeated reads do not insert a row. The shared feature-access lookup no longer upserts a default active trial. Creating a new trial remains disabled because duration, eligibility, quota, and post-trial behavior have not been commercially approved. Existing subscription rows are not updated, expired, deleted, or converted by this change. A platform-admin-provisioned active row continues to use its existing status and entitlements.

Organizations with no persisted subscription previously could receive an implicit trial through a GET or another feature operation. They now receive no new default access. This intentionally closes implicit trial provisioning; review the tenant/customer impact before deployment. No buyer trial-start endpoint is added while policy is unapproved.

## Core checkout API

Added protected `POST /api/v1/billing/checkout`. It runs the existing `authenticate` and `requireBuyer` middleware and requires the current organization-level `PROCUREMENT_ADMIN` permission. The repository has no separate billing permission today; confirm that this is the intended administrator grant before exposing the endpoint broadly.

The strict body accepts only an internal `planCode` and `interval`. `Idempotency-Key` is required as a request header. Organization identity comes only from the authenticated actor. The server resolves the current approved non-internal `PlanPrice`, approved policy entry, active organization, and creates or reuses the unique local `BillingCustomer` row for that organization. A provider customer ID is not required at checkout: Razorpay's create-subscription contract does not document `customer_id` as an input and returns the provider ID after authorization. A verified webhook later maps that ID under organization-scoped ownership checks.

The service validates the complete commercial policy and explicit test-mode flags before database/provider writes. Required runtime gates are `BILLING_PROVIDER_MODE=razorpay_test`, `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED=true`, `BILLING_RAZORPAY_TEST_APPROVED=true`, a nonempty `BILLING_RAZORPAY_TEST_APPROVAL_REF`, valid Razorpay test credentials, and a complete `BILLING_COMMERCIAL_POLICY_JSON` with an approved matching price and approved `subscriptionTerm.cycleCounts` for the selected `MONTH` or `YEAR` interval. `MONTH` permits 1–1200 cycles and `YEAR` 1–100 cycles. Without the term approval, policy JSON is invalid or checkout remains blocked. The repository does not select a default count. Live mode is rejected.

The internal subscription is transactionally created as `PENDING_AUTHORIZATION`; organization plan/entitlements are not changed. Existing current subscriptions block a new key, and the same key and same request reuse the row. The provider operation ledger reserves Core ownership and prevents repeated or ambiguous subscription-creation POSTs. Provider subscription ID is attached to the internal subscription after success. If the provider call is ambiguous, retry is blocked pending reconciliation. Provider success is not internal activation: only verified server-side authorization/webhook processing may transition status.

The response contains only Razorpay’s public key ID, provider subscription ID, pending status, and replay flag. It omits organization ID, amount, internal plan price ID, and provider plan ID. No frontend checkout/payment button was added.

## Known restrictions

- No approved commercial policy or PlanPrice is populated in this checkout; the endpoint therefore blocks before reservation/provider writes.
- Reuse of one Razorpay customer across distinct subscription lifetimes is not established by the documented create-subscription contract; provider-side deduplication is not assumed.
- A webhook arriving before the provider subscription reference is attached will fail closed as unknown and require replay/reconciliation; it cannot activate access.
- API contract was limited to the clearly specified plan-code/interval checkout operation because the source request ended during “Implement protected endpoints.” No unprovided cancellation, invoice, history, or billing-management endpoints were inferred.
- No Razorpay call or live payment was made.

## Related evidence

See `PHASE3A_MIGRATION_REVIEW.md` for the populated disposable database review and `PHASE3A_TEST_REPORT.md` for validation results.
