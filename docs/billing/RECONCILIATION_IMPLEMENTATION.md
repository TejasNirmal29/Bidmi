# Reconciliation implementation

`BillingReconciliationService.runOnce(limit)` is a manual, bounded operation that creates and updates existing `ReconciliationRun` records. It is not scheduled. It inspects pending/ambiguous provider operations, fetches only known provider object IDs, resolves provider mode before lookup, and marks missing IDs or inconsistent mappings for operator resolution. The same run checks pending payment records against authoritative provider snapshots.

Known subscription snapshots are applied using the existing subscription lifecycle service within a database transaction and append subscription history. A status mismatch that cannot transition under current commercial policy is retained as operator-required. Customer records are mapped only within the operation's organization. Provider/network failures are recorded with safe diagnostic categories.

The service does not use an unknown operation reference to search/create provider objects, schedule calls, issue invoices, calculate tax, activate entitlements, or modify organization plan assignments. No live credentials or external Razorpay requests were used during verification.
