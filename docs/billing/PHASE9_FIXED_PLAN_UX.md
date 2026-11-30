# Phase 9 Fixed Plan UX

The canonical organization plans remain BASIC, BUSINESS, and ENTERPRISE. The existing organization `planId`, Plan limits and feature entitlements are the authority. Procurement tier labels are a display-only mapping:

| BID MI plan | Displayed Procurement tier | Authorization meaning |
|---|---|---|
| TRIAL | TRIAL | Planned mapping only; no new trial/access grant |
| BASIC | SILVER | Planned mapping only |
| BUSINESS | GOLD | Planned mapping only |
| ENTERPRISE | DIAMOND | Planned mapping only; DIAMOND rules remain unapproved |

The public `/plans` page presents the three fixed plans from the existing billing catalog. It displays approved API values where present and explicit unavailable/contact-sales states when not. It does not infer price, interval, trial eligibility, or limits. Buyer billing continues to use the existing Core billing API and current organization Plan; planned tier is displayed separately from the read-only legacy Procurement subscription summary. No separate add-on checkout was added.

| Plan | Phase 8 published-vs-repository discrepancy snapshot | Phase 9 UX handling |
|---|---|---|
| BASIC | Website described 25 vendors, 1 super admin, 3 employees, 25 GB and a 30-day trial. Phase 8 repository seed snapshot had no BASIC seed and no approved price/trial policy. | No assumed values; catalog unavailable if absent. A mapping label does not start a trial or grant Procurement access. |
| BUSINESS | Website described 1,000 vendors, 3 super admins, 10 employees, 50 GB, POs and 24-hour support. Phase 8 seed snapshot showed 1,000 vendors, 2 admins, 10 employees, 51,200 MB, POs disabled and 48-hour support. | Existing configured data remains authoritative until approval. UI does not overwrite or normalize these differences. |
| ENTERPRISE | Website described customized limits and dedicated 8/5 support. Phase 8 seed snapshot had null limits, 8x5 support, POs and white-label enabled. | Null is not automatically presented as “unlimited” on public pricing. Sales/checkout behavior requires approval. |

The Phase 8 values are a dated code/website comparison, not a live database assertion. Phase 9 did not modify prices, feature flags, quotas, trials, plan rows, or entitlement authorization. See [PHASE8_FINAL_PLAN_MATRIX.md](./PHASE8_FINAL_PLAN_MATRIX.md) for detailed pending fields.
