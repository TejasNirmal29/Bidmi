# Phase 8 Fixed BID MI Plan Matrix

## Authority and comparison basis

The canonical identities stay `BASIC`, `BUSINESS`, and `ENTERPRISE`; `Organization.planId` and the existing Plan feature/quota resolver remain authoritative. No price or entitlement was changed in this phase. Website content was checked on 2026-10-26 at [BID MI plans](https://www.raccainfotech.com/bid-mi); repository values below are seed/schema evidence, not a claim about live database contents.

| Plan | Published website claims | Repository seed/configuration | Missing or contradictory values | Safe state |
|---|---|---|---|---|
| BASIC | 25 vendors; 1 super admin; 3 employees; buyer dashboard, vendor portal, RFQ, bid submission, basic evaluation/reports, email, roles, MFA; 30-day free trial; 25 GB. Website CTA says Activate Free Trial. | No BASIC entry in `PLAN_SEEDS`. Trial policy defaults disabled. No approved basic price/interval record. | Every feature boolean/limit, storage unit, price, interval, support, trial eligibility, start/expiry/renewal and post-trial access. | Identity supported; unavailable until approved config is recorded. Do not synthesize a plan seed or trial. |
| BUSINESS | 1,000 vendors; 3 super admins; 10 employees; negotiated features including POs, approvals, analytics, reminders, audit, MFA; 24-hour support; 50 GB. Website CTA says Activate. | Seed: 1,000 vendors; 2 super admins; 10 employees; 51,200 MB; `featurePurchaseOrders=false`; `supportTier=48h`. | Super-admin count 2 vs 3; PO false vs advertised; 48h vs 24h; other feature booleans, approvals/reminders and precise storage unit; no price/interval. | Preserve current values; changes require approved commercial decision and reviewed plan update. |
| ENTERPRISE | Unlimited vendors/employees; customized super-admin count; all listed features; 8/5 dedicated support; customized storage. CTA says Schedule A Demo. | Seed: vendor/admin/employee/storage limits null; `supportTier=8x5`; POs and white label true. | Meaning of null/unlimited vs customized, exact support coverage/SLA, price/quote path, features and limits, availability via checkout vs sales. | Do not translate nulls into universal unlimited entitlement. Enterprise sales/checkout behavior awaits approval. |

## Common unresolved commercial configuration

No published numerical prices were found. Repository policy has no approved price/interval by default. Pending approvals: currency and tax-inclusive/exclusive presentation; monthly/annual or other billing intervals; price amounts; provider plan references; trial start, duration, eligibility, conversion and reset; renewal and grace period; payment-failure behavior; cancellation and refund policy; invoice owner/entity and tax identifiers; plan-change proration/effective timing; exact feature flags, quotas, storage units, support terms and Enterprise quote handling.

## Guardrails

Keep the three fixed identities and historical plan records. A plan selection or successful Core payment can grant only a feature explicitly enabled on that Plan. No plan-to-Procurement mapping value alone is an entitlement. Maintain current configured data until approvals and an additive, reviewed rollout are complete. No numeric price, tax treatment, quota, SLA, or trial value was invented or implemented.
