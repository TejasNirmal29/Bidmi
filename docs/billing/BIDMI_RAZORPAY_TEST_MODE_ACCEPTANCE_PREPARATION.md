# BID MI — Razorpay Test Mode Acceptance Preparation

Date: 2026-11-26 (Asia/Kolkata)

## Executive decision

The accepted local synthetic workflow remains accepted for isolated synthetic testing. This review did not repeat it or modify provider configuration. A newly executed guarded, read-only Razorpay Test Mode check verified the six configured plan objects (6/6 HTTP 200) and their exact amount, currency, period and interval. The Test Mode credentials authenticated successfully. Plan responses do **not** prove that the configured merchant account ID belongs to the key.

**External Test Mode experiment: NO-GO for execution today.** A narrow draft scope and exact ceilings are prepared below, but account/key ownership has no retained independent evidence, the existing low-value plans do not exist yet, Razorpay's current FAQ says subscription add-ons are deprecated, and no provider-confirmed hard ceiling for an unexpected charge/renewal was established. The user has explicitly prohibited mutations in this task. No write, payment, cancellation, refund, webhook event, invoice issuance, or support request was made.

The current provider adapter is an in-place update adapter for a restricted international-card case. It is not a replacement-subscription adapter. Do not treat the synthetic workflow or that adapter as evidence that the proposed replacement experiment can execute safely.

## Accepted implementation baseline and repository state

- Accepted baseline document: [BIDMI_AUTOMATIC_UPGRADE_VERTICAL_SLICE_ACCEPTANCE.md](BIDMI_AUTOMATIC_UPGRADE_VERTICAL_SLICE_ACCEPTANCE.md). It records 526/526 backend tests, 7/7 authenticated browser cases, six upward same-interval combinations, PostgreSQL integration, historical invoice preservation and 117 migrations. Those are accepted local synthetic results, not re-run here and not Razorpay acceptance.
- Branch: `feat/checkpoint-e-payment-lifecycle-e2e-verification`
- HEAD: `85a2f61777866f3c91c6878741ff83cc9c442c83`
- Working tree: **279** modified/untracked status entries at this inspection. Approximately 193 are under `backend`, 26 under `frontend`, with numerous other billing documents, artifacts and unrelated application work. No reset, clean, commit or push was performed.
- Since the implementation is largely uncommitted/untracked, HEAD alone does not identify it. The following SHA-256 file hashes provide a reproducible fingerprint for the critical files reviewed in this package. This is a scoped fingerprint, not a hash of the entire working tree.

| Status | Scoped file | SHA-256 |
|---|---|---|
| Untracked | `backend/src/modules/billing/providers/razorpay/razorpay-upgrade-adapter.mts` | `37D5FC2C333D0A4489935D5163BA931A1193B63BCCA5068EFD0CD58AE861BDD5` |
| Untracked | `backend/src/modules/billing/providers/razorpay/razorpay-upgrade-adapter.test.mts` | `31898505A8515EA741843BBF00A3A9C109B5DCAE18C2098DC7027D6CB4D17DA1` |
| Untracked | `backend/src/modules/billing/providers/razorpay/subscription-update-capabilities.mts` | `565D8CFC487891EEC32C6FC885B862F855CF1505D52BDFDAA0047D88B846CB35` |
| Untracked | `backend/src/modules/billing/providers/razorpay/subscription-update-capabilities.test.mts` | `07ED9ED850B4F83E2205984D85442D2BEA27803158D8121BE10E1A0A986537DD` |
| Untracked | `backend/scripts/razorpay-readonly-plan-diagnostic.mjs` | `3C5D7EB60694742E88C30526DE53B337E020CEA367BA30627BCFCCBCD71C45D5` |
| Untracked | `backend/scripts/razorpay-plan-readonly-network-guard.cjs` | `B46F8DD59EBCEBF95EAC990F9EB00157E5C8910CB520D477E21F54F9ED73AD6C` |
| Untracked | `backend/scripts/razorpay-plan-readonly-network-guard.test.mjs` | `74CF53A91F2AB0F293D984CF58BAADBB7CF4ADB4D1149A61FE8D08623BFFEF6A` |
| Untracked | `backend/src/modules/billing/domain/razorpay-plan-candidates.mts` | `8A716D91B1252CC06C848B5CADAFF796E7C99A3FC45BDE02EAAC7E2D6CA596` |
| Untracked | `backend/prisma/migrations/20261126120000_synthetic_upgrade_vertical_slice/migration.sql` | `DBDD663A4DFEEFD7A95F0EF296F2DCCD227F14F08B18E416E0CF146A036A9911` |
| Untracked | `frontend/src/views/Buyer/Billing/components/SyntheticUpgradePanel.jsx` | `9C48B5239DA93211E9E156955BC3214C4A224314BF53525D225A5D0B5911259A` |
| Untracked | `frontend/e2e/synthetic-upgrade-workflow.spec.js` | `D064C8B27D8AFBF3DCFE58EB852EF12242297B2B968D642BDE702173ECD257A1` |

The scoped release set is the accepted synthetic Buyer flow, its API/service/repository/migration and browser/integration tests; Razorpay capability rules, disabled in-place update adapter and tests; and the guarded GET-only plan diagnostic. It depends on the existing billing application, Prisma/PostgreSQL repositories, Razorpay provider configuration and local synthetic provider. It does **not** contain a complete live replacement subscription adapter. The dirty tree also contains other billing remediation, reports, local QA artifacts, general procurement work and multiple historical audit/approval documents; preserve them, and do not include them implicitly in a release.

## Read-only configuration and provider evidence

The command used from `backend` was:

```powershell
$env:BIDMI_RAZORPAY_READONLY_NETWORK_GUARD='true'
$env:NODE_OPTIONS="--require=$PWD/scripts/razorpay-plan-readonly-network-guard.cjs"
node --import tsx scripts/razorpay-readonly-plan-diagnostic.mjs
```

The guard allowed only HTTPS GETs to the six exact `/v1/plans/{id}` paths, forced manual redirects, cleared proxy variables, and blocked other external paths. No accounts endpoint was called. Output: authentication PASS, Test Mode key mode, 6/6 plan reads PASS, account association explicitly UNVERIFIED.

| Mapping | Test Mode plan ID | Amount | Currency | Period × interval | Result |
|---|---|---:|---|---|---|
| Basic Monthly | `plan_Tvc4oiPXLmRGAv` | ₹11,800 | INR | monthly × 1 | PASS |
| Basic Annual | `plan_Tvc75n4yVR7qjF` | ₹1,41,600 | INR | yearly × 1 | PASS |
| Business Monthly | `plan_Tvc97TN170jln4` | ₹23,600 | INR | monthly × 1 | PASS |
| Business Annual | `plan_TvcBEI2cTJOFAs` | ₹2,83,200 | INR | yearly × 1 | PASS |
| Enterprise Monthly | `plan_TvcE02k1frJswL` | ₹35,400 | INR | monthly × 1 | PASS |
| Enterprise Annual | `plan_TvcGQZNV9Ss9Nc` | ₹4,24,800 | INR | yearly × 1 | PASS |

Development configuration has `BILLING_MODE=test`, `BILLING_PROVIDER_MODE=razorpay_test`, a `rzp_test_` key ID and a nonempty key secret. Only a SHA-256 fingerprint of the non-secret key ID is recorded here: `AD3756DC44BA099B98818D758CB389425517493782E3C252DA0F7AD78F29881D`. No key secret or full key ID is recorded. The same file has Test Checkout, Test Approved and entitlement-bridge flags set to `true`; Live authorization is unset. These flags are not authorization for this task, and no checkout or execution was attempted. Keep those local values unchanged. The handover says `/v1/accounts/{id}` returned 401; this review did not repeat it. The configured `acc_Tp05sgGeg7h56k` is therefore a configured identifier, not independently confirmed as the owner of the key. No previously accepted artifact containing a comparable key-ID fingerprint or contemporaneous Dashboard ownership evidence was found.

### Current documented capability constraints

- Razorpay documents subscription methods including cards, UPI and eMandate; the FAQ documents authorization by OTP/3DS for cards, UPI PIN for UPI, and NetBanking for eMandate. This broad subscription support does not mean every method supports plan changes.
- Razorpay's FAQ says only card-authorized subscriptions can be updated; UPI/eMandate subscriptions are not eligible for in-place update. The local capability adapter correctly fails closed unless the international-card merchant and currency capability signals are confirmed. Domestic cards are not treated as generally eligible for immediate plan/price changes.
- The current API documents `start_at` for a future subscription start and an authorization-first lifecycle. Test Mode must establish exact pending/auth/charge behavior for the selected method and merchant before relying on it.
- Razorpay's FAQ currently states that subscription Add-ons are deprecated, despite an `addons` field remaining in the create API example. Do not use an add-on for the experiment without explicit current account-specific confirmation.
- Razorpay documents immediate or end-of-cycle cancellation. The production safety sequence must leave the source active until replacement authorization and any required replacement collection are verified; a scheduled renewal deadline must be set so both recurring subscriptions cannot collect.
- The reviewed documentation and plan GETs do not establish the configured merchant's mandate limits, account-specific recurring caps, authorization debit/refund behavior, or whether the creation flow will collect the full destination price before `start_at`. Do not assume universal ₹5,000/₹2,00,000 limits or any other generic threshold.
- No Test Mode evidence was gathered for remaining cycle carry-forward or renewal count semantics. The replacement test must read back `start_at`, `charge_at`, `paid_count`, `remaining_count`, `total_count`, status and invoice/payment objects, then compare those facts to the agreed test expectation.

Official references (checked 2026-11-26): [Create a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription), [Cancel a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription), [Subscriptions FAQ](https://razorpay.com/docs/payments/subscriptions/faqs), [current Razorpay subscription capability guidance](https://razorpay.com/blog/international-subscriptions-india). The API field examples do not override the FAQ's deprecation statement for add-ons.

## Provider adapter readiness

Reviewed `razorpay-upgrade-adapter.mts` and its tests. It is disabled by default; checks currency, nonnegative integer amount, explicit `PROVIDER_MANAGED_PRORATION`, existing subscription identity/plan/period and current international-card capability; reports mutations as ambiguous on transport/error outcomes; and refuses to treat an uncorrelated latest invoice as payment evidence. Tests use a fake client only.

This adapter calls `updateSubscription` for an existing subscription. It does not implement customer creation, replacement subscription creation, hosted authorization URL/session, one-shot order/payment collection, verified payment retrieval, replacement cancellation, webhook signature/inbox ingestion, or replacement-specific reconciliation/finalization. The accepted synthetic provider interface does not supply those real-provider operations. A provider create timeout cannot be safely retried because Razorpay subscription creation does not accept a documented idempotency header in the reviewed API; durable local intents and read-only lookup/reconciliation are required, with unresolved creates going to operator review. No code changes were justified or made in this preparation task: completing these paths would be a separate implementation, and this request explicitly says not to repeat synthetic implementation. Financial execution remains disabled for this task.

## Proposed low-value experiment (draft only)

Use **two dedicated Test Mode plans** only if the account owner separately authorizes their creation:

- Source: ₹100 INR monthly, interval 1.
- Destination: ₹200 INR monthly, interval 1.

These plan IDs do not exist in this proposal. Do not substitute the verified commercial plans above. Existing commercial Test Mode plans are too high-value for this low-value scope. The experiment tests provider subscription lifecycle/renewal scheduling only; it does not establish commercial-plan eligibility or approve proration/credit policy. Because add-ons are documented as deprecated and a separate differential has no approved/verified collection design, **both are excluded**. This scope collects the ₹100 source cycle and permits only one unexpected ₹200 destination charge as the worst-case provider behavior. No separate differential collection is permitted.

### Requested maximum operations

| Operation | Maximum | Guard |
|---|---:|---|
| Create low-value plans | 2 | One source + one destination; no retries or extra plans |
| Create subscriptions | 2 | One source + one future-start destination; no retries |
| Authorization attempts | 2 | One per subscription, no retry |
| Captured collection events | 2 | One ₹100 source cycle plus at most one unexpected ₹200 destination charge; differential/add-on = 0 |
| Cancellation operations | 2 | One source, one replacement cleanup; each at most once |
| Explicit refund operations | 0 in this draft | Any refund is a separate mutation requiring new approval; do not assume an automatic authorization reversal can be controlled |
| Webhook/config mutations or invoice issuance | 0 | Read/verify only; no real/legal invoice |

Assumed authorization validation debit is at most ₹5 per subscription, based on Razorpay FAQ language describing a ₹5 token authorization for card/UPI; account/method behavior must be confirmed. **Requested aggregate maximum simulated debit: ₹310** = ₹100 source capture + ₹200 possible unexpected destination capture + ₹5 × 2 authorizations. This includes the destination's full one-time price collection as a failure scenario. No later recurring debit is included; all subscriptions must be canceled/confirmed before any next charge. If authorization behavior, fees or collection paths can exceed this ceiling, the experiment is not authorized by this draft and must stop for a revised ceiling.

**Separate maximum simulated refund/credit exposure: ₹310**, comprising up to ₹300 of captured payments that might require full reversal plus up to ₹10 in automatic authorization-token reversals. This is a risk ceiling, not an authorized refund count; explicit refund operations remain zero. Do not count a refund as reducing the debit ceiling. Do not create customer credit or issue credit notes in this provider experiment.

### Sequence and stop/cleanup rules

1. Before any request, confirm merchant ownership against Dashboard/approved merchant evidence without querying the unavailable accounts endpoint; record the matching account ID and key-ID fingerprint. Confirm current Test Mode method, recurring amount and authorization behavior, Test Mode plan creation support, `start_at`, and a hard account-side debit limit no greater than ₹310. If the provider cannot enforce or the operator cannot monitor this cap, stop before writes.
2. Separately approve exactly two disposable plans at ₹100/₹200 INR monthly. Record actual provider IDs only after creation; this document supplies none.
3. Create one source subscription; authorize once; verify the single ₹100 source payment is captured and matched to the exact subscription/invoice/payment IDs, amount, INR currency, provider status and capture timestamp. Do not infer capture from an authorization or creation timestamp.
4. Create one destination subscription with a future start after source period end, then attempt fresh mandate authorization once. Read back state and all payment/invoice objects. If any amount other than the allowed ₹5 authorization behavior or one ₹200 unexpected destination collection is observed, stop all calls and preserve identifiers for reconciliation.
5. Do not create an add-on, separate order, differential payment, second authorization, or retry. Verify the destination `start_at`/`charge_at` is safely after the source renewal boundary and inspect cycle counters. If this cannot be confirmed, do not proceed to source cancellation.
6. Cancel the source once only after replacement authorization and collected-payment state are resolved. Cancel the replacement once for cleanup, and read back both cancellation states. No subscription may remain capable of another collection. If a cancellation response is ambiguous, make no retry; fetch the known subscription by ID and reconcile.
7. Preserve provider IDs, event IDs, API timestamps and payment evidence. Refunds are not in this scope. If a refund is needed, stop and request separate authorization. No legal invoice, local production data, production config, or external support channel is involved.

**Immediate stop conditions:** wrong merchant/key fingerprint; unexpected currency/amount/plan; charge above aggregate ₹310; second or duplicate charge; no captured payment evidence; ambiguous create/cancel outcome; duplicate/out-of-order events that cannot be reconciled read-only; source renewal within the safety window; destination `charge_at` before source access end; any signal both subscriptions can collect in the same period; inability to cancel/confirm; auth token amount above ₹5; account-specific method not supported; provider response contradicting the documented future-start behavior. On stop, do not retry or issue refunds/cancellations beyond the authorized two cancellation ceiling; record IDs and require operator review.

## Commercial decision package — proposals only

| Decision | Proposed for Product/Finance/Tax/Legal review | Approval status |
|---|---|---|
| Eligibility | Same interval, upward tier only; method-specific; replacement flow only when in-place change is unavailable and replacement safeguards pass | Not approved |
| Unused source credit | Credit only verified, captured, undisputed, unrefunded source payment value attributable to the exact source subscription/period; reserve once; no system-time substitute for capture time | Not approved |
| Proration | Integer paise, provider-confirmed period start/end, exact elapsed/remaining seconds and disclosed rounding; destination value for the same remaining portion less eligible source credit | Not approved |
| GST | Use explicitly approved tax-inclusive/exclusive catalog basis and tax treatment; do not charge provisional GST figures | Not approved |
| Rounding/negative/zero | Define per-line and final rounding, payable floor, excess-credit expiry/refund/carry-forward before enabling collection | Not approved |
| Refunds/disputes/discounts | Prevent double deduction; disputes/refunds invalidate or reduce credit only under a documented policy; discount allocation is explicit | Not approved |
| Invoice/credit note | Durable invoice intent may be implemented locally; legal invoice issuance and credit notes remain disabled pending Finance/Tax/Legal approval | Not approved |
| Fresh mandate | Buyer explicitly authorizes destination schedule/amount and completes a new mandate where required; authorization alone is not payment evidence | Not approved |
| Anniversary/cycles | Preserve anniversary and remaining cycles only if provider readback confirms support and Product approves; otherwise disclose a new renewal date/cycle count | Not approved |
| Cancellation/overlap | Keep source access until replacement authorization and payment are verified; cancel source before its next collection; prove no overlapping renewal | Not approved |
| Consent | Bind immutable consent to quote fingerprint, amount/currency, tax basis, credit, renewal date/amount, cycles, payment method, cancellation and failure behavior | Not approved |

## Explicit authorization request (not authorization to execute now)

For a later, separate approval, request authorization for **only**: 2 Test Mode plan creations (₹100/₹200 monthly INR); 2 subscription creations; 2 authorization attempts; up to 2 captured collections (₹100 expected source and up to ₹200 unexpected destination collection); 2 cancellations; zero differential/add-on collections; zero refund operations; zero invoice issuance. Aggregate simulated debit must not exceed ₹310; separately observed refund/credit exposure must not exceed ₹310. No automatic retries. Plan IDs are to be provided by Razorpay only after separately authorized creation. This draft is **not currently executable** until merchant/key ownership, exact method behavior, account-side cap enforcement and cancellation/renewal timing are confirmed. The user must issue a new explicit authorization naming the verified account/key fingerprint and accepting these exact counts/caps before the first external mutation.

## Commands and outcomes

| Check | Outcome |
|---|---|
| Guarded GET-only plan diagnostic (command above) | Exit 0; 6/6 plan mappings passed; account association UNVERIFIED |
| Razorpay accounts endpoint | Not called (prior handover records HTTP 401 for standard merchant credentials) |
| Any Razorpay external mutation | Not run; 0 writes |
| Synthetic test suite/build | Not re-run; accepted baseline is documentary and remains distinct from this read-only check |

