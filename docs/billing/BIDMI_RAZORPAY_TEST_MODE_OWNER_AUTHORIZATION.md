# BID MI Razorpay Test Mode Owner Authorization

**Status:** Owner authorization recorded for the limited Test Mode activities below. This document is not commercial pricing approval, Finance/tax approval, or production authorization.

- **Application:** BID MI
- **Environment:** Isolated local development / Razorpay Test Mode only
- **Authorized by:** Tejas, project owner (as stated in the source conversation message)
- **Recorded:** 2026-11-06 (Asia/Calcutta)
- **Traceable reference:** `docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md`
- **Source:** User message titled “BID MI — Explicit Project Owner Authorization” in the BID MI project conversation, recorded 2026-11-06. No external ticket ID or signed artifact was supplied; no signature is asserted here.
- **Test window:** Not specified by the owner. The current application checkout preflight does not define a start/end-window field; no dates are inferred. Record a window separately if the operator or Razorpay account requires one.

## Authorized scope

The owner explicitly authorized these activities for BID MI in an isolated local Test Mode environment:

- Verify Razorpay Test Mode merchant configuration.
- Use the six already verified Razorpay Test Mode subscription plans.
- Prepare an isolated local database and synthetic Buyer account.
- Start the local frontend and backend.
- Configure and test a secure HTTPS webhook tunnel.
- Verify webhook signatures and subscription events.
- Prepare the real Razorpay Test Mode Checkout flow.
- Allow the owner to manually complete simulated subscription payments.
- Validate subscription activation, entitlement updates, billing records and non-production invoice behavior.

## Restrictions

- Test Mode only; Live Mode must remain disabled.
- No real customer transactions or customer payment information.
- No production deployment, production database access/modification, or push to `main`.
- No unrelated application or shared infrastructure changes.
- Do not bypass signature validation, tenant isolation, billing preflight, or other security controls.
- Do not issue legally represented tax invoices without Finance approval.
- This authorization does not approve plan prices, commercial terms, tax treatment, invoice policy, trial/renewal/cancellation policy, or any other Finance/Tax decision.

## Approval state

Owner authorization for the scope above is recorded. The owner’s Test Mode commercial decisions were separately recorded on 2026-11-06 in [`BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md`](BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md). That record does not approve Finance-owned GST/tax or invoice policy, refunds/credit notes, Live Mode, or production deployment. Checkout remains subject to the application’s existing preflight and operational gates.
