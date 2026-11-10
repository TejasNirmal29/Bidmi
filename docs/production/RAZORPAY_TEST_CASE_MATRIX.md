# Razorpay Case Matrix — 2026-10-27

Status labels: **MOCK PASS** means current backend tests provide deterministic local evidence; **SOURCE ONLY** means implementation was inspected without scenario execution; **BLOCKED** means required policy/provider execution is absent; **MISSING** means no supported implementation was found.

| Case | Status | Evidence / limit |
|---|---|---|
| Customer create/deduplication and organization mapping | BLOCKED | `createCustomer` is not wired into checkout; no provider-side dedup proof |
| Monthly/yearly plan mapping and provider price match | MOCK PASS / BLOCKED | Approved DB/policy equality is tested; no live provider plans; `total_count` term missing |
| Checkout eligibility, unapproved-plan rejection, duplicate/concurrent checkout | MOCK PASS | Policy and repository tests; external create not executed |
| Subscription creation and ambiguous timeout handling | MOCK PASS / BLOCKED | Provider operation state prevents automatic repeat; request still lacks required `total_count` |
| Pending/created/authenticated/active states | MOCK PASS | Mapping and verification code tests; real authorization not run |
| Successful/failed payment and amount/currency mismatch | MOCK PASS | Deterministic provider mocks and webhook/verification tests |
| Renewal, retry/recovery, past-due/halted | MOCK PASS / BLOCKED | State logic tested; provider retry timing and actual recovery not observed |
| Immediate and cycle-end cancellation | MOCK PASS / BLOCKED | Cancel API contract and state tests; no external cancellation |
| Expiration/completion | MOCK PASS | Mapping logic tested; no provider event round trip |
| Refunds | MISSING | `payment.refunded` is not in the supported webhook event set; refund lifecycle not verified |
| Duplicate/replayed webhook event | MOCK PASS | Event ID dedupe and durable inbox tests; real delivery not exercised |
| Invalid signature/raw-body mismatch | MOCK PASS | HMAC/raw-body tests; real provider delivery absent |
| Out-of-order webhook | SOURCE ONLY / MOCK PASS | Synchronizer fetches current provider status; no external reordered delivery |
| Webhook persistence failure/retry/lease | MOCK PASS | Durable inbox/worker tests; production queue/monitoring not verified |
| Provider timeout/rate limit | MOCK PASS | HTTP adapter retry classification; no real network call |
| Reconciliation after missed webhook / provider-local disagreement | MOCK PASS / BLOCKED | Candidate/operation logic present; no provider account execution |
| Cross-tenant payment/subscription access | MOCK PASS | Organization predicates and billing integration tests; complete endpoint matrix absent |
| Price mismatch and checkout replay | MOCK PASS | Server-side policy/price comparisons; no provider transaction |
| Enterprise contact-sales / BASIC undefined | MOCK PASS | Public UI tests exist historically; business approval remains pending |
| Audit history | MOCK PASS | Durable internal event/history/audit rows tested; production monitoring not verified |

Current independent full suite passed 190 tests. No external calls were authorized or made. Current provider API contract still needs an approved cycle count before it can create a subscription.
