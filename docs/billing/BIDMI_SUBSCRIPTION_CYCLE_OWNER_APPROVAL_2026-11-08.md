# BID MI — Subscription Cycle Count and Expiry Policy

**Document reference:** BIDMI-OWNER-SUBSCRIPTION-CYCLES-2026-11-08
**Approval date:** 8 November 2026
**Approval authority:** BID MI Product Owner
**Decision status:** APPROVED — subscription cycle count and expiry behavior only
**Scope:** BID MI Razorpay subscription billing, beginning with authorized Test Mode validation

## Approved subscription duration

| Billing interval | Razorpay `total_count` | Maximum billing duration |
|---|---:|---|
| Monthly | 12 | 12 monthly billing cycles |
| Yearly | 1 | 1 yearly billing cycle |

These counts apply to approved BASIC, BUSINESS, and ENTERPRISE billing intervals, subject to each plan's existing purchase eligibility.

## Expiry and renewal behavior

1. Monthly subscriptions are configured for 12 billing cycles; yearly subscriptions for 1 billing cycle.
2. No subscription may be automatically extended beyond its configured finite cycle count.
3. After expiry, a Buyer must explicitly authorize a new subscription to continue paid access.
4. The application must not silently create another subscription or initiate a new authorization on the Buyer's behalf.
5. Existing period-end cancellation behavior remains unchanged.
6. Verified successful payment and valid subscription state remain prerequisites for paid entitlements.
7. No trial, custom retry/grace scheduler, or automatic upgrade/downgrade/proration is approved by this decision.
8. Recurrence within the finite cycle count may use the Buyer's original subscription authorization. Fresh Buyer authorization is required for a new subscription after expiry.
9. ENTERPRISE remains Contact Sales only unless separately approved for self-service.

## Implementation requirements

- Apply `total_count=12` for MONTH and `total_count=1` for YEAR in server-side subscription creation.
- Resolve the approved interval and provider Plan ID on the server.
- Record this decision reference in billing policy/audit context.
- Reconcile provider status and cycle completion only from verified provider evidence.
- Never create a replacement subscription automatically at expiry.
- Preserve period-end cancellation, paid-entitlement verification, and existing over-quota safeguards.

## Authorization evidence

The Product Owner explicitly approved the values and expiry behavior in the BID MI project conversation on 8 November 2026, supplying this document reference and the statement: “I approve the following BID MI subscription policy as the owner: 12 monthly billing cycles or 1 yearly billing cycle, then expiry requiring fresh Buyer authorization; no automatic extension.” This repository record captures that supplied approval; no separate signature or external ticket is asserted.

## Explicit exclusions

This record does not approve GST applicability, rate, jurisdiction, inclusive/exclusive treatment, tax invoice issuance, invoice numbering or retention, refunds, tax reversals, credit notes, commercial price maker-checker approval, provider ownership verification, Test Mode Checkout activation, Live Mode, or production deployment.

**Finance approval:** PENDING.
**Checkout:** remains disabled until all applicable gates pass.
