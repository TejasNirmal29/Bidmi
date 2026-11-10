# Phase 24 — Enterprise workflow

## Status: INQUIRY INTAKE AND REVIEW IMPLEMENTED; CONTRACT LIFECYCLE NOT COMPLETE

Enterprise Contact Sales now submits a durable inquiry through `POST /api/v1/enterprise-sales/inquiries`. Intake validates and bounds contact fields, requires a UUID idempotency key, persists a unique idempotency record, rate limits public submissions, and returns a generic receipt. In the same database transaction, active platform operators receive PII-free in-app notifications with unique deduplication keys. Platform users can list inquiries and move them through forward-only `NEW → CONTACTED → QUALIFIED → CLOSED` review status; changes use compare-and-set and are audited. The Pricing page modal states clearly that submission creates no subscription or access. A platform billing tab supports review.

This is not the complete sales lifecycle: quote, commercial approval, contract acceptance, custom entitlement, payment/renewal/expiry, and manual settlement are not implemented or verified. There is no approved custom pricing, tax, contract term, manual invoice/bank transfer settlement, or administrative activation policy recorded here. Inquiry retention duration and sales follow-up ownership/service level remain undecided; no outbound email is sent.

Do not enable fixed-price public Enterprise checkout or manual paid activation. Required work includes immutable quote and accepted contract versions, payment/renewal evidence, expiry/revocation, support handoff, privacy/retention policy, and full workflow tests. A platform administrator alone must not imply proof of payment.
