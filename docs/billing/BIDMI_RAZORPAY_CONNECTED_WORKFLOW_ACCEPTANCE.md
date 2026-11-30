# BID MI — Razorpay Connected Upgrade Workflow Acceptance

**Date:** 26 November 2026  
**Repository:** `J:\Iravya\Bidmi`  
**External Provider Writes:** **0 executed** (all Razorpay execution gates remain disabled by default).

---

## 1. Runtime & Authenticated API Integration

- **Routes (`backend/src/modules/billing/api/routes.mts`):**
  - `POST /api/v1/billing/subscription/upgrade/razorpay/execute` (`requirePermission("PROCUREMENT_ADMIN")`, `validate(SyntheticUpgradeExecuteDto)`)
  - `POST /api/v1/billing/subscription/upgrade/razorpay/operations/:operationId/reconcile` (`requirePermission("PROCUREMENT_ADMIN")`, `validate(UpgradeOperationParams, "params")`)
- **Controller (`backend/src/modules/billing/api/controller.mts`):**
  - `executeRazorpayReplacementUpgrade`: Strictly gated by `isRazorpayReplacementUpgradeEnabled()` (returns HTTP 404 when disabled). Composes `createRazorpayReplacementUpgradeCoordinator()` with `PostgresUpgradeCreditReservationAdapter`, `PostgresUpgradeEntitlementActivationAdapter`, and `PostgresUpgradeInvoiceAdapter`, and invokes `coordinator.executeFromPersistedQuote()`.
  - `reconcileRazorpayReplacementUpgrade`: Strictly gated by `isRazorpayReplacementUpgradeEnabled()` (returns HTTP 404 when disabled). Calls `UpgradeReconciliationWorker.reconcileSingleOperation(organizationId, operationId)` using a tenant-scoped read-only provider fetch. It does not call `runOnce(10)` and does not advance/finalize an operation.

---

## 2. Verification Results

- **Backend Full Isolated Suite (`cd backend; npm test`):** **539 passed, 0 failed, 0 skipped** (historical baseline; it does not cover the corrections in this follow-up).
- **Backend Typecheck (`cd backend; npm run typecheck`):** **Passed** (0 errors).
- **Backend Build (`cd backend; npm run build`):** **Passed** (`dist/index.mjs` emitted).
- **Prisma Schema Validation (`cd backend; npx prisma validate`):** **Valid**.
- **Frontend Lint & Build (`cd frontend; npm run lint; npm run build`):** **Passed** (0 errors; Vite transformed 4,064 modules).

---

## 3. Remaining External Blockers

1. **Test Mode Experiment Authorization:** `BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED` and `BILLING_RAZORPAY_REPLACEMENT_UPGRADE_APPROVAL_REF` remain unset/disabled until separate explicit authorization is granted.
2. **Finance / Tax / Legal Approvals:** Required before enabling any chargeable production execution or legal tax invoice issuance.
