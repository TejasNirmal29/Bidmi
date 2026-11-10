# Phase 23 — Commercial Approval Register

Updated 2026-10-28. No commercial value in this document is approved for checkout.

## Proposed prices (draft only)

The code stores amounts in INR paise. These are Phase 15 proposals, not approved amounts, Razorpay Plan mappings, or checkout prices.

| Plan | Monthly | Annual | Razorpay Test Plan IDs | Billing cycles | GST | Trial | Cancellation | Feature/limit authority |
|---|---:|---:|---|---|---|---|---|---|
| BASIC | ₹1,999 (199,900 paise), draft | ₹19,990 (1,999,000 paise), draft | Missing | Not approved | Proposal says excluded; policy not approved | Not approved; no approved trial | Not approved | No BASIC seed/approved quota. Website claims 25 vendors, 1 admin, 3 employees, 25 GB and 30-day trial; all require owner approval. |
| BUSINESS | ₹5,999 (599,900 paise), draft | ₹59,990 (5,999,000 paise), draft | Missing | Proposal says excluded; policy not approved | Not approved | Not approved | Seed has 1,000 vendors, 2 admins, 10 employees, 51,200 MB, POs disabled and 48h support. Website claims 3 admins, POs, 50 GB and 24h support. Resolve before approval. |
| ENTERPRISE | Starting at ₹14,999 (1,499,900 paise), draft | Starting at ₹1,49,990 (14,999,000 paise), draft | No public fixed checkout | Custom cycle count not approved | Not approved | Contract-specific decision missing | Contact Sales. Seed has null quota values, 8x5 support, POs and white label; null does not by itself approve unlimited access. |

## Approval needed

Commercial owner must supply an approved record for each purchasable plan/interval: amount, currency, GST/tax treatment, Razorpay Test Mode Plan ID, billing interval, `total_count`, trial policy, cancellation/refund/grace/renewal policy, and the exact feature limits. Confirm whether annual billing charges once per year and approve its cycle count explicitly. Enterprise requires an approved quote/contract process; it is not a fixed public price.

No approval was inferred from a proposal, website copy, seed, or local test fixture. No plan was created or modified at Razorpay.
