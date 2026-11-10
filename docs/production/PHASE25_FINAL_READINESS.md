# Phase 25 — Final readiness

## Verdicts

| Area | Verdict | Evidence / remaining boundary |
|---|---|---|
| Local source and schema | **PARTIAL; implementation verified in isolation** | 219 backend tests, typecheck, lint/build, Prisma validation and policy gates pass. 85 migrations apply to a fresh disposable PostgreSQL database. |
| Buyer registration code | **IMPLEMENTED; opt-in** | Email verification, hashed token/password handling, transactional buyer organization/owner/billing setup and rate limits exist. `CUSTOMER_REGISTRATION_ENABLED` defaults false; SMTP and live delivery were not verified. |
| Organization onboarding | **PARTIAL** | New buyer tenant is created on verified email and is billing locked. Vendor registration, organization switching and full settings workflow are not implemented. |
| Trial readiness | **NOT READY** | Trial policy and plan/feature/term approvals remain missing; no trial is enrolled. |
| Entitlements | **PARTIAL** | New buyer tenants are enforced and receive a closed placeholder plan. Complete feature/quota endpoint audit is outstanding. |
| Browser suite | **UNVERIFIED / UNSTABLE FOR THIS RUN** | Three cases discovered; two runs stalled after Vite ready without reporting tests. Authenticated E2E is still outstanding. |
| Razorpay Test Mode | **DISABLED / NOT VERIFIED** | No external API, Dashboard, checkout, webhook or tunnel action occurred. Commercial approvals and Test Mode Plan IDs remain missing. |
| Production release | **NO-GO** | Browser, commercial, provider, operational and preserved-database migration evidence remain incomplete. |

## Operator checklist

1. Identify the exact database used by the backend process that reported missing `organizations.billingEnforced`. Do not use `.env.development`'s `bidmi_dev:5432` as a substitute; it is a different, unreachable target in this turn.
2. Review additive migrations `20261028150000_billing_entitlement_enforcement` and `20261028160000_customer_registration` against that exact database, take the approved backup, then explicitly authorize applying them. The preserved Phase 14 database was not changed here.
3. Configure and verify SMTP on the intended local environment; retain `CUSTOMER_REGISTRATION_ENABLED=false` until delivery, abuse monitoring and billing/onboarding policy are approved. Enable only by explicit environment setting.
4. Keep buyer access locked until commercial owner approves prices, trial policy, quotas, taxes, cycle counts, cancellation and renewal behavior. Do not represent the onboarding placeholder as a trial.
5. Decide whether vendor signup remains invitation-only or needs a distinct approved vendor onboarding lifecycle.
6. Diagnose the Playwright hang before relying on registration or authenticated browser results. Add disposable-database E2E for creation, MFA, billing lock, tenant isolation and settings.
7. Complete the endpoint/action quota inventory and durable lifecycle email delivery before release.
8. Keep Razorpay Test Mode, external tunnel and production gates disabled until separate explicit approvals and all required mappings/evidence exist.
