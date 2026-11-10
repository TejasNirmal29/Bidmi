# Phase 25 — Trial integration

## Decision

Trial enrollment remains disabled. The runtime commercial policy has no approved trial decision reference, duration, eligibility rule, payment-method requirement, trial plan/price mapping, feature/quota package, conversion terms or post-expiry behavior. The registration flow does not create a `TRIALING` subscription and does not imply a free period.

Newly registered organizations remain locked on `ONBOARDING_PENDING`. The existing Phase 24 trial-expiry worker and entitlement time checks remain in place for any future approved, persisted trials; they are not enrollment mechanisms.

## Not implemented

- Trial enrollment and abuse-prevention policy.
- Trial countdown UI and trial-ending/expired outbound reminders.
- Trial conversion consent and approved conversion price.
- Trial-specific quota package and end-to-end expiration fixture.

The code and policy tests fail closed when trial approval is missing or incomplete. No marketing duration was added. To enable trials, the commercial owner must approve and version the policy and define trial plan mapping, eligibility/retrial, quotas, reminders, conversion, payment method and expiry/data-retention behavior.
