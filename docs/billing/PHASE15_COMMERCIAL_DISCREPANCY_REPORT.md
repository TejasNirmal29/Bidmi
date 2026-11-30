# Phase 15 commercial discrepancy report

## Status

The proposed catalog is recorded for review only. Prices are draft INR amounts excluding GST; they are not approved, published in production, connected to Razorpay plans, or eligible for checkout.

| Plan | Monthly proposal | Annual proposal | Status |
|---|---:|---:|---|
| BASIC | ₹1,999 | ₹19,990 | Draft, GST excluded |
| BUSINESS | ₹5,999 | ₹59,990 | Draft, GST excluded |
| ENTERPRISE | Starting at ₹14,999 | Starting at ₹149,990 | Draft, GST excluded; sales contact required |

The [official BID MI website](https://www.raccainfotech.com/bid-mi) describes plan capabilities but does not publish numerical prices. Therefore the amounts above are user-supplied proposals, not verified website pricing.

## Plan discrepancies requiring an owner decision

| Capability | Website description | Current repository evidence | Decision needed |
|---|---|---|---|
| Vendor quota | Basic 25; Business 1,000; Enterprise unlimited | BASIC Plan row absent. BUSINESS seed has 1,000. ENTERPRISE null limits are interpreted as unbounded by current quota logic. | Confirm Basic quota and whether Enterprise is truly unlimited. |
| Admin users | Basic 1; Business 3; Enterprise customized | BASIC row absent. BUSINESS seed allows 2 superadmins. Enterprise superadmin quota is null. | Confirm counts and definition of admin. |
| Employees | Basic 3; Business 10; Enterprise unlimited/customized | BASIC row absent. BUSINESS seed allows 10. Enterprise employee quota is null. | Confirm Basic and Enterprise handling. |
| Storage | Basic 25 GB; Business 50 GB; Enterprise customized | BASIC row absent. BUSINESS seed is 51,200 MB. Enterprise storage quota is null. | Confirm units, included storage, and overage policy. |
| Purchase orders | Basic not listed; Business and Enterprise included | BUSINESS seed has `featurePurchaseOrders=false`; ENTERPRISE seed has it enabled. | Resolve Business mismatch and Basic entitlement. |
| Approval workflow | Business/Enterprise capabilities described | No equivalent approved Basic/Business/Enterprise mapping established by this phase. | Define each plan's access explicitly. |
| Analytics / reports | Basic basic reporting; Business advanced analytics | Repository feature entitlement mapping does not currently establish this complete tier matrix. | Approve feature flags and plan assignments. |
| RFQ, bidding, negotiation, bid evaluation | Website describes core workflow across plans with tier-specific depth | Existing core feature/limit logic remains authoritative; no new tier rules applied here. | Confirm differences, if any. |
| Email, reminders, audit, RBAC, MFA | Not stated as commercial limits on the pricing page | Existing application behavior remains in place; not changed by this phase. | Confirm whether any tier restrictions are intended. |
| White label | Enterprise listed | Enterprise seed enables white label; lower-plan inclusion not inferred. | Confirm exact scope and approval. |
| Support | Basic standard; Business 24-hour; Enterprise 8/5 dedicated | BUSINESS seed `supportTier=48h`; ENTERPRISE seed `supportTier=8x5`. | Resolve Business response-time conflict and service definitions. |
| Trial | Website advertises a 30-day trial | Existing trial and access policy remains unchanged. | Confirm eligibility, duration, payment method, and post-trial access. |

No plan limits or entitlements were changed. Procurement remains bundled under the existing single BID MI organization subscription and fixed tier mapping; no separate add-on checkout was introduced.

## Approval gate

Commercial owners must approve the complete plan catalog (limits, features, support, trial, billing interval, tax treatment, Enterprise quote behavior, and price) before any PlanPrice is approved or checkout becomes eligible. Razorpay plan references and test/live mode require their separate existing operational gates.
