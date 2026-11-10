# Phase 3 Functional and Security QA

Date: 2026-10-30  
Repository: `J:\Iravya\Bidmi`

## Scope and safety

Phase 3 added bounded adversarial assertions to the existing authenticated procurement browser workflow. All new requests used synthetic Buyer/Vendor identities and the guarded runner's newly created disposable PostgreSQL cluster. The runner applied 88 migrations to that cluster, ran against localhost only, stopped PostgreSQL and removed its `.phase31-pg-*` temporary directory. `bidmi_dev`, production, SMTP and external Razorpay were not selected or contacted. No application business logic was changed.

This is a focused Phase 3 increment, **not exhaustive application QA**. Historical Phase 2B route-render and workflow evidence is retained below, with action coverage kept separate from rendering evidence.

## Executed verification

| Check | Passed | Failed | Skipped | Exit |
|---|---:|---:|---:|---:|
| Focused guarded procurement Chromium group with Phase 3 assertions | 1 | 0 | 0 | 0 |
| Full guarded Phase 31/32 Chromium runner | 50 | 0 | 2 | 0 |
| Full disposable backend suite | 252 | 0 | 0 | 0 |
| Backend TypeScript | — | — | — | 0 |
| Backend production build | — | — | — | 0 |
| Prisma validate | — | — | — | 0 |
| Migration safety audit | 3 | 0 | 0 | 0 |
| Isolation policy | 5 | 0 | 0 | 0 |
| Release-gate policy | 6 | 0 | 0 | 0 |
| Frontend lint | — | — | — | 0 |
| Frontend production build | — | — | — | 0 |
| Focused procurement spec ESLint and Node syntax check | — | — | — | 0 |

The two full-runner skips are the production-only scenarios skipped in test-mode groups. The runner also executed both production-preview scenarios successfully (2 passed), included in its aggregate 50 passes. The final full browser run reported `server stopped`; its disposable `.phase31-pg-*` directory was removed. Backend run log: `%TEMP%\bidmi-phase3-backend-20261029-235609.log`; final full browser log: `%TEMP%\bidmi-phase3-browser-final-20261030-000741.log`.

## Phase 3 browser assertions added

File: `frontend/e2e/procurement-workflow.spec.js`.

- RFQ create response was read back; a Buyer attempted to mass-assign `organizationId`, `createdById`, `status=CANCELLED`, and `awardedVendorId`. The response was limited to accepted validation outcomes, and read-back confirmed organization, creator, workflow state and award remained unchanged.
- A foreign Buyer attempted RFQ read, edit and publish. Read returned 404; write attempts returned 403/404. The owning Buyer read back the record and verified the title was unchanged.
- An uninvited Vendor attempted to submit a quotation to a private RFQ. The request was denied and the Buyer-authorized quotation list remained empty.
- A foreign Buyer attempted PO read and edit, and a different Vendor attempted PO read and acknowledgement. Each request was denied (403/404); the normal lifecycle then completed with the invited Vendor and authorized Buyer roles.
- These checks use actual authenticated HTTP authorization boundaries inside the same Chromium test and verify protected persisted state, rather than treating hidden UI as security.

Focused execution (PowerShell, working directory `backend`): `$env:BIDMI_PHASE31_ONLY_GROUP='procurement'; node test/run-phase31-authenticated-browser.mjs`; **1 passed, 0 failed, 0 skipped**, exit 0.

## Protected route action matrix (65 patterns)

`Rendered` below refers to the previously executed authenticated route smoke batches (65/65). `Action` records meaningful actions actually exercised. `NOT TESTED` means no route-specific primary action/persistence test has yet been run; it does not mean the page failed.

### Buyer (28)

| Route pattern | Rendered | Action evidence / status |
|---|---|---|
| `/buyer/home` | PASS | Module search and empty result: PASS |
| `/buyer/create-bid` | PASS | RFQ creation was API-driven, not this screen: NOT TESTED |
| `/buyer/bids/:id/edit` | PASS (nonexistent ID) | Populated edit/save: NOT TESTED |
| `/buyer/all-bids` | PASS | Search/filter/pagination actions: NOT TESTED |
| `/buyer/bids/:id` | PASS | Populated detail, quotation comparison and award confirmation: PASS; editing other RFQ detail actions: NOT TESTED |
| `/buyer/vendors/create` | PASS | Vendor creation form/persistence: NOT TESTED |
| `/buyer/vendors/:id/edit` | PASS (nonexistent ID) | Populated edit/save: NOT TESTED |
| `/buyer/vendors/:id` | PASS (nonexistent ID) | Populated vendor detail/actions: NOT TESTED |
| `/buyer/vendors` | PASS | CRUD/search/filter/pagination: NOT TESTED |
| `/buyer/team/create` | PASS | Member creation and role assignment: NOT TESTED |
| `/buyer/team/:id/edit` | PASS (nonexistent ID) | Populated edit/role changes: NOT TESTED |
| `/buyer/team/:id` | PASS (nonexistent ID) | Populated member detail: NOT TESTED |
| `/buyer/team` | PASS | Member administration actions: NOT TESTED |
| `/buyer/budgets/create` | PASS | Budget creation: NOT TESTED |
| `/buyer/budgets/:id/edit` | PASS (nonexistent ID) | Populated budget edit: NOT TESTED |
| `/buyer/budgets/:id` | PASS (nonexistent ID) | Populated budget detail/actions: NOT TESTED |
| `/buyer/budgets` | PASS | Budget list/filter/actions: NOT TESTED |
| `/buyer/purchase-orders/old/new` | PASS | Legacy PO workflow: NOT TESTED |
| `/buyer/purchase-orders/:id` | PASS (nonexistent ID) | Populated Buyer PO details/actions: NOT TESTED |
| `/buyer/purchase-orders` | PASS | List/filter/download actions: NOT TESTED |
| `/buyer/reports` | PASS | Report generation/export: NOT TESTED |
| `/buyer/help` | PASS | Help links/actions: NOT TESTED |
| `/buyer/settings` | PASS | Billing/settings persistence has representative coverage: PARTIAL |
| `/buyer/audit-logs` | PASS | Procurement audit read checked through API; page filters/export: NOT TESTED |
| `/buyer/billing` | PASS | Billing Settings, history, trial state and disabled checkout behavior: PASS |
| `/buyer/iravya-procurement/requests/:id` | PASS (nonexistent ID) | Populated request actions: NOT TESTED |
| `/buyer/iravya-procurement/create` | PASS | UI request creation: NOT TESTED |
| `/buyer/iravya-procurement` | PASS | Request list/filter/actions: NOT TESTED |

### Vendor (12)

| Route pattern | Rendered | Action evidence / status |
|---|---|---|
| `/vendor/home` | PASS | Module search and empty result: PASS |
| `/vendor/all-bids` | PASS | RFQ discovery/filter actions: NOT TESTED |
| `/vendor/bids/:id` | PASS | Populated invited RFQ, required-document upload, quote submit: PASS; other bid actions: NOT TESTED |
| `/vendor/negotiations` | PASS | Negotiation list UI: NOT TESTED; synthetic negotiation API message path: PASS |
| `/vendor/awarded` | PASS | Awarded list actions: NOT TESTED |
| `/vendor/purchase-orders` | PASS | Vendor PO list persistence checked; list controls: PARTIAL |
| `/vendor/purchase-orders/:id` | PASS | Populated issued PO acknowledgement: PASS |
| `/vendor/iravya-procurement/sourcing` | PASS | Page rendered; sourcing action lifecycle: NOT TESTED |
| `/vendor/profile` | PASS | Profile editing/persistence: NOT TESTED |
| `/vendor/settings` | PASS | Settings mutations: NOT TESTED |
| `/vendor/reports` | PASS | Report generation/export: NOT TESTED |
| `/vendor/help` | PASS | Help links/actions: NOT TESTED |

### Platform Admin (25)

| Route pattern | Rendered | Action evidence / status |
|---|---|---|
| `/platform/home` | PASS | Module search: PASS |
| `/platform/dashboard` | PASS | Dashboard filters/actions: NOT TESTED |
| `/platform/billing` | PASS | Billing authorization and view: PARTIAL |
| `/platform/plans` | PASS | Pricing tabs and unapproved draft-price workflow: PASS |
| `/platform/companies` | PASS | Organization list actions: NOT TESTED |
| `/platform/companies/new` | PASS | UI creation workflow: NOT TESTED |
| `/platform/companies/:id` | PASS (nonexistent ID) | Populated detail/mutations: NOT TESTED |
| `/platform/admins` | PASS | Admin lifecycle actions: NOT TESTED |
| `/platform/audit-trail` | PASS | Audit search/export: NOT TESTED |
| `/platform/settings` | PASS | Settings changes: NOT TESTED |
| `/platform/procurement-catalogs` | PASS | Catalog list CRUD: NOT TESTED |
| `/platform/procurement-catalogs/new` | PASS | Catalog creation: NOT TESTED |
| `/platform/procurement-catalogs/:catalogId` | PASS (nonexistent ID) | Populated catalog actions: NOT TESTED |
| `/platform/procurement-catalogs/:catalogId/categories/new` | PASS (nonexistent ID) | Category creation: NOT TESTED |
| `/platform/procurement-catalogs/categories/:categoryId` | PASS (nonexistent ID) | Populated category actions: NOT TESTED |
| `/platform/procurement-catalogs/categories/:categoryId/items/new` | PASS (nonexistent ID) | Item creation: NOT TESTED |
| `/platform/iravya-procurement` | PASS | Platform sourcing list actions: NOT TESTED |
| `/platform/iravya-procurement/:id` | PASS (nonexistent ID) | Populated request actions: NOT TESTED |
| `/platform/iravya-procurement/:id/sourcing` | PASS (nonexistent ID) | Sourcing controls: NOT TESTED |
| `/platform/iravya-procurement/:id/pricing` | PASS (nonexistent ID) | Pricing controls: NOT TESTED |
| `/platform/vendors` | PASS | Directory controls: NOT TESTED |
| `/platform/vendors/new` | PASS | Vendor creation: NOT TESTED |
| `/platform/vendors/:id` | PASS (nonexistent ID) | Populated vendor detail: NOT TESTED |
| `/platform/vendors/:id/edit` | PASS (nonexistent ID) | Populated edit: NOT TESTED |
| `/platform/vendors/:id/coverage` | PASS (nonexistent ID) | Coverage mutation: NOT TESTED |

Authenticated rendering is 65/65; it is **not** 65/65 route action coverage. Previous route batches used nonexistent IDs on all 23 dynamic patterns. Phase 3 populated only three of those patterns in browser workflow: Buyer RFQ detail, Vendor RFQ detail and Vendor PO detail. The other 20 populated dynamic paths remain NOT TESTED.

## Buyer-to-Vendor lifecycle

| Stage | Result |
|---|---|
| Buyer creates RFQ | API-driven; UI creation not tested |
| Buyer supplies line items, attaches required package documents, publishes | API-driven in Phase 2B; UI creation/upload/publish not fully tested |
| Invited Vendor discovers and opens private RFQ | PASS; UI detail route and API authorization |
| Uninvited Vendor denied | PASS; read and quote-submit denial; no quote persisted |
| Vendor uploads quote documents and submits quotation | PASS through actual Vendor form controls |
| Buyer compares quotations and awards L1 | PASS through actual Buyer UI controls and confirmation |
| Buyer creates, submits, rejects/resubmits, approves and issues PO | API-driven, not UI-only; self-approval and staff attempts denied |
| Vendor receives and acknowledges PO | PASS through actual Vendor UI action |
| Audit/notification checks | API persistence checked |

**Conclusion:** lifecycle is partly UI-driven and partly API-driven, not a complete UI-only lifecycle. RFQ create/publish and Buyer PO control coverage remain gaps.

## Responsive, UI, artifacts and defects

Previous Phase 2B responsive checks covered login/pricing at 375, 768, 1024, 1440 and 1920 CSS pixels. Phase 3 procurement adversarial run did not evaluate responsive procurement screens, full keyboard accessibility, focus states, modal/table overflow, or every loading/error state. Those remain NOT TESTED.

Retained screenshots: `frontend/test-results/phase2b-evidence/buyer-quotation-comparison.png` and `frontend/test-results/phase2b-evidence/vendor-po-acknowledged.png`. No Playwright trace is retained; the guarded runner disables tracing in test-mode groups to avoid retaining auth headers. No application defect was confirmed in this phase, so no business code was changed. The only code change is regression coverage in the procurement E2E spec.

## Functional readiness

**PARTIAL / NO-GO for exhaustive functional QA.** The protected route render matrix and selected procurement/billing workflows pass. Action coverage remains incomplete on most routes, 20 populated dynamic routes are untested, and the procurement workflow is not UI-only. These are coverage gaps, not confirmed product failures. External Razorpay Test Mode remains NOT VERIFIED; production remains NO-GO.
