# Provider operation recovery

`BillingProviderOperation` records a durable reservation before any provider write. Its uniqueness scope is organization, operation type and internal idempotency key; the request fingerprint and provider mode must match on replay. A duplicate request returns the existing completed provider object when known, or fails closed with a reconciliation-required result.

The create path moves `PENDING` to `SUBMITTED` before making the network request. A definitive provider 4xx is recorded as failed. A timeout, network error, 5xx or other ambiguous response is recorded as `AMBIGUOUS` with reconciliation pending. The service never repeats an ambiguous subscription-creation POST.

Manual bounded reconciliation may fetch an already-known provider object ID. It does not guess by customer or plan. When an ambiguous create has no provider object ID, the operation becomes `RECONCILIATION_REQUIRED` / `OPERATOR_REQUIRED`; an operator must resolve the provider dashboard/account evidence before any new operation is authorized. Provider mode mismatches also require operator review.

The service exposes no scheduler and performs no automatic Razorpay calls. Every provider call is behind the typed adapter and disabled-by-default configuration. Live mode additionally requires an explicit authorization flag and approval reference; credentials alone do not enable it.
