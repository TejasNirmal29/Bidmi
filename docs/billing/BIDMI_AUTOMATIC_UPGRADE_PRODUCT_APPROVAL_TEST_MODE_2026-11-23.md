# BID MI Automatic Upgrade — Product Decision (Test Mode Only)

**Status:** Product requirements approved for isolated Razorpay Test Mode development only.  
**Decision date:** 23 November 2026 (Asia/Calcutta).  
**Approver:** BID MI project owner, recorded from the project conversation titled “BID MI — Product Decision for Automatic Upgrades”.  
**Scope:** Product eligibility and Buyer journey. This record is not Finance, Tax, Legal, provider-merchant, operational, production, or deployment approval.

## Superseding product requirements

For isolated Razorpay Test Mode development, the following product requirements supersede only the conflicting Product statements in `BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md` concerning “automatic upgrades are deferred” and “Enterprise is contact-sales only.” The prior decision document is historical and was not edited.

1. Standard eligible upgrades are self-service and do not require Platform Admin approval.
2. Initial eligible tier transitions are Basic → Business, Basic → Enterprise, and Business → Enterprise.
3. Only same-interval upgrades are in scope initially: Monthly → Monthly and Annual → Annual. Cross-interval changes remain blocked.
4. Existing-subscription updates are initially limited to eligible card-authorized subscriptions. A provider method/state that is unsupported remains blocked; no fallback mutation is permitted.
5. The intended product outcome applies verified unused paid value to the prorated destination-plan value for the remainder of the existing provider-confirmed period.
6. Buyer consent is required for the quote and for any additional payment or recurring mandate change.
7. Preserve the existing billing anniversary only when provider behavior and the authorized arrangement prove that it is preserved. Do not silently alter dates or cycles.
8. Enterprise Monthly and Annual are intended paid self-service destinations for the eligible transitions above in this Test Mode product design.
9. Cross-interval upgrade remains disabled pending a separate decision.
10. Existing payment evidence, signature verification, tenant isolation, fencing generation, lease ownership, idempotency, dispatch-intent and reconciliation protections remain mandatory.

## Explicit exclusions and non-approvals

This product decision does **not**:

- Approve an amount, credit formula, proration period basis, rounding rule, gross/net basis, or zero/negative balance treatment.
- Approve GST applicability, rate, classification, inclusion/exclusion, place of supply, tax on the differential, invoice, credit-note, refund, or legal-document treatment.
- Confirm that the Razorpay Test Mode merchant account supports in-place updates for its specific payment instruments or that an update will not independently debit/refund a prorated amount.
- Authorize a Razorpay subscription mutation, payment order, charge, mandate change, cancellation, or refund.
- Enable `BILLING_PLAN_CHANGE_EXECUTION_ENABLED`, `planChanges.enabled`, checkout, or any provider/write gate.
- Approve Live Mode, production billing, deployment, or production policy changes.

## Release condition

Provider mutations and differential payment collection remain disabled until separate Finance/Tax/Legal decisions and account-specific Razorpay capability confirmation are recorded. Runtime commercial policy must remain fail-closed until those approvals are incorporated through a reviewed, versioned policy change and the security/test gates pass.
