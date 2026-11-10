# Open Defects and Gaps — Phase 28 Update

## Phase 28 current gaps (2026-10-28)

1. **Commercial configuration:** BASIC/BUSINESS monthly and annual prices, currency, tax, trial/cancellation policy, total billing cycles, and four Test Mode Plan IDs are not approved or mapped. Checkout stays unavailable.
2. **Provider verification:** Razorpay credentials have not been verified with Razorpay. No Dashboard settings, provider API, public Dev Tunnel, webhook delivery, actual checkout, or reconciliation were exercised. Test Mode payment remains unverified.
3. **SMTP and outbound email:** the previously exposed SMTP credential must be rotated before any SMTP use. A durable lifecycle email outbox with retries/status is incomplete; only selected in-app notification persistence and deduplication are verified.
4. **Trial policy:** eligibility, duration, limits, conversion, expiry, grace, and re-trial terms remain unapproved; no automatic trial enrollment is allowed.
5. **Entitlement completeness:** central billing/product/file guards and selected role/tenant paths pass, but all routes/actions/files/quotas/member limits and trial/subscription boundary states have not been inventoried and tested. Existing organizations remain `billingEnforced=false`.
6. **Browser coverage:** 38 passed, 0 failed, 2 skipped across separate Phase 28 groups. One legacy billing/procurement fixture and one vendor tenant-context case remain skipped. Keyboard/screen-reader/focus/contrast coverage is incomplete; mocked browser checkout is not provider verification.
7. **Prisma index drift:** read-only diff identified nine legacy DB-only indexes to retain and textual `IN`/`ANY` rendering for the current-subscription partial uniqueness predicate. No index changes were applied. See `PHASE28_INDEX_DRIFT.md`.
8. **Database privilege posture:** the development app role is a PostgreSQL superuser. No privilege changes were made; reduce privilege only through a separately reviewed operational change.
9. **Historical runtime identity:** Phase 28 confirmed the current Prisma development target is `bidmi_dev/public`; the identity of the already-terminated historical failing backend process cannot be reconstructed.

Phase 28 verification: isolated backend 221/221; authenticated/public browser groups 38 passed, 0 failed, 2 skipped; TypeScript, Prisma validation, frontend lint/build, migration safety and policy checks passed as recorded in `PHASE28_*.md`. `bidmi_dev` was not modified. Production remains NO-GO.

---

Historical Phase 27 and earlier findings follow; preserve them as records, superseded by the current Phase 28 status above.

## Phase 27 current gaps (2026-10-28)

## Phase 27 current gaps (2026-10-28)

1. **Browser execution:** Vite became ready, but Playwright produced no case results. The configured Playwright Chromium binary is absent in this environment and the project requests the Chrome channel. Authenticated browser coverage remains outstanding.
2. **Commercial configuration:** BASIC/BUSINESS monthly and annual prices, cycle counts, tax/trial/cancellation terms, and four Test Mode Plan IDs are not approved or mapped. Checkout remains correctly unavailable.
3. **Razorpay external verification:** provider credentials, Dashboard configuration, webhook tunnel routing, checkout, event delivery, and provider reconciliation were not verified. No provider or Dashboard actions were taken.
4. **SMTP operations:** customer registration is opt-in. The previously exposed SMTP credential must be rotated before enabling SMTP; delivery and lifecycle notification operations are unverified.
5. **Trial and entitlement policy:** no approved trial terms exist. Existing organizations remain `billingEnforced=false`; do not enroll trials or enable paid entitlements without approved policy.
6. **Durable notifications:** the UI displays persisted billing state, but durable email/delivery flows for registration verification, trial reminders, payment failure/recovery, renewal and Enterprise sales are not verified complete.
7. **Access coverage:** the central entitlement bridge and some domain guards exist, but the route/action/file/quota coverage matrix has not been exhaustively verified.
8. **Prisma index drift:** a prior read-only comparison reported nine legacy DB-only indexes and a missing Prisma-represented partial current-subscription uniqueness index. Phase 27 could not refresh that comparison because `localhost:5432` was unreachable (Prisma P1001). No drift was changed. Recheck against the intended development database when available; preserve SQL-owned invariants and review any candidate drops individually.
9. **Historical runtime report:** the previously reported `billingEnforced` mismatch was addressed on the verified development database in the preceding phase: all 85 migrations are applied, the backup/restore was verified, and original organization/user/notification counts were preserved. The original failed process/database identity remains unprovable because that process is gone.

Phase 27 verification: backend isolated suite 220/220; typecheck, Prisma validation, frontend lint/build, migration safety 3/3, release-gate 6/6, isolation policy 5/5, frontend utility tests 3/3. Browser test command stalled before reporting cases. See `PHASE27_*.md`. Production remains NO-GO.

---

Historical Phase 25 and earlier findings follow; they are preserved as records and may be superseded by the current Phase 27 state above.

## Phase 25 current gaps (2026-10-28)

1. **Runtime database mismatch:** the user's backend log shows Prisma selecting `organizations.billingEnforced`, absent from its database. The database behind PID 19568 has not been identified. Migration `20261028150000_billing_entitlement_enforcement` and the new `20261028160000_customer_registration` were not applied to the preserved Phase 14 DB or that unidentified runtime.
2. **Registration operations:** buyer registration is implemented but disabled by default. SMTP delivery, retry operations, abuse monitoring and a durable outbound-email worker are not verified/complete.
3. **Trial policy:** no approved trial duration, eligibility, mapped package/quotas, payment-method requirement, reminders, conversion or expiry/data-retention policy. Enrollment remains disabled.
4. **Vendor onboarding:** public vendor self-registration and its organization/approval model remain unsupported; vendor account creation remains invitation-based.
5. **Entitlement coverage:** new buyer tenants are billing-enforced on a zero-feature internal placeholder, but every feature/quota and alternate-route/action path has not been inventoried and tested.
6. **Browser execution:** three registration tests are discoverable, but two runs stalled after Vite ready without producing any case results. Full authenticated/settings/trial/tenant-isolation coverage remains outstanding.
7. **Settings and notifications:** organization profile and team/security/billing foundations exist, but full customer settings coverage and durable email lifecycle notifications are incomplete.
8. **Razorpay and production:** prices, cycle counts, policies and Test Mode Plan IDs are missing/unapproved; provider, webhook, public tunnel and production gates were untouched. Production remains NO-GO.

Phase 25 verification: backend 219/219 on 85 disposable migrations; typecheck, Prisma validation, frontend lint/build, migration safety 3/3, release policy 6/6 and isolation policy 5/5 pass. No migration was applied to a preserved database. See `PHASE25_*.md`.

## Phase 24 current gaps (2026-10-28)

1. Public SaaS organization registration, email verification, and guided onboarding are absent. Do not expose signup until initial status and entitlements are safely defined.
2. Trial duration, eligibility, feature/limit package, conversion, expiry, grace, and re-trial policy are unapproved; automation remains disabled.
3. Opt-in central billing enforcement now denies product/file access without effective verified subscription evidence, and trial expiry is scheduled. Existing tenants remain on legacy plan behavior (`billingEnforced=false`); registration does not yet opt new organizations in, and every quota/feature endpoint still needs an audit.
4. Organization settings UI and API now include company type and billing email; additive migration is not applied to preserved Phase 14 DB. Latest changed-field browser test remains unverified.
5. Durable lifecycle notifications for verification, trial, billing, and Enterprise are not implemented as a complete workflow.
6. Enterprise inquiry intake and platform forward-only review now exist with idempotency and audit logging. Quote/approval/contract acceptance/custom entitlement/manual settlement/expiry and sales notification workflow remain incomplete; retention/notification ownership is undecided.
7. Razorpay Test Mode IDs, commercial terms, tunnel forwarding/Dashboard events, and external test authorization remain unresolved. No external calls were made.
8. Latest local verification: backend 216/216 with 84 migrations, typecheck, frontend lint/build, migration safety 3/3, release policy 6/6, and isolation policy 5/5 passed. Focused public Pricing browser suite passed 3/3; authenticated settings and full suite need rerun. Phase 14 DB untouched. Production remains NO-GO.

See `PHASE24_OPEN_DECISIONS.md` for the operator decisions needed to proceed.

## Phase 23 current gaps (2026-10-28)

1. Commercial owner approval is missing for BASIC/BUSINESS amounts, GST, trial, renewal/failure/cancellation/refund policy, total billing cycles and exact feature limits. Draft price values are not chargeable configuration.
2. Four Test Mode Plan IDs are missing. Provider-side Plan amount/currency/interval and account mode have not been fetched or verified.
3. Test Key ID prefix and backend secret presence were checked, but credentials/subscription capability were not verified against Razorpay. Provider remains disabled.
4. The supplied `...-5000...` tunnel is unverified. Local port 5000 belongs to another Node app; guarded backend is 51000. Tunnel ID, forwarding, access policy, expiry, HTTPS reachability and Dashboard delivery history are unknown. Do not reconfigure or probe without authorization.
5. No disposable external-payment-only synthetic organization has been designated; do not reuse the Phase14 E2E tenant by default.
6. No external API call, Dashboard change, checkout, signed webhook delivery, payment persistence, provider/local reconciliation or paid entitlement was verified. Explicit authorization remains absent.
7. Browser suite retains two skips (production-only case passed separately in Phase22; legacy Core/Procurement separation lacks an active legacy subscription fixture). Provider-backed browser checkout, failure, cancellation, renewal and payment-history states remain unverified.
8. Production payment/release remains NO-GO.

Phase 23 grouped browser result: 8 groups, 35 passed, 2 skipped, 0 failed. Backend 196/196 and supporting local policy/build checks passed. See `PHASE23_TEST_RESULTS.md`; mocked/local evidence is not external payment evidence.

## Phase 22 current gaps (2026-10-28)

1. Approved recurring commercial terms and per-plan feature/limit decisions are missing. Existing price figures are draft-only.
2. Four Razorpay Test Mode Plan IDs and approved monthly/annual total cycle counts are missing.
3. Test credentials have correct Test Key ID prefix and backend-only presence, but were not verified with Razorpay.
4. Supplied tunnel target port, expiry, reachability, access policy and Dashboard configuration remain unknown; port 5000 is a development API and webhook ingress is disabled.
5. No explicit authorization for the first provider request, Dashboard change or checkout; no external payment/event/reconciliation evidence exists.
6. Legacy Core-versus-Procurement browser test remains skipped without an active legacy subscription fixture; creating one in the E2E organization would alter its access state.
7. Payment failure, real subscription status, cancellation and provider invoice/history flows remain unverified in browser because no provider-backed subscription exists. Enterprise Contact Sales URL/workflow is not configured.
8. Production payment and release remain NO-GO.

Phase 22 browser run passed 35 tests across 8 groups, skipped 2, failed 0; the production bundle case separately passed 1/1. See the Phase 22 reports for the exact coverage boundary.

---

Historical Phase 20 entries retained below.

## Phase 21 current gaps (2026-10-28)

1. **Commercial and plan mapping:** approved BASIC/BUSINESS amounts, currency, tax, term/cycle count, renewal/cancel/failure policy and four Test Mode Plan IDs remain missing. Enterprise custom prices/contracts require an approved process.
2. **Tunnel target/reachability:** supplied `...-5000...` URL was not probed; tunnel CLI/config metadata was unavailable. Port 5000 runs a development API and port 51000 is guarded; both have webhook/provider processing disabled. Verify target, expiry, and intended isolated backend before Dashboard configuration.
3. **External authorization:** no authorization to make a Razorpay API request or Dashboard change; no actual test payment, webhook delivery, provider reconciliation, or verified paid entitlement occurred.
4. **Invoice and enterprise lifecycle:** customer invoice retrieval/issuer and complete quote/contract/manual-payment/expiry/audited activation remain incomplete.
5. **Lifecycle coverage:** pause/resume webhook events are unsupported; do not subscribe to them until state mapping and transitions exist. Retry/grace/refund/cancellation policy still needs business approval.
6. **Browser coverage:** stable grouped runner is available, but one legacy Procurement test remains skipped. Full registration/password reset and every billing lifecycle action are not covered.
7. **Accessibility:** responsive tests are partial; exhaustive 375/768/1024/1440/1920 billing controls, keyboard/focus, screen reader, and formal contrast evidence remain absent.
8. **Production release evidence:** backups/restore, monitoring/rollback, deployment authorization and production payment verification remain absent.

Phase 21 verified grouped browser execution (8 groups, 31 passed, 2 skipped, 0 failed), backend 196/196, typecheck, lint/build, Prisma validation, migration safety (3/3), release policy (6/6), and isolation policy (5/5). See `PHASE21_TEST_RESULTS.md`; these results do not satisfy external Test Mode or production gates.

---

Historical Phase 20 entries retained below.

Updated 2026-10-28. Prior Phase 19 entries are preserved as history; the following items remain open or newly confirmed.

## Blockers

1. **Commercial approval:** no approved BASIC/BUSINESS price, tax, term/cycle count, renewal, retry/grace, refund, cancellation or entitlement policy established for real billing.
2. **Razorpay Test Mode setup:** approved test credentials, four mapped plan IDs and reachable approved webhook endpoint/signing secret not evidenced. Runtime intentionally disables provider operations.
3. **Explicit authorization:** no authorization to make the first real Razorpay API call or dashboard change; stop at this boundary pending explicit approval after prerequisites are supplied.
4. **Combined Playwright:** shared IP-based auth limiter produces 429 collisions in one monolithic invocation. No production limit/MFA weakening is acceptable. One-command orchestration fix not completed.
5. **Billing E2E fixtures:** five billing-management scenarios skip without synthetic authenticated Buyer admin/staff, Platform MFA admin and tenant/operation fixtures. One production-bundle-only scenario is intentionally skipped locally.
6. **Customer invoices:** invoice model exists, but buyer invoice download/API and approved invoice issuer path are absent.
7. **Enterprise contracts:** custom quote, acceptance, contract-backed entitlements, manual invoice and expiry/renewal lifecycle are absent.
8. **Plan changes:** upgrade/downgrade preview exists; execution remains disabled pending business/provider policy.
9. **Accessibility/security coverage:** no Phase 20 Axe/full keyboard/focus/contrast test; exhaustive authenticated controls, CSRF/session and cross-tenant document retrieval checks are not established.
10. **Release evidence:** operator-approved environment evidence, production backup/restore, monitoring/rollback, deployment and production payment validation remain absent.

## Verified in Phase 20

Fresh isolated backend: 195/195 passed. Backend typecheck, configured frontend lint and frontend production build passed. Razorpay remained disabled and no external request was made. See `PHASE20_TEST_RESULTS.md` and the individual Phase 20 reports.
