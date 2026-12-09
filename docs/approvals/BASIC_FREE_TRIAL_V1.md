# Approval Record: BID MI Basic 30-Day Free Trial v1

**Status: APPROVED — recorded from the business owner's explicit authorization in this conversation.**

This internal record reflects the approval communicated here. Identity was cross-checked against the authenticated GitHub profile. The designation is self-attested by the approver and was not independently verified against corporate records.

## Approved trial policy

- Basic free trial for 30 days at INR 0.
- One trial per eligible organization; no payment method required.
- Trial begins only after successful email verification and organization activation.
- No automatic payment, paid conversion, renewal, or charge. Any paid activation requires a separate manual decision and remains subject to its own approvals.
- At most 2 employees and 1 Organization Super Admin.
- Up to 250 published Buyer RFQs per calendar month.
- Unlimited vendors and unlimited Iravya Procurement.
- Applicable Basic features enabled for an eligible active trial.
- Commercial access is suspended after trial expiry; no paid subscription or Razorpay object is created as an expiry side effect.
- Authorize provisioning of one active Basic trial catalog entry, code `BASIC_FREE_TRIAL`, catalog version `1`, with idempotent and guarded production provisioning.
- Authorize trial entitlement activation through the dedicated trial bridge only.
- Authorize independence from paid pricing. Paid billing remains disabled and paid prices, tax, invoice, renewal, cancellation, and other subscription policies are not approved by this record.

## Recorded approval decisions

The same unique internal decision reference is used in the four policy fields corresponding to the decisions below.

| Decision | Status | Approved by | Approval date | Internal decision reference |
|---|---|---|---|---|
| Trial terms | Approved | Tejas Nirmal (`TejasNirmal29`), Designated Business Owner (self-attested) | 2026-12-05 | `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D` |
| Trial catalog and provisioning | Approved | Tejas Nirmal (`TejasNirmal29`), Designated Business Owner (self-attested) | 2026-12-05 | `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D` |
| Trial entitlement activation | Approved | Tejas Nirmal (`TejasNirmal29`), Designated Business Owner (self-attested) | 2026-12-05 | `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D` |
| Independence from paid pricing | Approved | Tejas Nirmal (`TejasNirmal29`), Designated Business Owner (self-attested) | 2026-12-05 | `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D` |

## Policy field mapping

- Trial terms: `trial.decisionRef`
- Trial catalog: `trialCatalog.decisionRef`
- Trial entitlement activation: `entitlementActivation.decisionRef`
- Independence from paid pricing: `trialCatalog.decouplingDecisionRef`

## Required production safeguards

Keep `BILLING_MODE=disabled`, `BILLING_ENTITLEMENT_BRIDGE_ENABLED=false`, Razorpay checkout disabled, and Razorpay webhook processing disabled. Keep the separately controlled trial switches enabled only after validating the full policy. Before provisioning, verify production database name and role, current migration state, and a completed integrity-checked backup. Use only the guarded `provision:basic-trial:production` command. Verify the catalog entry and effective runtime policy before controlled customer acceptance.

## Approval identity and provenance

- Approver identity: Tejas Nirmal (`TejasNirmal29`, authenticated GitHub profile name/login)
- Designation: Designated Business Owner (self-attested by the approver; corporate authority not independently verified)
- Approval date: 2026-12-05 (Asia/Kolkata)
- Internal decision reference: `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D`
- Record location: `docs/approvals/BASIC_FREE_TRIAL_V1.md`
- Exclusions: paid billing, Razorpay checkout, paid entitlement bridge, paid prices, tax, invoice, renewal, cancellation, and unrelated subscription policies.
