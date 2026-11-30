# Phase 7 Plan Reconciliation

## Authority

The canonical customer-selectable identities are BASIC, BUSINESS, and ENTERPRISE. `Organization.planId` and the existing `Plan` feature/quota resolver remain the BID MI entitlement authority. The public plan page/API uses canonical active plans and approved price policy only. Platform plan creation is restricted to these identities; existing historical plans are retained and do not become customer-selectable through the canonical catalog.

## Discrepancy matrix

Website facts were checked against the [current BID MI plan page](https://www.raccainfotech.com/bid-mi). Seed values refer to `backend/prisma/seed.mts`; they are repository defaults, not evidence of live database contents. Commercial policy defaults remain pending and no numerical prices are published on the page.

| Area | Website statement | Repository seed / code | Current commercial policy | Resolution |
|---|---|---|---|---|
| Trial | Basic advertises 30 days free. | Trial policy defaults disabled; no approved customer auto-trial. | Eligibility, duration, reset policy, conversion and access rules pending. | Do not seed or issue trial until explicit approval. Resolver maps only an effective, approved Core TRIALING state to Procurement TRIAL. |
| Basic availability | Basic is published with 25 vendors, 1 super admin, 3 users, 25 GB. | No Basic entry in `PLAN_SEEDS`; no read-only live inventory was queried. | Limits/features/price absent. | Identity is supported, but catalog entry remains unavailable until approved values are configured. |
| Business limits | 1,000 vendors, 3 super admins, 10 users, 50 GB. | 1,000 vendors, 2 super admins, 10 employees, 51,200 MB (50 GiB / 51.2 decimal GB). | No price or approved intervals. | Super-admin count mismatch requires approval. Preserve seed/live values. |
| Business features | Purchase Orders and other advanced functions listed. | Seed sets `featurePurchaseOrders: false`; other flags are seeded from code defaults. | No approved per-plan entitlement matrix is recorded in billing policy. | Do not change flags until product owner approves; published copy must be reconciled. |
| Business support | 24-hour support. | Seed `supportTier: 48h`. | Support service-level terms pending. | Requires commercial/support approval. |
| Enterprise limits | Unlimited vendors/users, customized super-admin and storage. | Seed null limits, 8x5 support, PO and white-label enabled. | No price, quote-only/checkout model, or finalized support term. | Keep current values; confirm approved quote/contact-sales behavior. |
| Prices and intervals | No numerical plan prices found on page. | PlanPrice model exists; repository has no approved price data from seed. | Empty price list and no interval approved by default. | No invented price; checkout remains unavailable without matching approvals. |
| Procurement tier | Website does not state the Iravya Procurement tier matrix. | Legacy model supports TRIAL/SILVER/GOLD/PLATINUM; quotas are 5/15/25/50 and offer levels L1/L1/L1+L2/L1+L2+L3. | Product request approves Core TRIAL→TRIAL, BASIC→SILVER, BUSINESS→GOLD, ENTERPRISE→DIAMOND. It does not approve operational quotas, catalogs, vendor visibility or offer levels. | Mapping identity is approved; capability values and legacy precedence remain gated. |
| Onboarding | Website describes register → select plan → Razorpay → login. | Buyer authentication has login/MFA and a secure return-to-billing flow; no self-service Buyer registration/onboarding path was found. | Provider execution remains approval-gated. | Update external CMS and separately design onboarding; no false registration promise. |

## Actions taken

New Platform plan creation accepts only the three fixed identities. No Basic values were seeded. The backend public catalog continues to expose real configured values only. The Platform organization screen now labels the old Procurement row as legacy access, and Buyer UI no longer describes a separately sold add-on. No legacy row or entitlement was modified.

## Approval required

Approve Basic feature/limit/support values, the Business super-admin count and PO flag, Business support SLA, Enterprise support/quote model, trial policy, Core prices/intervals, and all tier-specific Procurement capabilities. Keep marketing and persisted configuration synchronized only after those decisions are recorded.
