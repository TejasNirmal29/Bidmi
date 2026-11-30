# Phase 4B Buyer Billing Portal

## Scope

The existing Buyer billing portal now presents the current organization plan and Core subscription together, using the existing plan and quota APIs. It displays only persisted subscription, payment, and history values. A legacy organization with no subscription continues to show its existing plan assignment and is not treated as a newly billed customer.

## Subscription overview

The page shows the plan name/code, subscription status, interval, approved amount when present, billing period start/end, renewal date for an active subscription, trial end, payment status, and provider-confirmed scheduled cancellation date. When no subscription exists, the portal explains that the existing organization plan still controls access.

The portal displays pending Core provider operations returned by the tenant-scoped subscription endpoint. Provider object identifiers and raw provider payloads are not shown.

## Payment recovery

A past-due subscription gets a warning with the latest persisted payment state and next step for the organization billing administrator. No automatic payment attempt or unsupported retry button is provided. The warning does not claim to restrict or restore entitlements; those rules remain approval-gated.

## Cancellation

Billing administrators can open a cancellation preview. The action is available only when the backend preview allows it. The dialog explains approved immediate or end-of-period timing and displays current policy blockers. The request uses an idempotency key and remains subject to the backend Razorpay test approval gate. The UI reports success only after provider confirmation; a failed or ambiguous request prompts a state refresh and does not claim cancellation.

Cancellation does not assign a new organization plan or touch Iravya Procurement access.

## Upgrade and downgrade preview

Billing administrators can compare a target plan and interval against current features and quota use. The preview shows quota excess, feature changes, effective-date/proration information only when policy provides it, and blocking reasons. The experience states that it is preview-only; execution remains disabled. It never deletes customer records to satisfy a downgrade quota.

## History and unavailable records

Existing paginated payment and subscription history remains in the page. Amounts and dates come from persisted approved prices and payment/subscription rows. The portal does not manufacture invoices, retries, renewal dates, or payment status. Errors and empty states state when records are unavailable or absent.

## Procurement boundary

The page calls only `/api/v1/billing/*`. Its Core plan, preview, cancellation, payment, and history APIs do not address Procurement subscription endpoints. Procurement trial records and entitlements remain unchanged.
