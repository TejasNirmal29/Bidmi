# BID MI no-payment BASIC trial catalog proposal

**Status: implemented, activation disabled.** The 30-day BASIC trial duration was selected by the product owner. The implementation removes a new trial's dependency on paid subscription pricing. This document does not create approval evidence or enable runtime behavior.

## Current dependency

The registration flow currently requires all of the following to start a trial: an approved trial policy, an approved entitlement-activation policy, the enabled entitlement bridge, and an approved effective BASIC Monthly `PlanPrice` matching the commercial policy amount, currency, and Razorpay Plan ID. The customer billing catalog also marks a trial available only when an approved chargeable price exists.

This is a technical coupling. A free trial does not need a provider Plan ID or chargeable price. However, `OrganizationSubscription.planPriceId` is currently required, entitlement matching is based on `PlanPrice`, and the existing manual trial repository also requires a provider-mapped price. Removing this dependency therefore needs a schema and domain change; inserting a zero-value or fake Razorpay price would be unsafe and misleading.

## Decision required

An authorized product/commercial policy owner must approve that a free BASIC trial may be offered independently of paid BASIC price approval and provider mapping. Record that decision in the existing approval system. The existing selection of a 30-day duration is not evidence of this separate decoupling decision.

The following remain separate and required:

1. Trial terms approval and version: 30 calendar days, one enrollment per organization, no payment method, no automatic conversion, and `SUSPEND` at expiry.
2. Entitlement activation approval and the runtime bridge enablement.
3. Approval of a dedicated non-chargeable BASIC trial catalog entry.
4. Product-policy approval for decoupling the trial from paid pricing.

No Finance invoice approval is needed for the trial itself if trial operation issues no invoice and creates no charge. Paid checkout and invoice gates remain unchanged.

## Implemented architecture (activation still requires approval)

`TrialCatalogEntry` is an immutable, versioned catalog row with a stable code/version, BASIC plan relation, eligibility, duration, one-per-organization limit, payment-method requirement, expiry behavior, effective dates and independent approval references. It stores no price amount, currency, or Razorpay Plan ID. A trialing subscription references either a `PlanPrice` (legacy historical trial compatibility) or a `TrialCatalogEntry`; the database check constraint forbids both or neither for new subscription records. A partial unique index allows only one catalog trial per organization.

Associate trial subscriptions with this entry. Make `planPriceId` nullable only for trial subscriptions and require a `trialCatalogEntryId` for those rows; retain the existing required approved `PlanPrice` and verified payment evidence for every paid subscription. Add database constraints so a row cannot be both a trial-catalog enrollment and a paid-price subscription. Preserve all existing subscription, payment, invoice, and provider records during migration.

Update trial availability, registration, manual trial enrollment, entitlement resolution, billing summaries, and audit history to use the approved trial entry. Enforce one trial across all enrollment sources per organization using a unique enrollment record/index; never reset a trial on replay. Keep the registration transaction atomic. The trial grants only the existing BASIC plan's features and quotas and expires from server timestamps. It creates no provider operation, payment, invoice, or automatic paid conversion.

The signup and manual enrollment flows now require a matching enabled catalog entry, active approvals and explicit `BILLING_TRIAL_CATALOG_ENABLED=true`; trial access also requires the approved entitlement bridge and runtime catalog flag. Missing approval, inactive/mismatched catalog, expired entry, prior organization trial, or invalid organization ownership prevents enrollment. `BILLING_MODE=disabled` continues to hide paid checkout and provider actions. Paid subscription flows remain unchanged and require their existing approved prices, provider mapping, payment verification, and Finance policy.

## Release configuration after approvals

Keep `BILLING_MODE=disabled`, `checkoutEnabled=false`, and `BILLING_TRIAL_CATALOG_ENABLED=false` until activation is explicitly approved. Enable registration only after email delivery is configured: `CUSTOMER_REGISTRATION_ENABLED=true`, `EMAIL_OUTBOX_ENABLED=true`, and a healthy outbox worker using approved SMTP settings. Set `BILLING_ENTITLEMENT_BRIDGE_ENABLED=true` only with the recorded entitlement approval. Configure the validated policy document with genuine trial, entitlement, catalog, and pricing-decoupling approval references, and create a matching enabled database catalog entry through the approved administrative procedure. Do not put secrets or approval placeholders in the policy as if they were evidence.

The current native production template keeps billing disabled and email delivery off. The current development `.env.development` also keeps `BILLING_MODE=disabled`; its registration, email, bridge, and commercial-policy settings are unset. No production environment was activated by this proposal.

## Required verification before activation

Use a fresh disposable PostgreSQL database and mock email transport. Cover registration and verification, atomic organization/owner/trial creation, policy-version audit, exact 30-day expiry boundary, duplicate/replayed enrollment across all enrollment paths, tenant isolation, BASIC feature and quota enforcement, paid-entitlement precedence, billing-disabled plan display, and zero provider/payment/invoice operations. Run migrations and restore rehearsal on disposable data. Keep the existing operational and Razorpay Test Mode databases untouched.
