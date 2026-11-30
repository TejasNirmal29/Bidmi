# Phase 3B Buyer Billing Portal

The protected `/buyer/billing` page is connected to the existing RTK Query API, buyer authentication, application shell, plan feature definitions, and backend usage/quota service. Plan data and prices come from server-side current records and approved policy; missing prices stay absent. The page makes no entitlement or Procurement changes.

Organization members may review current plan, configured options, feature flags, limits, and usage. Billing history and checkout controls are shown only to the existing `PROCUREMENT_ADMIN` permission. The administrator view includes current Core subscription state, payment status, period/trial dates, paginated subscription history, paginated payment history, and durable checkout operation status.

Checkout requires both backend approval and a plan price marked available by the server. The page obtains an idempotency key for the user's current selection, prevents repeated clicks, does not open Checkout on page refresh, and blocks a second checkout while the subscription is active or pending. Razorpay's script is loaded only after checkout authorization is returned. Checkout dismissal and provider failures are not translated into a locally asserted failed subscription. The success callback submits provider identifiers/signature for backend verification and then refreshes persisted state.

The page presents an explicit unavailable state when price, customer mapping, full commercial policy, or test-mode configuration is missing. It does not display fabricated invoice/tax records or treat plan quotas as prices. Existing organization plan access remains unchanged.
