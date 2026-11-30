# Razorpay Mock Upgrade Availability and Browser Runner Handover

Date: 2026-11-27

## Result

The dedicated local runtime now reports server-confirmed Razorpay mock upgrade availability. Availability is advisory and read-only; quote, consent, execution, callback, status, and reconciliation paths independently enforce the same dedicated mock policy and disposable database check. The dedicated runner uses a newly created disposable PostgreSQL database, current migrations, the actual backend and frontend, and a loopback provider. It does not contact Razorpay.

## Changed files for this bounded task

- `backend/src/modules/billing/api/controller.mts` — adds `data.razorpayMockUpgradeAvailable`, evaluates the existing `RAZORPAY_ADAPTER_MOCK` policy, checks the authenticated Buyer permission and verifies the runtime database identity; errors fail closed.
- `backend/src/modules/billing/integration/razorpay-adapter-mock-upgrade.integration.test.mts` — positive/negative availability, authorization, direct-execution guard and cross-tenant assertions; fixture cleanup is scoped to owned plan-price rows.
- `backend/test/deterministic-razorpay-fake.mjs` — exposes subscription, Order and cancellation mutation counts through the local state endpoint.
- `backend/test/run-phase31-authenticated-browser.mjs` — adds the `razorpay-mock-upgrade-workflow` group, owned disposable DB lifecycle, fake/backend/frontend startup, external network guard, browser and connected API integration execution, and owned-resource teardown.
- `frontend/playwright.config.js` — opt-in Chromium DNS block for external destinations in the dedicated run.
- `docs/billing/BIDMI_RAZORPAY_UPGRADE_API_CONTRACT.md` — availability, environment, runner, harness and current test-scope contract.
- `docs/billing/BIDMI_RAZORPAY_MOCK_BROWSER_RUNNER_HANDOVER.md` — this evidence record.

No Buyer component or `razorpay-mock-upgrade-workflow.spec.js` was changed.

## Availability contract

`GET /api/v1/billing/subscription/upgrade/availability` retains existing fields and adds the boolean `data.razorpayMockUpgradeAvailable`. It is true only for an authenticated Buyer `PROCUREMENT_ADMIN` when the existing dedicated execution-policy evaluator passes and the running PostgreSQL identity verifies as the runner's disposable database. It is false for ordinary development, production, standard Razorpay Test Checkout, missing/disabled dedicated configuration, invalid database identity, or non-loopback/external provider configuration. The endpoint performs no provider request or mutation. Non-authorized roles receive the route's normal authorization rejection. All execution endpoints recheck policy and database identity; this flag is not a bearer capability.

The complete schema, environment variable names, Checkout harness callback shape, signed delayed-capture webhook procedure, and request-count endpoint are in [the API contract](BIDMI_RAZORPAY_UPGRADE_API_CONTRACT.md).

## Runner command and evidence

From `J:\Iravya\Bidmi` in PowerShell:

```powershell
$env:BIDMI_PHASE31_ONLY_GROUP = 'razorpay-mock-upgrade-workflow'
node backend/test/run-phase31-authenticated-browser.mjs
```

Executed with exit code 0. The runner created a new `bidmi_test_*` disposable database, applied all 118 current migrations, started its loopback deterministic provider, the dedicated-policy backend and the actual frontend, then cleaned up owned processes, database and temporary state. The backend used its outbound-network block; the browser group enabled external DNS blocking. The authenticated UI spec passed desktop and mobile rendering (2 passed, 0 failed, 0 skipped). Provider mutation counts in that render-only browser spec were zero. Separately, the runner's authenticated HTTP + real PostgreSQL integration passed the complete connected quote/consent/operation/replacement authorization/differential Order/captured payment/signed delayed-capture webhook/source cancellation/finalization path and persisted-state assertions. That integration verifies one differential payment and no duplicate credit/payment effects.

**Acceptance scope limitation:** the existing Playwright spec checks authenticated desktop/mobile rendering and quote-action reachability; it does not drive hosted Checkout callbacks or assert final persisted payment state from the browser. The actual connected lifecycle is covered by the authenticated HTTP integration against PostgreSQL, not by browser-driven Checkout. The mounted Buyer page does not currently inject the documented `openCheckoutHarness`. Thus this is a successful runner/API-contract handover, not full browser Checkout acceptance.

## Security and regression checks

The focused integration covers true availability in the correctly configured isolated runtime and false availability for disabled dedicated policy, ordinary development, ordinary Test Checkout configuration, production, invalid database identity, non-loopback provider configuration, and live provider configuration. It also verifies no provider mutation from availability, rejects a non-admin Buyer and cross-tenant access, and independently blocks direct execution when policy, provider or database identity requirements fail. Existing integration assertions were retained. Fixture cleanup is limited to the test's own plan-price IDs.

Executed checks:

| Command | Result |
|---|---|
| `$env:BIDMI_PHASE31_ONLY_GROUP='razorpay-mock-upgrade-workflow'; node backend/test/run-phase31-authenticated-browser.mjs` | Exit 0; connected HTTP/PostgreSQL integration passed; desktop/mobile UI smoke 2 passed, 0 failed, 0 skipped; 118 migrations applied |
| `npm test` (`backend`) | Exit 0; 543 tests, 543 passed, 0 failed, 0 skipped |
| `npm run typecheck` (`backend`) | Exit 0 |
| `npm run build` (`backend`) | Exit 0 |
| `DATABASE_URL=postgresql://test:test@127.0.0.1:5432/validation; node node_modules/prisma/build/index.js validate` (`backend`) | Exit 0; schema valid; validation only, no database migration |
| `node --check backend/test/run-phase31-authenticated-browser.mjs` | Exit 0 |
| `node --check backend/test/deterministic-razorpay-fake.mjs` | Exit 0 |
| `node --check frontend/playwright.config.js` | Exit 0 |

The full backend test run includes the Razorpay mock availability/connected integration and the existing synthetic integration. No skipped backend tests. The handover makes no claim of real Razorpay acceptance, external network acceptance, or legal invoice issuance.

## Runtime and worktree notes

The checkout was on `feat/checkpoint/e-payment-lifecycle-e2e-verification`, revision `85a2f61777866f3c91c6878741ff83cc9c442c83` at inspection. The working tree already contained extensive unrelated tracked and untracked work. Those files were preserved; no cleanup/reset was performed. The runner refused to overwrite pre-existing Playwright auth state and removes only state and database resources it creates.

## Acceptance decisions

- **Server-confirmed availability and fail-closed execution guards:** GO for the tested dedicated disposable local mock runtime.
- **Dedicated runner startup/teardown and API + PostgreSQL lifecycle integration:** GO for the verified local test scope.
- **Desktop/mobile browser rendering smoke:** GO; 2/2 passed.
- **Browser-driven replacement Checkout completion:** NOT ACCEPTED; current spec/page does not inject the Checkout harness or assert persisted completion in-browser.
- **External Razorpay Test Mode, paid execution, and production:** NO-GO; not exercised or authorized, and execution gates remain disabled.

There were no external Razorpay calls/writes, real collections, production changes, or legal invoice issuance in this task.
