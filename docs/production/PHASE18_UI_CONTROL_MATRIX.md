# Phase 18 UI Control Matrix — 2026-10-28

## Scope and evidence

The submitted Phase 18 request asks for a control-by-control inventory across Buyer, Vendor, Iravya Vendor, Platform Admin, billing, procurement, organization/user management, and settings. That exhaustive inventory is **not complete**. Existing source-derived inventories and executed Playwright scenarios cover selected routes and control families; route rendering alone is not counted as interaction evidence.

| Area / control family | Role | Expected behavior / evidence | Result | Coverage status |
|---|---|---|---|---|
| Buyer/Vendor login | Buyer, Vendor | Required fields, submit, auth redirect; responsive login suite | 375/768/1024/1440/1920 widths pass in non-procurement batch | Verified for tested login controls |
| Platform Admin login and MFA | Platform Admin | Password to MFA challenge/setup, TOTP verify, redirect | Authenticated local MFA scenario passed | Verified synthetic path |
| Buyer billing / plan selection | Buyer | Show plans/history; paid checkout remains blocked without approved policy; no Razorpay request | Authenticated local test passed in browser batch | Partial, local only |
| RFQ create, docs, publish, invite | Buyer | Validation, mandatory docs, private invitation | Procurement focused scenario passed previously | Verified focused workflow |
| Quote, negotiation, evaluation, award | Vendor and Buyer | Validate quote, negotiation/message, evaluate and award | Procurement focused scenario passed previously | Verified focused workflow |
| PO approval and issue | Buyer staff, procurement admin, Vendor | Denials, separate approver, issuance and vendor visibility | Procurement focused scenario passed previously | Verified focused workflow |
| Organization and user management | Platform/Buyer admins | CRUD, search, filters, pagination, confirmation, errors | No exhaustive interaction map/run | Partial / unverified by control |
| Settings and profile | Buyer/Vendor/Admin | Save/cancel, validation, session and role behavior | No exhaustive interaction map/run | Partial / unverified by control |
| Tables, downloads, upload surfaces beyond tested RFQ docs | Applicable portal roles | Sorting, pagination, download authorization and errors | Selected backend tests only; no exhaustive browser map | Partial |

This matrix records test references and outcomes at the control-family level. It does not claim every meaningful control or every API/database side effect has been exercised. The UI control inventory remains a local readiness gap.
