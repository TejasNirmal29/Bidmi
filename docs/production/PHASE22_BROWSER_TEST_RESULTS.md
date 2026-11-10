# Phase 22 — Browser Test Results

Updated 2026-10-28. The guarded runner verified the existing `bidmi_phase14_local` identity (80 migrations), disabled Razorpay provider/webhook/entitlement activation, and left the process on port 5000 untouched. It dynamically selected frontend 5175 and backend 51001 after the expected ports could not be bound.

## Grouped suite

Command:

```powershell
& "$PSHOME\pwsh.exe" -NoProfile -File frontend/e2e/run-phase21-suite.ps1 -Repeat 1
```

Result: **8 groups passed, 0 failed**; aggregate **35 passed, 2 skipped, 0 failed**.

| Group | Result |
|---|---:|
| Authenticated local workflows (Buyer, Vendor, Buyer staff, Iravya Vendor, MFA Platform admin, draft pricing review) | 6 passed |
| Procurement workflow, three independent synthetic identities | 3 passed |
| Responsive pricing | 1 passed |
| Public plan selection / draft-price and Enterprise Contact Sales mock | 2 passed |
| Vendor portal, route guards, responsive roles | 19 passed, 1 skipped |
| Billing management | 4 passed, 1 skipped |
| **Total** | **35 passed, 2 skipped, 0 failed** |

The `vendor-portal` generic tenant-login test is production-bundle-only and remains skipped in the development grouped suite. It was run separately against a controlled local production bundle/loopback Vite preview: **1 passed**. The Billing legacy Core-vs-Procurement separation case remains skipped because the synthetic organization has no active legacy Procurement subscription. It was not created because that would alter the organization’s existing access state and is not required for the external-payment preflight.

## Billing behavior observed

- Billing plan page/history and current organization plan rendered for the synthetic Buyer administrator.
- Unconfigured BASIC selection explained that the plan is unavailable; checkout button remained disabled and no Razorpay browser request occurred.
- Buyer staff billing access returned 403; cross-tenant checkout-operation access returned 404.
- Platform administrator with MFA could review billing operations.
- Public mock catalog displayed draft prices as drafts and Enterprise Contact Sales link in mocked test only; production/real contact-sales destination is not configured.

Payment history is empty/local existing state; no fake payment was inserted. A provider-backed subscription status, failed payment, cancellation, invoice, or renewal was not simulated in the browser. Therefore those workflows remain unverified. The run was completed once after the Phase 21 billing fixture correction; Phase 21 had repeated stable grouped runs before that correction.
