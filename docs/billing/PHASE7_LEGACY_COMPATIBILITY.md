# Phase 7 Legacy Procurement Compatibility

## Current precedence

The current effective legacy `IravyaProcurementSubscription` remains the only Procurement authorization source. If active within its dates, current access continues even when Core subscription state differs. If missing, suspended, or expired, current checks deny access; Core does not automatically replace that result. This preserves existing behavior and avoids newly granting or reducing access.

| Legacy row | Core state | Current behavior retained |
|---|---|---|
| Active/effective legacy row | Any Core state | Honor existing legacy status/tier/quota/catalog/visibility checks; no Core overwrite. |
| Suspended or elapsed legacy row | Active paid Core | Continue existing deny; no automatic fallback until operational policy and schema rollout are approved. |
| No legacy row | Effective Core trial/paid | No Procurement grant; bridge remains disabled. |
| Any legacy row | Pending, past due, canceled, expired Core | Do not mutate the legacy row; current legacy check remains authoritative. |
| Custom/manual/grandfathered arrangement | Any Core state | Preserve exact row and configuration; no synthesized conversion. |

The mapping identities are approved, but the tier capability matrix and precedence are not. A Core active payment does not migrate, expire, or extend legacy Procurement access. No legacy trial is restarted, and GET requests remain read-only.

## Transition requirements

Collect an authorized read-only inventory and customer cohort impact review. Approve precedence, communication, support exceptions, data retention and rollback. Add DIAMOND support without rewriting old rows. Validate all existing active/suspended/expired/custom cohorts and request/offer/PO histories in an isolated migrated database. Roll out in a disabled-by-default cohort flag and retain original records/audit history. Enable only after synthetic DB and authenticated Buyer/Platform tests pass and release approval is recorded.
