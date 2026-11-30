# BidMI Razorpay Adapter Mock Upgrade API Contract

This contract describes the **local loopback mock adapter workflow** currently implemented for backend integration and frontend contract work. It is isolated to the `RAZORPAY_ADAPTER_MOCK` execution class and is available only in a verified disposable PostgreSQL test runtime with the dedicated mock policy enabled. These routes do not authorize Razorpay Test Mode or live mutations. Production and ordinary test checkout flags do not enable them.

Base path: `/api/v1/billing`.

All Buyer routes require a valid BidMI access token, a Buyer organization context, `PROCUREMENT_ADMIN`, and a request organization derived from the authenticated token. The server ignores caller-provided tenant, plan IDs, amounts, provider IDs, billing dates, and credit values. JSON bodies are strict. Supply `Idempotency-Key` on quote, consent, and execution requests (up to 160 characters). Responses use the standard `{ success, data, message }` envelope.

## Availability extension

`GET /subscription/upgrade/availability` retains its existing `data` fields and adds `data.razorpayMockUpgradeAvailable` as a boolean. Example:

```json
{
  "success": true,
  "data": {
    "enabled": false,
    "quoteAvailable": false,
    "paymentAuthorizationAvailable": false,
    "providerMutationAvailable": false,
    "entitlementActivationAvailable": false,
    "eligibleTransitions": ["BASIC_TO_BUSINESS", "BASIC_TO_ENTERPRISE", "BUSINESS_TO_ENTERPRISE"],
    "supportedIntervals": ["MONTH", "YEAR"],
    "crossIntervalChanges": false,
    "platformApprovalForStandardUpgrade": false,
    "collectionMethod": null,
    "demonstrationPreparationAvailable": false,
    "razorpayMockUpgradeAvailable": false
  },
  "message": "Automatic upgrade availability"
}
```

The response field is advisory UI availability, not an authorization token. The endpoint remains authenticated and requires a Buyer with `PROCUREMENT_ADMIN`; it performs only the existing policy evaluation and read-only PostgreSQL disposable-cluster identity check. It performs no provider request or mutation. The field is `true` only when `isRazorpayAdapterMockExecutionConfigured(process.env)` passes and the live database identity matches the disposable database name, user, loopback address, port, PostgreSQL system identifier, and per-run marker. It is `false` for production, ordinary development, ordinary Razorpay Test Checkout, a disabled/missing dedicated policy, a non-loopback provider URL, external/live provider configuration, failed database verification, or missing runtime attestations. All quote, consent, execution, callback, status and reconciliation routes independently enforce the dedicated execution policy and database assertion.

The server-side policy environment names used by the dedicated runner are `NODE_ENV=test`, `BIDMI_TEST_TARGET_KIND=DISPOSABLE_POSTGRES_CLUSTER`, `BIDMI_TEST_DATABASE_URL`, `BIDMI_TEST_EXPECTED_DATABASE`, `BIDMI_TEST_EXPECTED_USER`, `BIDMI_TEST_EXPECTED_PORT`, `BIDMI_TEST_EXPECTED_SYSTEM_ID`, `BIDMI_TEST_INSTANCE_ID`, `BIDMI_TEST_NETWORK_ALLOWLIST=` (empty), `BILLING_MODE=mock`, `BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED=true`, `BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL=http://127.0.0.1:<port>/v1`, `BIDMI_RAZORPAY_ADAPTER_MOCK_WEBHOOK_SECRET`, synthetic `RAZORPAY_KEY_ID=rzp_test_<alphanumeric>`, and `RAZORPAY_KEY_SECRET`. Existing execution-gate environment variables for external replacement checkout, standard Razorpay Test Checkout and plan changes must remain disabled. The app's existing boot-time mock guard additionally requires `BIDMI_LOCAL_BILLING_FAKE_PROVIDER=enabled`, `BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL`, and `BIDMI_TEST_FAKE_PROVIDER_PORT`; these point to the same loopback fake server and do not enable external checkout.

## Dedicated local browser runner

From the repository root in PowerShell:

```powershell
$env:BIDMI_PHASE31_ONLY_GROUP = 'razorpay-mock-upgrade-workflow'
node backend/test/run-phase31-authenticated-browser.mjs
```

The runner creates a new `bidmi_test_*` PostgreSQL database/cluster and runs the isolated `prisma migrate deploy` path (including migration 118), seeds a fresh synthetic Basic Monthly Buyer and captured source-payment evidence, starts the local deterministic Razorpay HTTP fake and actual backend/frontend, and blocks outbound backend network requests. It creates the existing spec's expected `frontend/.playwright-auth/buyer-admin.json` only when that directory does not already exist, then removes the runner-owned directory during teardown. It refuses to overwrite pre-existing browser state. The loopback fake exposes `GET /__test__/state` with subscription/payment snapshots and provider mutation counts; `POST /__test__/capture` is a local-only captured-payment harness endpoint. The runner also invokes `backend/src/modules/billing/integration/razorpay-adapter-mock-upgrade.integration.test.mts` against the same disposable database setup; that integration exercises signed delayed capture webhook ingestion and persisted finalization assertions.

The existing `frontend/e2e/razorpay-mock-upgrade-workflow.spec.js` currently verifies authenticated desktop/mobile rendering and that the quote action is reachable when the Buyer upgrade action is present. It does not yet automate mandate Checkout, differential Checkout callback, webhook delivery, or final persisted browser-state assertions. The backend integration test is the end-to-end HTTP and PostgreSQL evidence for those stages; do not report the current Playwright spec as a full browser payment acceptance. Its flow uses the real backend response path, not Playwright route mocks.

## Frontend Checkout harness contract

The Razorpay mock flow calls its injected `openCheckoutHarness` callback with either `{ type: "authorization", operation }` or `{ type: "differential", operation, checkout }`. An authorization callback must return `{ razorpay_payment_id, razorpay_subscription_id, razorpay_signature }`; a differential callback must return `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }`. Values are only accepted after server-side HMAC and provider-resource verification. The Checkout `key`, `order_id`, integer-paise `amount`, and `currency` are read from the persisted operation; callers must not alter them. The present mounted Buyer page does not yet inject this local callback; the runner therefore does not claim browser-driven payment completion.

For delayed capture testing, the established backend integration fixture first submits the callback and confirms that the operation remains pending without authoritative capture-time provenance. It then posts the exact captured Payment as raw JSON to `/api/v1/billing/webhooks/razorpay-upgrade-mock`, with `X-Razorpay-Event-Id` and `X-Razorpay-Signature` set to the hex HMAC-SHA256 of those exact bytes using `BIDMI_RAZORPAY_ADAPTER_MOCK_WEBHOOK_SECRET`. The event is durably accepted, processed and deduplicated before the test asserts operation, payment, consumed-credit, source/replacement subscription, history and invoice-ledger state in PostgreSQL.

## Workflow

1. `POST /subscription/upgrade/razorpay/mock/quote` creates a server-calculated persisted quote.
2. `POST /subscription/upgrade/razorpay/mock/consent` records immutable consent bound to the quote fingerprint and Buyer.
3. `POST /subscription/upgrade/razorpay/mock/execute` creates the durable operation, reserves unused verified source credit, persists a replacement-create intent, and attempts one future-start replacement creation. An ambiguous provider result is recorded for reconciliation and never redispatched automatically.
4. The Buyer completes Razorpay-hosted mandate authorization for the returned replacement subscription. The client submits the Checkout callback fields to the authorization endpoint. The server verifies the HMAC and independently reads the replacement subscription before accepting authorization.
5. For positive payable quotes, authorization creates one durable differential Order and returns Checkout configuration only after the Order ID has been persisted. This Order is a separate payment and does not itself authorize the replacement subscription.
6. The client submits the differential Checkout callback. The server verifies the signature and reads the exact persisted Order, its linked payments, the captured Payment, and replacement subscription. Amount, currency, tenant, operation, quote fingerprint, replacement identity, capture timestamp, and payment attribution must match. Then it persists payment evidence, schedules source cancellation at cycle end, invokes the atomic local finalizer, and processes the synthetic invoice outbox.
7. Poll operation status or call the operation reconciliation endpoint after network loss. Duplicate valid callbacks are idempotent; cross-tenant operation access returns not found.

## Endpoints

### Create quote

`POST /subscription/upgrade/razorpay/mock/quote`

Headers: `Authorization: Bearer …`, `Idempotency-Key: <unique key>`.

Request:

```json
{ "destinationPlanCode": "BUSINESS" }
```

Only the initial Basic Monthly → Business Monthly scope is accepted. The source must have a current active subscription, an approved same-interval destination price, and exact captured source payment evidence. The returned `data` contains `id`, `quoteFingerprint`, `executionClass: "RAZORPAY_ADAPTER_MOCK"`, `expiresAt`, `consentRequired: true`, and server-calculated `snapshot` fields including source/destination plan and interval, amounts in paise, unused source credit, differential payable amount, currency, period/renewal dates, remaining cycles, and unresolved synthetic tax treatment. Quote expiry is 20 minutes.

### Record Buyer consent

`POST /subscription/upgrade/razorpay/mock/consent`

Request:

```json
{ "quoteId": "<uuid>", "quoteFingerprint": "<sha256 hex>" }
```

The server binds immutable consent to the authenticated Buyer, organization, quote fingerprint, execution class, and consent timestamp.

### Begin execution

`POST /subscription/upgrade/razorpay/mock/execute`

Request is the same `quoteId` and `quoteFingerprint` shape as consent. The persisted quote is revalidated for expiry, source subscription version and dates, source payment evidence, credit availability, destination mapping, and consent before the operation and provider intent are committed.

The result includes `operationId`, `status`, `executionClass`, replacement subscription ID when known, `authorizationUrl` when supplied by the provider, and provider-step journal. The server requires the provider-confirmed source period end to match the persisted quote before creating the replacement. Status begins at `REPLACEMENT_CREATED` on confirmed creation or `RECONCILIATION_REQUIRED` when the provider result is ambiguous.

### Complete replacement authorization

`POST /subscription/upgrade/razorpay/mock/operations/{operationId}/authorization/complete`

Request:

```json
{
  "razorpay_payment_id": "pay_…",
  "razorpay_subscription_id": "sub_…",
  "razorpay_signature": "<hex HMAC-SHA256>"
}
```

The fields are the Razorpay Subscription Checkout callback. The server validates the callback HMAC and fetches the exact replacement subscription; authorization alone is never treated as captured differential payment evidence. For zero payable, the server proceeds to safe source cancellation and finalization. Otherwise it returns status `AWAITING_PAYMENT` and a persisted Order-backed `checkout` object.

Checkout parameters:

```json
{ "key": "rzp_test_…", "order_id": "order_…", "amount": 12345, "currency": "INR" }
```

`amount` is integer paise. The configured mock test key is returned for local UI integration only; it is not a capability to transact with Razorpay.

### Complete differential Checkout

`POST /subscription/upgrade/razorpay/mock/operations/{operationId}/checkout/complete`

Request:

```json
{
  "razorpay_order_id": "order_…",
  "razorpay_payment_id": "pay_…",
  "razorpay_signature": "<hex HMAC-SHA256>"
}
```

The server verifies the HMAC and independently retrieves the persisted Order, linked Order payments, Payment, and replacement subscription. If the Payment resource does not expose a capture timestamp and no paid invoice timestamp is available, the callback remains pending; the server waits for the signed `payment.captured` webhook’s provider `created_at` timestamp. It never substitutes Payment `created_at` or local time. A successful response includes current operation state, invoice status/reference when available, and provider steps. Repeating the same successful callback returns the durable state without another collection.

### Read operation

`GET /subscription/upgrade/razorpay/mock/operations/{operationId}`

Returns only the requesting Buyer’s organization operation, including `operationId`, `status`, `lastErrorCode`, `executionClass`, replacement/order/payment/invoice identifiers, quote snapshot, steps, current plan/interval, and renewal date. Other tenants receive `404 UPGRADE_OPERATION_NOT_FOUND`.

### Reconcile operation

`POST /subscription/upgrade/razorpay/mock/operations/{operationId}/reconcile`

Empty JSON body. Performs provider reads for known IDs and advances durable payment/cancellation/finalization/invoice stages where verified evidence permits. It never repeats an ambiguous replacement-create, Order-create, or source-cancellation mutation. Returns the latest operation and a recovery hint when human investigation is required.

### Mock webhook ingress

`POST /api/v1/billing/webhooks/razorpay-upgrade-mock`

No Buyer token. Requires `X-Razorpay-Signature` (HMAC SHA-256 over the exact raw request body using the dedicated mock webhook secret) and `X-Razorpay-Event-Id`. The service stores an idempotent durable event before processing. Recognized captured-payment events must be attributable to a persisted operation/order and are passed through the same server-side provider verification and coordinator resumption. The signed provider event timestamp is a capture-time fallback only after fresh provider reads confirm the exact payment is captured and attributed. Duplicate event IDs are acknowledged as duplicates; conflicting payload hashes are rejected/quarantined.

## Operation states

`ACCEPTED` → `REPLACEMENT_CREATED` → `AUTHORIZED` → (`AWAITING_PAYMENT` → `PAYMENT_CAPTURED`) → `CANCELLATION_PENDING` → `SOURCE_CANCELLED` → `COMPLETED`.

Provider ambiguity moves the operation to `RECONCILIATION_REQUIRED`. Permanent mismatches are recorded against the step and do not advance financial state. Invoice issuance is synthetic ledger processing only; no legal invoice is issued.

## Error codes

HTTP status and the standard API error envelope apply. Relevant service codes include:

| HTTP | Code | Meaning / client action |
|---|---|---|
| 400 | `IDEMPOTENCY_KEY_REQUIRED`, `CHECKOUT_SIGNATURE_INVALID` | Correct request/callback; do not fabricate callback data. |
| 401 | `AUTHENTICATED_BUYER_REQUIRED` | Reauthenticate as an organization Buyer. |
| 403 | `WEBHOOK_EVENT_NOT_VERIFIED_OR_CLAIMED` | Webhook was not durably verified and claimed. |
| 404 | `RAZORPAY_ADAPTER_MOCK_EXECUTION_DISABLED`, `UPGRADE_OPERATION_NOT_FOUND`, `UPGRADE_QUOTE_NOT_FOUND` | Mock policy is disabled or resource is not visible to this tenant. |
| 409 | `QUOTE_CONSENT_EXPIRED_EVIDENCE_STALE_OR_SUBSCRIPTION_CHANGED` | Refresh availability and create a new quote/consent. |
| 409 | `UPGRADE_ALREADY_IN_PROGRESS_OR_CREDIT_RESERVED`, `UPGRADE_OPERATION_REPLAY_CONFLICT` | Fetch the existing operation; do not start another. |
| 409 | `UNEXPECTED_FULL_PRICE_COLLECTION`, `ORDER_IDENTITY_MISMATCH`, `PAYMENT_ATTRIBUTION_MISMATCH`, `PAYMENT_INVOICE_ATTRIBUTION_MISMATCH`, `CAPTURE_TIME_UNAVAILABLE` | Stop and reconcile; no upgrade promotion occurs. |
| 409 | `SOURCE_CANCELLATION_NOT_CONFIRMED`, `UPGRADE_STATE_NOT_AWAITING_PAYMENT` | Read/reconcile durable operation state. |
| 503 | `AUTHORIZATION_STATE_AMBIGUOUS` | Poll/reconcile; no provider mutation is retried. |

Additional errors are returned by strict route validation or the provider adapter. Clients must use the operation resource as the recovery source of truth instead of retrying payment or subscription mutations directly.

## Execution boundary and current limitations

The mock policy requires `NODE_ENV=test`, a disposable PostgreSQL target, an explicit dedicated flag, `BILLING_MODE=mock`, synthetic test-key-shaped credentials, and a loopback provider URL. Runtime adapter fetches are restricted to that exact loopback origin. Real external replacement upgrades remain separately disabled. Cross-interval changes, downgrades, other destination transitions, actual legal invoice issuance, and unapproved financial policies are out of scope.
