# BID MI Razorpay Test Mode Commercial Approval

**Status:** Owner commercial decisions recorded for isolated Razorpay Test Mode only. Finance tax and invoice approvals remain pending.

- **Application:** BID MI
- **Environment:** Isolated Razorpay Test Mode
- **Approver:** Tejas, BID MI project owner and authorized commercial decision-maker
- **Approval date:** 2026-11-06 (Asia/Calcutta)
- **Traceable approval reference:** `docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md`
- **Source:** User message titled “BID MI — Project Owner Commercial Approval” in the BID MI project conversation, recorded 2026-11-06. No external ticket ID or signed artifact was supplied; no signature is asserted.

## Approved plan amounts

Amounts below are the verified Razorpay provider gross amounts for Test Mode. Their GST treatment is not approved by this document.

| Plan | Interval | Amount (INR) | Amount (paise) | Razorpay Plan ID |
|---|---|---:|---:|---|
| BASIC | MONTH | 11,800 | 1,180,000 | `plan_Tvc4oiPXLmRGAv` |
| BASIC | YEAR | 141,600 | 14,160,000 | `plan_Tvc75n4yVR7qjF` |
| BUSINESS | MONTH | 23,600 | 2,360,000 | `plan_Tvc97TN170jln4` |
| BUSINESS | YEAR | 283,200 | 28,320,000 | `plan_TvcBEI2cTJOFAs` |
| ENTERPRISE | MONTH | 35,400 | 3,540,000 | `plan_TvcE02k1frJswL` |
| ENTERPRISE | YEAR | 424,800 | 42,480,000 | `plan_TvcGQZNV9Ss9Nc` |

## Approved commercial behavior

- A monthly billing period is one month; a yearly billing period is twelve months.
- Subscriptions renew according to the approved provider plan and successful provider payment.
- Free trials are disabled for the initial manual Test Mode payment.
- Failed or unverified payments do not activate paid entitlements. No custom retry or grace rules are approved beyond verified existing behavior.
- Cancellation takes effect at the end of the paid billing period.
- A customer may start a new subscription after cancellation, subject to eligibility checks.
- Paid entitlements activate only after verified successful payment and a valid subscription state.
- Automatic upgrades, downgrades, and proration are deferred.
- Existing customer data is preserved when limits are exceeded; additional over-quota usage is blocked according to existing application rules.
- Enterprise is contact-sales only for this initial test.
- Existing approved data-retention policy remains in force; this decision does not create an automatic deletion rule.

## Not approved by this record

- Production prices, Live Mode, production deployment, or real customer billing.
- GST applicability, rate, pricing inclusion, place of supply, or tax classification.
- Supplier identity/GSTIN, authoritative invoice issuer, invoice numbering, or legally represented tax invoices.
- Refund tax treatment or credit-note policy.
- Any commercial fields not stated above, including custom retry/grace behavior or a new retention duration.

## Implementation notes

The finite cycle-count decision is approved separately: see the canonical [`BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md`](BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md). It approves MONTH `total_count=12`, YEAR `total_count=1`, and fresh Buyer authorization after expiry, without automatic extension. That decision does not approve Finance-owned policy, price maker-checker records, provider verification, checkout activation, Live Mode, or production deployment.

The policy schema uses zero application grace, no application retry schedule, and no additional paid-period restriction (`retryAfterDays: []`, `gracePeriodDays: 0`, `restriction: NONE`). Entitlements still require a verified successful payment within the paid period; this setting does not add an entitlement beyond the verified paid-through date. Provider-native retry behavior remains subject to the existing verified Razorpay configuration.

No approved data-retention policy document/reference or numeric duration was found in the targeted billing policy sources. The policy now supports `SEPARATE_POLICY`, which permits cancellation without inventing a day count and does not trigger deletion. The external policy reference remains unverified and should be attached to the release evidence before any environment containing real customer data is launched.

The policy now records Enterprise self-service as disabled, and the Buyer/public catalogs plus direct checkout reject self-service for Enterprise. The global checkout gate remains disabled.

