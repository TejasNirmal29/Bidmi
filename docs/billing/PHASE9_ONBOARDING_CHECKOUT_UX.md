# Phase 9 Onboarding and Checkout UX

## Existing journey reviewed

1. Public `/plans` fetches the public billing catalog and only renders configured plan data.
2. Selecting a configured plan routes an authenticated Buyer to `/buyer/billing?planCode=...`; otherwise it sends the user to Buyer login with a safe `returnTo` destination.
3. Buyer billing checks the existing billing-management permission and server-provided plan/price/policy readiness.
4. Checkout preview states the displayed approved amount/interval and pending commercial policy items; server revalidates organization and price.
5. Checkout remains unavailable when price, policy, provider readiness or permission gates are unmet. An existing active/pending subscription blocks duplicate checkout.
6. Payment confirmation/verification and subscription activation remain server/provider evidence paths; the UI does not grant entitlements directly.
7. Existing payment/subscription history, cancellation preview, plan-change preview and pending operation status reuse the Core billing portal.

## Procurement distinction

The plan-linked tier is labeled planned. The existing legacy Procurement subscription summary is displayed separately. Neither the mapping utility nor UI changes existing authorization, creates legacy records, or converts a legacy subscription. There is no separate Procurement checkout.

## Readiness limits

Phase 9 made no external Razorpay calls. Checkout script loading is only reachable after existing UI gates; tests used mocked catalog data and checkout was not executed. Commercial values and test-mode approval remain pending. Organization creation/registration orchestration and authenticated end-to-end browser flow were not verified in this phase. No successful payment/activation path is claimed from UI rendering evidence.
