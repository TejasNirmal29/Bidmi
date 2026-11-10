# Phase 25 — Settings status

- **Organization:** Phase 24 already added real tenant-scoped company type and billing email persistence through the organization profile endpoint and settings UI. The new registration captures organization name/type, slug and billing contact. The changed fields were not re-tested in a live authenticated browser in this phase.
- **Team & Roles:** Existing buyer team management and invite endpoints remain the supported path. New signup assigns only the verified creator as `PROCUREMENT_ADMIN`; no additional owner or staff accounts are created.
- **Subscription & Billing:** Existing billing page and APIs remain the persisted billing interface. A new unentitled tenant is routed to `/buyer/billing`; no trial, invoice, payment, plan selection or checkout is fabricated. The page remains subject to current commercial/provider gates.
- **Security:** Existing password, MFA, session, recovery and rate-limit policies are unchanged. New public signup endpoints add separate bounded rate limits and do not bypass MFA at login.
- **Notifications:** A deduplicated in-app welcome notification is written in the onboarding transaction. Email verification uses SMTP when explicitly enabled; billing lifecycle email reminders and a durable outbound email worker are not implemented here.

Settings outside the organization profile and existing team/security/billing APIs were not comprehensively audited or added in this phase. Disabled or unimplemented settings should not be presented as active controls.
