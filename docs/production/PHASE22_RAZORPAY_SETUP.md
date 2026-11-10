# Phase 22 — Razorpay Setup

Updated 2026-10-28. Local inspection only; values below do not establish provider validity.

## Backend environment presence

Presence-only inspection of `backend/.env.development` found:

| Setting | Observed |
|---|---|
| `RAZORPAY_KEY_ID` | Present; starts with `rzp_test_` |
| `RAZORPAY_KEY_SECRET` | Present |
| `RAZORPAY_WEBHOOK_SECRET` | Present, separately named |
| `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` | Absent (optional) |
| `BILLING_PROVIDER_MODE` in backend development environment and guarded runtime | `disabled` |
| Live Mode authorization | Not enabled in guarded runtime |
| Checkout/webhook/entitlement gates | Disabled in guarded local runtime |

No secret values are recorded here. Prefix and presence validation do not prove that credentials are valid, belong to an enabled Subscriptions account, or can authenticate. No Razorpay call was made. The backend development environment itself is configured with provider mode `disabled`; the Phase 22 browser runner also starts a separately guarded runtime with provider mode disabled. Live Mode approval is unset. The `rzp_test_` format guard and bounded previous-secret expiry are implemented locally.

## Commercial configuration table

The monetary values are Phase 15 draft proposals, not approvals. INR amounts are shown in rupees (minor-unit storage proposal is 100 paise per rupee). Draft proposal source: `backend/src/modules/billing/domain/fixed-plan-pricing.mts`; plan capability discrepancies: `docs/billing/PHASE15_COMMERCIAL_DISCREPANCY_REPORT.md` and `PHASE8_FINAL_PLAN_MATRIX.md`.

| Plan | Monthly / annual proposal | Test Mode Plan IDs | Cycle counts | GST | Trial | Cancellation | Features and limits evidence |
|---|---|---|---|---|---|---|---|
| BASIC | ₹1,999 / ₹19,990, draft only | Missing | Not approved | Draft says excluded; tax policy unapproved | No approved trial; public website says 30 days, not adopted | Not approved | No BASIC plan row in repository seed; website claims 25 vendors, 1 admin, 3 employees, 25 GB; not implemented/approved as catalog limits |
| BUSINESS | ₹5,999 / ₹59,990, draft only | Missing | Not approved | Draft says excluded; tax policy unapproved | Not approved | Not approved | Seed evidence: 1,000 vendors, 2 super admins, 10 employees, 51,200 MB, 48h support; Purchase Orders false. Website claims 3 admins, 24-hour support, POs; discrepancy unresolved |
| ENTERPRISE custom | Starting at ₹14,999 / ₹1,49,990, draft only; public fixed checkout not approved | Missing; custom mapping only after contract | Contract-defined, not approved | Draft says excluded; tax policy unapproved | Contract-defined, not approved | Contract-defined, not approved | Seed evidence has nullable vendor/admin/employee/storage limits, 8x5 support, POs and white label; nullable limits are not an approved unlimited promise. Contact Sales route has no configured URL in guarded runtime |

No `PlanPrice` with approved commercial policy, no provider Plan IDs, and no approved total cycle counts were evidenced. Do not enable checkout based on the draft table. Values, limits, GST/tax, trial, cancellation and entitlements require owner decisions. No plans were created or modified.

## Dashboard setup remains operator work

After approval, in Razorpay Dashboard select Test Mode, verify account Subscriptions capability and test keys, create the four approved BASIC/BUSINESS interval plans only after explicit authorization, capture IDs, and map them to matching internal prices. Configure the exact webhook URL and separate signing secret only after the tunnel path is verified. Supported events are described in `PHASE21_WEBHOOK_SECURITY.md`; do not select pause/resume until supported by the state model. No dashboard setting changed in this phase.
