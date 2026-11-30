# Phase 4B Readiness

## Ready to begin after approval gates

Phase 4B may proceed as a controlled implementation/rehearsal only after the owner records decisions for the intended scope. Current Phase 4A keeps renewal recovery, cancellation, entitlement activation, and plan-change execution gated. Test-mode readiness does not authorize live payments.

Required inputs:

1. Product/finance approval for current Core plans, intervals, immutable price versions, currencies, effective dates, and corresponding Razorpay test plan IDs.
2. Approved renewal failure, retry, grace, notification, recovery, and access behavior.
3. Approved cancellation timing, reactivation, refund, credit, retention, and customer communication terms.
4. Approved plan-change effective date, proration/credits, refunds, provider update support, and over-quota remediation.
5. Explicit approval and operator ownership for entitlement activation, legacy organization mapping, and customer impact.
6. Finance/compliance decisions for tax, invoice issuer/authority, numbering, refunds, and credit notes.
7. Controlled Razorpay test account, server-only test credentials, webhook secret/rotation procedure, endpoint approval, and durable approval reference.
8. Reviewed test tenant/customer mapping and success/failure/duplicate/delayed webhook/ambiguous write/cancel/change/reconciliation scenarios.
9. Reviewed additive migration deployment sequence and rollback/restore evidence.

## Independent blockers

- Rehearse the existing Procurement migration that drops integration tables/columns against a populated disposable database and produce dependent-object/data-loss/restore findings before any deployment decision. Do not rewrite a deployed migration; use a reviewed forward migration if needed.
- Confirm current production/staging migration state independently before a release; Phase 4A's fresh-database application is not evidence about those environments.
- No live Razorpay mode, production credentials, automatic legacy conversion, Procurement add-on lifecycle change, or unresolved commercial default may be inferred from Phase 4A completion.

## Phase 4B scope recommendation

Start with test-mode renewal webhook and cancellation rehearsal using an approved isolated tenant and no live charges. Keep entitlement activation and plan-change execution separately gated until business policy and impact review are recorded. Maintain manual reconciliation for ambiguous provider writes.
