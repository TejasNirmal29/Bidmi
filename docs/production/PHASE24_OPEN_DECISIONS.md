# Phase 24 — Open decisions and blockers

1. Approve registration eligibility, verification expiry/resend rules, initial account status, spam controls, and support recovery.
2. Approve trial duration, included features/limits, card requirement, conversion, reminders, expiry/grace, and re-trial policy.
3. Approve exact BASIC/BUSINESS/ENTERPRISE prices, GST, currency, billing intervals/counts, cancellation/refund/retry policy, and plan quotas.
4. Supply four verified Razorpay Test Mode Plan IDs and authorize checking them against approved amounts/intervals.
5. Verify the Dev Tunnel target port/access/expiry and configure Test Mode webhook events/secret in Dashboard with operator authorization.
6. Approve a synthetic payment-test organization and one bounded external Test Mode request.
7. Define Enterprise quote authority, contract acceptance, manual settlement evidence, renewal/expiry, and auditable entitlement approval.
8. Approve notification channels, templates, retention, and delivery ownership for signup, billing, and Enterprise events.
9. Approve the grandfathering/reconciliation approach before central entitlement enforcement changes existing tenants.
10. Define Enterprise inquiry retention, sales notification recipients, and operational ownership. The current intake stores inquiries and provides platform review but sends no email/notification.

Until these decisions exist, registration, trial automation, new paid entitlement activation, and external payment remain disabled. Production release remains NO-GO.
