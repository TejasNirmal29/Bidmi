# Phase 24 — Trial automation

## Status: BLOCKED BY BUSINESS POLICY

The billing commercial policy intentionally disables trial enrollment unless approved duration, eligibility, feature/limit package, start condition, conversion, expiry/grace, and cancellation rules are complete. No duration or quota has been inferred. There is now a scheduled expiry worker for persisted `TRIALING` subscriptions: it uses optimistic versioning and the normal lifecycle history path to mark due trials `EXPIRED`; the entitlement resolver denies access once the approved trial end timestamp has passed even before that worker runs. No trial enrollment route or entitlement grant was added.

Required decisions: trial duration; eligible organization types; whether card details are required; included plan/features/quotas; start timestamp; reminders; conversion consent and price; expiry behavior; data retention/read-only period; re-trial policy; tax treatment.

Until approved, keep trial enrollment and trial-triggered entitlement activation disabled. Expiry behavior is deterministic in lifecycle and entitlement tests; the worker has not yet had an end-to-end database fixture for concurrent scheduler execution.
