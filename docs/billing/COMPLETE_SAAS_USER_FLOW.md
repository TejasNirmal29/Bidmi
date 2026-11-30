# BID MI SaaS User Flow

## Current safe customer route

`Landing -> public /plans catalog -> Buyer login -> MFA if required -> /buyer/billing -> checkout preview -> approved Core Razorpay test checkout (only when gates are enabled) -> server verification -> persisted subscription/payment -> gated plan activation -> Buyer dashboard.`

The plan code and interval can be carried through login only as selection hints; the return target is sanitized to same-app Buyer billing. The server reloads current plan/price/policy and organization from authenticated context. It does not trust browser amount, provider plan ID, or organization ID. The existing Core verifier validates signature, provider subscription/payment identity, amount, currency, tenant, subscription status, and period before it invokes the separately gated entitlement bridge.

If policy, test configuration, organization mapping, or entitlement activation approval is absent, the catalog/billing surface shows unavailable actions and blockers. Trial terms are displayed only if approved; trial enrollment is not represented as available in this journey. There is no Buyer self-registration flow in the inspected repository, so the implementation does not invent one or auto-create organizations.

## Existing customers

Authenticated Buyers use the existing `/buyer/billing` portal for current plan, subscription state, approved plans, usage, payment history, and previews. Existing status/operation blockers remain visible. Platform Admin uses the single `/platform/billing` area. No customer-facing plan-definition editor or Procurement billing screen is added.

## Role boundaries

- Buyer routes require existing authenticated Buyer context and billing permission.
- Platform billing/plan management requires existing Platform Super Admin authorization.
- Vendor and Iravya Vendor routes remain their own scoped flows and do not receive billing actions.
- Server services derive tenant identity from authenticated middleware; UI navigation is not authorization.

## Not yet implemented / requires separate product work

Self-service registration, organization onboarding/eligibility, and plan selection before organization creation are not present in the current Buyer journey. The public marketing site is an external CMS; its CTAs and plan copy require a separate CMS change. No route in this repository can guarantee those external links were updated.
