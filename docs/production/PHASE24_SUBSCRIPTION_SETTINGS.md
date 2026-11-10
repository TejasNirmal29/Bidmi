# Phase 24 — Subscription settings

## Status: EXISTING BILLING UI; SELF-SERVICE LIFECYCLE PARTIAL

The existing buyer billing page and backend expose catalog/subscription/checkout management behind commercial and provider readiness gates. Checkout remains unavailable while terms, Plan IDs, and external verification are missing. No Razorpay calls, live checkout, cancellation, plan-change execution, invoice download, or entitlement activation occurred in this phase.

Customer billing must continue to show persisted state only. Renewal, retry, cancellation timing, plan-change proration, invoice issuer, and payment-history completeness need business/provider decisions and end-to-end verification before enabling the corresponding controls.
