# BID MI — Manifest A Bounded Razorpay Test Mode Execution Report

**Date:** 2026-11-28  
**Repository:** `J:\Iravya\Bidmi`  
**Final Verdict:** **MANIFEST A — GO (PASSED & CLEANED UP)**

---

## 1. Stage A1 — Source Subscription & Initial Payment
- **Organization ID:** `3551f842-8b37-4a10-9624-ca16f87f71f6`
- **Source Plan:** `plan_U5XBBi8L9fAUZA` (`BIDMI Test Basic Monthly`, `10000` paise INR monthly)
- **Source Subscription:** `sub_U5XFp6Zp1AJmsz` (`total_count: 12`, `paid_count: 1`, `remaining_count: 11`)
- **Source Invoice:** `inv_U5XFplHSWEZjFx` (`status: "paid"`, `amount_paid: 10000` paise INR)
- **Source Payment:** `pay_U5XN37BmKpJSZg` (`status: "captured"`, `captured: true`, `amount: 10000` paise INR, `method: "upi"`)

---

## 2. Stage A2 — Replacement Mandate, Differential Order & Cleanup
- **Destination Plan:** `plan_U5XBC5FbC0KwWL` (`BIDMI Test Business Monthly`, `20000` paise INR monthly)
- **Replacement Subscription:** `sub_U5XPIjnNvcRgxh` (`start_at: 1798396200`, `total_count: 11`, mandate `status: "authenticated"`, **₹0** unexpected collection)
- **Differential Order:** `order_U5XSBDChSWtNpM` (`status: "paid"`, `amount: 9999` paise INR; `sourceCreditMinor: 9998`, `destRemMinor: 19997`)
- **Differential Payment:** `pay_U5XYMxCSy5GGO8` (`status: "captured"`, `captured: true`, `amount: 9999` paise INR, `method: "card"`, `created_at: 1795856863`, Checkout HMAC signature verified `true`)
- **Source Cancellation:** `POST /v1/subscriptions/sub_U5XFp6Zp1AJmsz/cancel` (`cancel_at_cycle_end: true`) executed
- **Replacement Cleanup Cancellation:** `POST /v1/subscriptions/sub_U5XPIjnNvcRgxh/cancel` (`cancel_at_cycle_end: false`) → `status: "cancelled"`, `ended_at: 1795856953`

---

## 3. Financial Exposure & Verdicts

- **Total Actual Simulated Debit:** **₹199.99** (`19999` paise = `10000` Stage A1 + `9999` Stage A2) against the **₹410.00** (`41000` paise) Manifest A ceiling.
- **Explicit Refunds / Legal Invoices:** `0`.
- **Manifest A (Monthly):** **GO — PASSED & CLEANED UP**.
- **Manifest B (Annual):** **DISABLED / UNAUTHORIZED**.
- **Production:** **NO-GO**.


---

## 4. Final Application-Level Acceptance & Separate Verdicts

### Connected Application Execution Limitation
- The Manifest A external Test Mode provider lifecycle (`sub_U5XFp6Zp1AJmsz`, `pay_U5XN37BmKpJSZg`, `sub_U5XPIjnNvcRgxh`, `order_U5XSBDChSWtNpM`, `pay_U5XYMxCSy5GGO8`) was executed via **standalone provider scripts + local static Checkout (`127.0.0.1:4199`)**, **not** through the authenticated BID MI upgrade coordinator/PostgreSQL journal.
- Consequently, no persisted PostgreSQL rows exist for `3551f842-8b37-4a10-9624-ca16f87f71f6` from this external run. Application-level persistence, credit consumption, and entitlement promotion were verified in the isolated connected mock suite (`552/552` backend, `9/9` HTTP, `13/13` Playwright).

### Separate Verdicts

| Dimension | Verdict | Notes |
|---|---|---|
| **Razorpay Provider Lifecycle** | **PASS** | `19999` paise captured (`10000` source UPI + `9999` differential card), future-start replacement authenticated with ₹0 unexpected charge, signature verified. |
| **Connected Application Execution** | **NOT EXECUTED EXTERNALLY** | Executed via standalone scripts; verified locally in connected mock suite (`9/9` HTTP, `13/13` Playwright). |
| **Automatic Entitlement Promotion** | **VERIFIED LOCALLY ONLY** | Verified in connected mock suite; not triggered in external run. |
| **Financial Integrity** | **PASS (LOCAL) / PASS (PROVIDER)** | Exact proration (`9998` credit, `19997` dest, `9999` payable), total ₹199.99 ≤ ₹410 ceiling. |
| **Cancellation Safety** | **PASS** | `sub_U5XPIjnNvcRgxh` `cancelled` (`charge_at: null`, `ended_at: 1795856953`); `sub_U5XFp6Zp1AJmsz` `cancel_at_cycle_end: true` executed; external gate disabled. |
| **Manifest A Overall Acceptance** | **CONDITIONAL PASS** | Provider lifecycle & cancellation safety passed; connected external coordinator run remains optional/pending if end-to-end DB+provider trace is required. |
| **Manifest B (Annual) Readiness** | **READY FOR AUTHORIZATION (DISABLED)** | `BASIC YEAR` ₹1,000, `BUSINESS YEAR` ₹2,000, 1 source sub (`total_count: 1`), 0 replacement subs/mandates, 1 differential Order, ₹2,005 ceiling, 0 refunds/legal invoices. |
| **Production Readiness** | **NO-GO** | Mock/test-only guards enforced; Finance/Product/Tax/Legal approvals required. |
