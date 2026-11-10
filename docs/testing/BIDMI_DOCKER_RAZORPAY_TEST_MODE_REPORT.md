# BID MI Docker and Razorpay Test Mode Readiness

**Audit date:** 2026-11-04  
**Scope:** Local Docker readiness, repository configuration, provider authorization status, and read-only tunnel reachability check.

## Verdicts

| Area | Result | Evidence |
|---|---|---|
| Docker local stack | **BLOCKED** | Docker CLI and Compose are installed, but the `desktop-linux` daemon pipe is unavailable. No containers were started. |
| Existing Compose suitability | **NOT SAFE FOR LOCAL TESTING** | `infra/docker-compose.yml` is the production stack: `.env.production`, GHCR images, durable `/mnt/racca-data/bidmi` bind mounts, and `uploads_init` ownership changes. `.env.production` is absent. It was not run. |
| Local migrations / health | **NOT RUN** | No Docker database/container was available. Prior disposable PostgreSQL migration results are recorded in the local billing E2E report; they are not Docker evidence. |
| Razorpay Test Mode | **NO-GO** | Local `backend/.env.development` reports provider mode `disabled`; checkout and approval flags are false. No external API calls were made. |
| Public webhook tunnel | **NOT VERIFIED** | A status-only `HEAD` request to the previously supplied HTTPS URL failed with `HttpRequestException` and no HTTP response. This does not establish whether the tunnel is down or the execution environment blocked network access. |
| Production | **NO-GO** | No deployment or production resources were accessed. Existing approval, provider, tax, server, and operations blockers remain. |

## Safe local Compose preparation — 2026-11-04

Created an isolated Compose project and local-only environment template:

- `infra/docker-compose.local-integration.yml`
- `infra/.env.local-integration.example`
- `infra/nginx/nginx-local-integration.conf`
- `backend/Dockerfile.dockerignore` (root uploads excluded from backend context)
- `frontend/Dockerfile.dockerignore` (frontend build context allowlist)

The project builds from the existing backend and frontend Dockerfiles. It defines the frontend, backend API, PostgreSQL, a local Mailpit SMTP sink, a one-shot migration service, an isolated storage initializer, and the existing email outbox worker. The worker is configured only for the internal Mailpit sink with a local synthetic marker; it has no public SMTP route. Uploads, invoices, and database state use Compose project-scoped named volumes. PostgreSQL has no published host port and is on an internal network. Only the frontend is published, bound to `127.0.0.1` on configurable port `5187`. Nginx proxies API, upload, and socket paths to the backend over the internal network.

During preparation, the root build context was found to contain `data/uploads`. The backend Dockerfile-specific ignore now excludes that upload tree, and a frontend Dockerfile-specific allowlist limits its root build context to `frontend/` and `shared/`. No upload files were opened or sent to a build. The backend image is run with `NODE_ENV=local-integration` because the production image prunes the development-only `pino-pretty` package; using `NODE_ENV=development` would select a missing logger transport.

The API’s trial-expiry and other in-process jobs run with the backend. Checkout, Razorpay webhook ingress, entitlement activation, and invoice reconciliation remain disabled. The separate email worker is configured for the local Mailpit sink only. The template contains no Razorpay credentials and does not load `backend/.env.development` or `.env.production`. A real Razorpay call cannot be made from this stack.

Upload antivirus scanning is disabled in this local template because no scanner service is included; upload malware-scanning tests are therefore not part of this configuration. Do not use it to assess production upload security.

**Compose static validation:** `docker compose --env-file infra/.env.local-integration.example -f infra/docker-compose.local-integration.yml config --format json` exited 0. Assertions passed for all six expected services, no database host port, internal DB network, named-only DB/backend data volumes, localhost-only frontend binding, absent production mounts/images/config, absent provider credentials, and disabled provider/invoice gates. This validates Compose parsing and resolved isolation configuration only; it does not verify image builds, start-up, migrations, health, browser/API connectivity, or volume permissions.

The existing fake-provider adapter is intentionally bound to its isolated host test harness: it requires a `NODE_ENV=test` disposable database attestation and a `127.0.0.1` provider URL. The Compose API instead connects to the database service over Docker networking. I did not weaken that guard or claim that this Compose project executes billing checkout. Existing fake-provider browser/integration evidence remains separate. A Docker-native fake-provider E2E needs an explicitly designed and tested isolated harness adapter before billing gates can be enabled.

### Docker/WSL diagnosis

- Docker CLI 29.8.2, Docker Desktop CLI 4.95.0, Compose v5.6.0; active context `desktop-linux`.
- Docker daemon connection failed because `npipe:////./pipe/dockerDesktopLinuxEngine` is absent. No Docker Desktop/backend process was running in the check.
- `wsl --list --verbose` returned `Wsl/E_ACCESSDENIED`. Querying Windows services failed because this execution context could not open the Service Control Manager. The expected `%LOCALAPPDATA%\Docker\log\host` directory was absent, so startup logs were unavailable.
- Available disk at inspection: approximately 18.8 GB on `C:` and 51.4 GB on `J:`. Disk is not the observed startup failure.
- No WSL reset, volume prune, uninstall, data deletion, Docker Desktop start, container creation, or migration was attempted.
- Operator action: start Docker Desktop normally in the signed-in Windows session and confirm its Linux engine/WSL distribution reaches Running. If WSL still returns access denied, an authorized Windows operator must inspect Docker Desktop startup diagnostics and WSL/service permissions. Do not reset WSL or prune data as a diagnostic shortcut.

Once the engine is confirmed healthy, the intended startup command is:

```powershell
docker compose --env-file infra/.env.local-integration.example -f infra/docker-compose.local-integration.yml up --build --wait
```

This has **not** been run. The `migrate` service uses `prisma migrate deploy` and the backend waits for its successful completion; migration count/result remains **NOT RUN** for Docker. Frontend and API health, Mailpit readiness, worker operation, storage writability, and browser/API smoke remain **NOT TESTED**.

Mailpit is isolated to the backend network and has no host-published SMTP/UI ports. Compose uses its documented `/mailpit readyz` health check; no Mailpit container was started to verify runtime readiness. [Mailpit health-check documentation](https://mailpit.axllent.org/docs/integration/healthcheck/)

### Local preparation verification

| Check | Result |
|---|---|
| Compose resolved-config parse | **PASS**, exit 0; six services resolved without Docker daemon access |
| Isolation assertions | **PASS**; database unpublished/internal, project-named DB/upload/invoice volumes, frontend loopback-only, no production env/path/image, provider credentials absent, billing gates disabled |
| Docker build contexts | **PASS (static inspection)**; backend excludes root `data/uploads`; frontend context allowlists only `frontend/` and `shared/` |
| Image build / container startup | **BLOCKED / NOT RUN**; daemon pipe unavailable |
| Migration / service health / Buyer browser / fake-provider billing E2E in Docker | **NOT RUN** |

## Local Docker inspection

- `docker` is installed and the active context is `desktop-linux`.
- `docker info` could not connect to `npipe:////./pipe/dockerDesktopLinuxEngine` because the pipe was not present. Therefore service health, images, volumes, local ports, and Docker migration execution are **NOT VERIFIED**.
- The checked-in `infra/docker-compose.yml` is not a local integration harness. It loads `.env.production`, expects production image references, binds the default `/mnt/racca-data/bidmi/{database,uploads,backups}` directories, and includes an initializer that creates directories and changes upload ownership. It also defines production backup and infrastructure services. Running it for this task could touch persistent non-test data, so it was not invoked.
- `backend/src/app.mts` starts the durable webhook worker when its webhook runtime is enabled, and starts invoice reconciliation only when its approved invoice runtime is enabled. The email outbox has a separate `email_outbox_worker` service. Local Compose now declares that worker against Mailpit, while billing webhook and invoice workers remain disabled by policy. API startup jobs remain embedded. No container or worker runtime was verified.
- No isolated Docker Compose integration profile, disposable named database volume, or local HTTPS tunnel configuration existed in the inspected setup before this update; a safe app-stack Compose file is prepared below, but no tunnel is configured.

## Configuration status (values redacted)

Presence checks were performed against `backend/.env.development`; secret values were not printed or copied.

| Setting | Local observation | Meaning |
|---|---|---|
| Razorpay key ID | Present; has `rzp_test_` prefix | Suggests a Test key format only; merchant ownership and validity are not verified. |
| Razorpay key secret | Present | Presence does not prove authorization or account identity. |
| Webhook signing secret | Present | Presence does not prove it matches the Dashboard webhook. |
| Provider mode | `disabled` | No provider operation should run. |
| Test approval / checkout flags | Disabled | Checkout remains gated. |
| External verification authorization reference | Missing | No authorized provider read or write operation can be established. |
| Expected Razorpay account ID | Missing | Local webhook merchant binding cannot be configured from verified merchant evidence. |
| Commercial policy JSON | Missing | Proposed prices and terms are not approved runtime policy. |
| Production env file | Absent | Production Compose cannot be safely resolved or run from this checkout. |

Configuration presence is not proof that credentials are isolated, current, authorized, or associated with the intended merchant. No secret values are included in this report.

## Existing plan candidates

The repository lists these six **unverified candidates**. Amounts are proposed gross INR values in paise; the local inventory is not proof of merchant account, Test Mode, amount, currency, interval, or plan ownership.

| Mapping | Candidate ID | Gross paise | External result |
|---|---|---:|---|
| BASIC_MONTH | `plan_Tvc4oiPXLmRGAv` | 1,180,000 | **BLOCKED** — no authorized read-only verification |
| BASIC_YEAR | `plan_Tvc75n4yVR7qjF` | 14,160,000 | **BLOCKED** — no authorized read-only verification |
| BUSINESS_MONTH | `plan_Tvc97TN170jln4` | 2,360,000 | **BLOCKED** — no authorized read-only verification |
| BUSINESS_YEAR | `plan_TvcBEI2cTJOFAs` | 28,320,000 | **BLOCKED** — no authorized read-only verification |
| ENTERPRISE_MONTH | `plan_TvcE02k1frJswL` | 3,540,000 | **BLOCKED** — no authorized read-only verification |
| ENTERPRISE_YEAR | `plan_TvcGQZNV9Ss9Nc` | 42,480,000 | **BLOCKED** — no authorized read-only verification |

No plans were created or changed, and no provider request was sent.

## Webhook and payment status

- The supplied URL was probed with a single `HEAD` request only. The client received no HTTP response; HTTPS reachability, route/method behavior, Dashboard account, event delivery attempts, and response codes remain **NOT VERIFIED**.
- No webhook payload was sent to the public tunnel. No new tunnel was opened and no Razorpay Dashboard setting was modified.
- Raw-body HMAC verification, account ID binding, durable inbox, worker processing, replay handling, and idempotency have local synthetic test evidence in `BIDMI_LOCAL_BILLING_E2E_REPORT.md`. These results do not prove the configured Dashboard secret, tunnel delivery, or real provider operation.
- No subscription, checkout session, payment, invoice, or external webhook was created or processed in Razorpay Test Mode.

## Exact blockers and operator actions

1. **Docker operator:** Start Docker Desktop normally in the signed-in Windows session and confirm the `desktop-linux` engine is healthy. The dedicated isolated Compose configuration is now prepared and statically validated. Then run the exact startup command in this report and verify container health, migrations, storage and worker readiness. Do not point this run at `infra/docker-compose.yml` or production data paths.
2. **Finance / business owner:** Record approval references for six prices and billing intervals, subscription term, trial eligibility, renewal, cancellation and payment-failure rules. Proposed gross values are not approved values.
3. **Tax / Finance:** Approve applicability, tax jurisdiction, issuer identity, numbering/retention, invoice treatment and refund/credit-note rules before payment or invoice execution.
4. **Razorpay account owner / approver:** Provide written Test Mode authorization naming the merchant account, operator, time window, exact read/test actions, six candidate mappings, test limits, and cleanup/disable procedure. Read-only plan verification and creating a test subscription are distinct authorized actions.
5. **Infrastructure/security operator:** Provide isolated Test Mode credentials through approved secret storage, verified expected account ID, approved HTTPS tunnel endpoint, signing-secret configuration/rotation procedure, and staging-equivalent routing evidence. Never place secrets in this report or commit them.
6. **After prerequisites:** Verify the six plans read-only first. Then, under separate explicit authorization for a synthetic first payment, enable only the necessary isolated Test Mode gates, exercise one BASIC Monthly transaction, and verify provider evidence against the durable inbox, subscription, entitlement, Buyer history, and invoice gates. Keep Live Mode disabled.

## Commands and outcomes

| Check | Result |
|---|---|
| `docker context show` | Exit 0; `desktop-linux` |
| `docker info --format ...` | Failed to connect to Docker Desktop Linux engine pipe; daemon status unavailable |
| `docker compose version` | Exit 0; Compose v5.6.0 |
| Environment presence/status inspection | Completed; values redacted; see configuration table |
| HTTPS tunnel `HEAD` check | No HTTP response (`HttpRequestException`); reachability **NOT VERIFIED** |
| Razorpay API / Dashboard | **Not called or accessed** |
| Compose startup / migrations / browser payment | **Not run** — Docker unavailable and external prerequisites missing |

## Final decisions

- **Local Docker configuration:** PREPARED; Compose config validation PASS.
- **Local Docker runtime:** NO-GO/BLOCKED until Docker Desktop’s Linux engine is available and container build/start/migration/smoke evidence is collected.
- **Provider plan verification:** BLOCKED pending written external-verification authorization and confirmed merchant identity.
- **First Razorpay Test Mode payment:** BLOCKED pending Docker isolation, commercial/tax approval, provider authorization, verified plan mappings, account binding, and working webhook path.
- **Razorpay Test Mode:** **NO-GO**.
- **Production:** **NO-GO**.

Prior synthetic fake-provider tests remain valid local application evidence but are not represented as real Razorpay Test Mode evidence here.

## Windows-host synthetic billing verification — 2026-11-04

This addendum records a fresh local run after the Docker diagnosis. It supersedes the earlier statement that local billing had not been exercised in this session, but it does not change Docker, external Razorpay, approval, server, or production verdicts. The guarded runner used a newly created disposable PostgreSQL cluster, synthetic Buyer accounts, its deterministic local fake Razorpay provider, and fake email transport. It applied 101 migrations and removed the temporary database directory after the run. No shared database, Docker volume, external provider, public webhook, or real email service was used.

### Local synthetic configuration and supported coverage

`infra/.env.local-integration.example` remains an isolated Docker app-stack template with billing/provider gates off. It is not the synthetic checkout environment. Synthetic checkout is generated at runtime only by the existing guarded runner when invoked with `BIDMI_PHASE31_ONLY_GROUP=local-billing-e2e`; that runner attests the disposable database and loopback fake-provider URL, creates ephemeral credentials, supplies a marked synthetic policy, and uses isolated test identities. No static file can switch that approval override on in development or production. `backend/.env.razorpay-test.example` is the separate real-provider placeholder, now includes the required blank `RAZORPAY_ACCOUNT_ID`, and keeps all provider, approval, webhook, entitlement, and Live Mode gates disabled. Secret values were not added to either example or to this report.

The synthetic run command from `backend/` is:

```powershell
$env:BIDMI_PHASE31_ONLY_GROUP = 'local-billing-e2e'
node test/run-phase31-authenticated-browser.mjs
Remove-Item Env:BIDMI_PHASE31_ONLY_GROUP
```

Exit code **0**; runner total **10 passed, 0 failed, 0 skipped**. Six plan journeys used the existing synthetic policy and test-only provider mappings; the IDs below were not sent to Razorpay and remain unverified candidates.

| Plan | Synthetic gross | Persisted payment / invoice evidence | PDF hash |
|---|---:|---|---|
| BASIC Monthly | ₹11,800 | 2 payments / 2 invoices (initial payment plus renewal scenario) | Matched |
| BASIC Yearly | ₹1,41,600 | 1 payment / 1 invoice | Matched |
| BUSINESS Monthly | ₹23,600 | 1 payment / 1 invoice | Matched |
| BUSINESS Yearly | ₹2,83,200 | 1 payment / 1 invoice | Matched |
| ENTERPRISE Monthly | ₹35,400 | 1 payment / 1 invoice | Matched |
| ENTERPRISE Yearly | ₹4,24,800 | 1 payment / 1 invoice | Matched |

The test cases exercised real local application checkout and billing APIs, signed webhook HTTP delivery, durable inbox/worker processing, persisted payment/subscription/tenant state, Buyer billing history, invoice generation and authorized PDF download. The BASIC Monthly renewal replay remained idempotent. A failed payment persisted as `PAST_DUE`, with no invoice, paid entitlement, or activation email. The synthetic card-free trial persisted; controlled-clock expiry moved it to `EXPIRED` without an automatic payment. Paid trial conversion is not implemented: the attempt returned 409 before provider creation/charge. Plan changes remain review-only; provider upgrade/downgrade, refunds, and credit-note issuance are not enabled by this run and remain unsupported or policy-blocked.

### Final regression evidence

| Check | Command | Result |
|---|---|---|
| Full isolated backend suite | `node test/run-fresh-isolated-tests.mjs` from `backend/` | **306 passed, 0 failed, 0 skipped; exit 0**. Fresh disposable PostgreSQL; 101 migrations applied. |
| Full guarded Chromium suite | `node test/run-phase31-authenticated-browser.mjs` from `backend/` | **66 passed, 0 failed, 2 intentional skips; exit 0**. Fresh disposable PostgreSQL; 101 migrations applied. |
| Dedicated production-bundle cases | Included by the full guarded runner | **2 passed, 0 failed, 0 skipped**; both cases intentionally skipped in the regular guarded groups passed against the isolated production frontend bundle. |
| Backend TypeScript | `npm run typecheck` from `backend/` | **PASS, exit 0** |
| Prisma schema | `npx prisma validate` from `backend/` | **PASS, exit 0** |
| Backend build | `npm run build` from `backend/` | **PASS, exit 0** |
| Backend production build | `npm run build:production` from `backend/` | **PASS, exit 0** |
| Frontend lint | `npm run lint` from `frontend/` | **PASS, exit 0** |
| Frontend production build | `$env:RAYON_NUM_THREADS='1'; npm run build` from `frontend/` | **PASS, exit 0** |
| Migration safety, isolation policy, release-gate policy | `node --test test/migration-safety.test.mjs test/isolation-policy.test.mjs test/release-gate-policy.test.mjs` from `backend/` | **14 passed, 0 failed; exit 0** |
| Compose resolved configuration | `docker compose --env-file infra/.env.local-integration.example -f infra/docker-compose.local-integration.yml config --format json` | **PASS, exit 0**; resolved services are backend, database, email outbox worker, frontend, Mailpit, migrate, and storage initializer. Database has no host port, frontend binds to loopback, email worker targets Mailpit, and isolation assertions passed. Docker daemon was not required. |
| Release preflight | `npx dotenv -e .env.development -- npm run release:preflight` from `backend/` | **NO-GO, exit 1**; `liveModeDisabled=VALID`; required Test Mode authorization, six approved plan mappings, commercial/tax/invoice policy, external plan evidence, backup, migration, deployment, and monitoring evidence remain MISSING. |

The full suite's first backend attempt in the restricted execution context failed at PostgreSQL loopback connection with `EACCES` (exit 1). The unchanged guarded command was rerun through the approved host-side local-test boundary and passed (exit 0). No fixed port, firewall, or test guard was changed. The full browser and focused synthetic billing runs also used that authorized local-test boundary. One early Vite proxy connection reset was recovered during startup; all recorded browser scenarios completed successfully and the runner exited 0.

### Startup instructions and remaining feature boundaries

- **Windows local synthetic billing:** use the guarded runner command above from `J:\Iravya\Bidmi\backend`. It creates and cleans its disposable database and generates fake provider/email configuration; do not copy those runtime overrides into a normal `.env`.
- **Local Docker app smoke only:** after Docker Desktop's Linux engine is available, run from the repository root: `docker compose --env-file infra/.env.local-integration.example -f infra/docker-compose.local-integration.yml up --build --wait`. This stack keeps billing disabled and does not run the fake-provider checkout E2E. It has not been built or started because the daemon pipe is unavailable.
- **Real Razorpay Test Mode:** use `backend/.env.razorpay-test.example` only as a names/reference template. Credentials are blank there; the account ID, merchant, six plan mappings, webhook secret and external authorization are unverified. Do not populate or enable it until the account owner supplies written authorization and Finance/tax/invoice approvals, and infrastructure confirms an isolated staging database, HTTPS webhook route, secret storage, retry/monitoring, backup, and disable procedure. Verify candidate plans read-only before separately authorized payment testing.

### Updated decisions

- **LOCAL_SYNTHETIC:** **PASS for the tested six-plan checkout, verified-payment, webhook, entitlement, billing-history, invoice/PDF and replay scenarios**. Lifecycle checks for failure and card-free trial expiry passed. **PARTIAL overall**: successful trial-to-paid conversion, automated plan changes, refunds/credit notes, and Docker runtime were not established/enabled.
- **Local Docker runtime:** **NO-GO/BLOCKED** until Docker Desktop's Linux engine starts and container build, health, migration, storage, worker, and browser/API smoke are verified.
- **Razorpay Test Mode:** **NO-GO**. No provider API call, Dashboard operation, real webhook delivery, or payment was attempted; approvals and provider evidence remain absent.
- **Server:** **NOT VERIFIED**.
- **Production:** **NO-GO**. The local regression does not satisfy commercial/tax approvals, release preflight, deployment, operational, or external provider requirements.

## Docker startup and Razorpay gate recheck — 2026-11-04

### Docker startup attempt

- Active context is `desktop-linux`; Docker CLI is 29.8.2. The `dockerDesktopLinuxEngine` named pipe is absent, and `docker info` exits 1.
- Docker Desktop is installed. A normal app startup was attempted (background then visible UI); the engine did not become available. `wsl --status` and `wsl --list --verbose` return `Wsl/E_ACCESSDENIED`; read-only `sc.exe query com.docker.service` returns access denied (error 5). Docker host startup logs are not available in the expected user log directory.
- No WSL reset, service permission change, elevated service operation, volume/image prune, container start, or data deletion was performed. An authorized Windows operator must diagnose/resolve the WSL and Docker service access denial, start Docker Desktop normally, and confirm the Linux engine is healthy.
- **Compose run:** NOT RUN. The isolated Compose file parses and its local isolation assertions pass, but PostgreSQL, API, frontend, migration, email worker, Mailpit, and storage health remain **NOT VERIFIED**. Billing webhook/invoice workers are intentionally disabled by the Compose environment. The email outbox worker is configured for internal Mailpit delivery only. No local frontend URL is live; intended URL after successful startup is `http://127.0.0.1:5187`.

### Test Mode configuration and external blockers

The dedicated `backend/.env.razorpay-test.example` lists the exact provider/runtime variables and leaves all values blank or disabled. Provider identity/credentials are `RAZORPAY_ACCOUNT_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (optional prior-secret rotation fields are also blank). The minimum feature gates include `BILLING_PROVIDER_MODE=razorpay_test`, `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED`, `BILLING_RAZORPAY_TEST_APPROVED`, `BILLING_RAZORPAY_TEST_APPROVAL_REF`, `BILLING_CONTROL_ENVIRONMENT`, `BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF`, `BILLING_RAZORPAY_WEBHOOK_ENABLED`, and `BILLING_ENTITLEMENT_BRIDGE_ENABLED`. External plan verification additionally requires `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED` and its approval reference. Checkout control requires HTTPS webhook evidence (`BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED` and approval reference) and operational evidence (`BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED` and approval reference). `BILLING_LIVE_MODE_AUTHORIZED` remains `false`; do not set any gate based on synthetic test references.

`BILLING_COMMERCIAL_POLICY_JSON` and the approval references for six prices, intervals, term, trial, renewal/recovery, cancellation, plan changes and entitlement activation are not approved. The current read-only release preflight hardcodes `subscriptionTaxCollection` as MISSING because the authoritative GST collection/invoice path is not approved/ready. The invoice runtime additionally requires `BILLING_INVOICE_INTEGRATION_ENABLED`, `BILLING_INVOICE_TAX_APPROVED`, `BILLING_INVOICE_PRICING_MODE`, `BILLING_INVOICE_TAX_APPROVAL_REF`, `BILLING_INVOICE_TAX_RATE_BPS`, `BILLING_INVOICE_TAX_RATE_SOURCE`, `BILLING_INVOICE_TAX_COMPLIANCE_REF`, `BILLING_INVOICE_APPROVED`, `BILLING_INVOICE_APPROVAL_REF`, `BILLING_INVOICE_ISSUER_LEGAL_NAME`, `BILLING_INVOICE_NUMBERING_APPROVAL_REF`, `BILLING_INVOICE_COMPLIANCE_REF`, `BILLING_INVOICE_AUTHORITATIVE_DOCUMENT`, `BILLING_INVOICE_SUPPLIER_APPROVED`, `BILLING_INVOICE_SUPPLIER_LEGAL_NAME`, `BILLING_INVOICE_SUPPLIER_ADDRESS`, `BILLING_INVOICE_SUPPLIER_STATE_CODE`, `BILLING_INVOICE_SUPPLIER_GSTIN`, and `BILLING_INVOICE_STORAGE_DIR` with valid approved values. Thus even with an available merchant Test Mode key, checkout/payment is **not authorized or release-ready** until these gaps are resolved.

The previously supplied HTTPS webhook URL was checked with a status-only `HEAD` request: no HTTP response (`HttpRequestException`), so tunnel reachability is **NOT VERIFIED**. A redacted presence-only check of `backend/.env.development` found a Test-prefix Key ID and values present for the Key Secret and webhook secret; their values were not displayed or used. However, `BILLING_PROVIDER_MODE=disabled`, Test Mode approval and checkout are disabled, webhook and entitlement gates are disabled, external-verification authorization/references are missing, and `RAZORPAY_ACCOUNT_ID` is missing. Secret presence is not proof of authorization, validity, or intended merchant ownership. The Razorpay Dashboard and API were not contacted. No candidate Plan IDs were queried; merchant ownership, Test Mode, INR amounts, intervals and uniqueness remain **BLOCKED**. No payment, webhook payload, subscription, invoice, entitlement change, or cleanup operation was initiated.

| Check | Current result |
|---|---|
| Docker Desktop normal startup | Attempted; engine pipe still absent; no Compose startup |
| WSL status/list | `E_ACCESSDENIED` |
| Docker service query | `E_ACCESSDENIED` |
| Compose isolation/static validation | PASS; runtime health and migrations NOT VERIFIED |
| Webhook URL reachability | NOT VERIFIED; no HTTP response to status-only HEAD |
| Razorpay merchant / six candidate plans | BLOCKED; no authorization/evidence, no API/Dashboard calls |
| Release preflight | **NO-GO, exit 1**; Live Mode disabled is VALID; Test Mode, all six approved mappings, commercial/tax/invoice, webhook, entitlement, backup, migration, deployment and provider evidence are MISSING/DISABLED |
| First BASIC Monthly Test Mode payment | **NOT ATTEMPTED**; prerequisites are unmet |

**Next operator actions:** an authorized Windows administrator must resolve the WSL/Docker service access issue without resetting or pruning data, then run the documented isolated Compose command and verify every health check and migration. Finance/tax owners must approve the commercial and invoice policies. The Razorpay account owner must provide explicit written Test Mode read/test authorization and merchant/account evidence; infrastructure must provide isolated credentials through secret storage and a reachable HTTPS webhook route with verified signing-secret configuration. Only after those are recorded can plan IDs be queried read-only; a first BASIC Monthly test payment requires separate explicit authorization and passing checkout/tax/invoice gates.

## Production release checkpoint — 2026-11-04

**PRODUCTION NO-GO. No Git push, deployment, migration, server write, or payment was performed.** The current local checkout is `main` at `5ac9a39da5aa045d1e3a7ec76167725da3843f55` with 151 tracked changes and 162 untracked paths, none staged. The workflow deploys on pushes to `main`; this is not a clean, approved release commit. The local `origin/main` tracking ref matches the SHA but was not refreshed from the remote.

The repository declares a GitHub Actions/GHCR/SSH deployment at `/opt/bidmi`, data under `/mnt/racca-data/bidmi`, host Nginx/TLS for `bidmi.raccainfotech.com`, frontend/backend loopback ports 3004/8004, PostgreSQL, ClamAV, and an opt-in email outbox worker. These are repository declarations only. `infra/.env.production` is absent locally; SSH host/user are GitHub secrets; no authorized SSH session or verified server identity is available. Read-only health requests to the public app and API endpoints returned no HTTP response. Actual server version, service health, environment, data isolation, migrations, storage, workers, logs, monitoring, backup, restore and rollback are **NOT VERIFIED**.

The full guarded local evidence remains: backend **306/306**, guarded Chromium **66 passed/0 failed/2 intentional skips**, both dedicated production-bundle cases **2/2**, local synthetic six-plan acceptance **10/10**, and **101/101** migrations on disposable PostgreSQL. These do not verify the deployed server or external provider. Current release preflight is **ready=false, exit 1**; Live Mode disabled is valid; Test Mode approval, all six approved/provider-verified mappings, commercial/tax/invoice policy, webhook/entitlement gates, backup/restore, migration, deployment, monitoring and provider evidence are missing or disabled. No Razorpay Dashboard/API operation was made; first payment is not attempted.

The release manifest/policy still expects 80 migrations while the working tree contains 101. No operator-approved release evidence JSON exists for the current source, so the release evidence gate cannot pass. The workflow now also has a local safety fix: it no longer kills arbitrary listeners on ports 3004/8004 or prunes host-wide Docker images. Combined workflow-safety and release-gate policy tests passed **7/7, exit 0** after that change. The fix is uncommitted and not deployed. The existing workflow explicitly avoids image rollback after a forward database migration; no separate-restore evidence verifies recovery.

`git diff --check` reports trailing whitespace in unrelated pre-existing dirty/generated files; no bulk formatting changes were made.

**Next actions:** resolve Docker/WSL access with an authorized Windows operator; obtain the source/Finance/tax/provider approvals and verify the six plans read-only; provide authorized server identity and isolated staging evidence; reconcile and approve the 101-migration source manifest; produce actual backup/restore, migration, monitoring, worker and rollback evidence; then pass the operator release gate and obtain explicit production authorization. Until then, keep the deployed server unchanged and do not push to `main`.

## Isolated local Razorpay preparation — 2026-11-07

This section records operations performed in an isolated disposable local environment. It does not supersede the approval, tax, provider, or release gates above.

| Check | Result | Evidence |
|---|---|---|
| Disposable PostgreSQL | **PASS** | PostgreSQL 18.1 bound to `127.0.0.1:51980`; database `bidmi_test_razorpay_1f7a5b2bc817472d`; isolated instance marker recorded in ignored local run evidence. No connection to `bidmi_dev`, shared, or production databases. |
| Migration replay | **PASS** | 101 migrations applied; 69 public tables. Existing fresh-disposable migration runner exited 0. |
| Backup and restore rehearsal | **PASS (local synthetic only)** | Custom backup 529,106 bytes, SHA-256 `438fb65af278266772be3bfa6725e5e572b9829ead3ef3e588eaa2bf736a8cf1`; restored to separate disposable database; 101 migration records and one synthetic Buyer verified. Existing backup/recovery harness exited 0 (8 passed, 0 failed, 0 skipped). This is not production backup/restore approval evidence. |
| Backend API | **PASS** | Listening on `127.0.0.1:8000`; health, Buyer login API and billing API smoke returned HTTP 200. |
| Buyer frontend | **PASS** | Vite listening on `127.0.0.1:5173`; Buyer route returned HTTP 200. API catalog returned three tier entries; this run did not assert six monthly/yearly cards. |
| Synthetic Buyer | **PASS** | Synthetic account created in isolated DB. Credentials were provided only in the active task response, not written to this report. |
| HTTPS tunnel / Dashboard delivery | **BLOCKED / NOT VERIFIED** | No `devtunnel` CLI or `devtunnel`/`cloudflared` process is available in this host session. No proof that the previously supplied Dashboard URL routes to this API on port 8000; no signed HTTP delivery was performed. |
| Webhook processing | **NOT RUN** | Webhook ingress and worker remained disabled. No signature secret was read or emitted; no event was accepted or processed. |
| Checkout / payment | **BLOCKED** | Checkout unavailable. Razorpay Test Mode runtime gate and test approval evidence were missing in local preflight; no external provider call or payment was made. Live Mode remained disabled. |
| Invoice/email workers | **DISABLED** | Invoice integration, invoice worker and email outbox worker remained off. No legal invoice or email was issued. |
| Existing release preflight | **NO-GO** | Exit code 1 (`ready=false`). Missing checks include Test Mode runtime/approval, Finance tax and invoice policy, complete commercial policy/cycle-count decision, checkout/provider and cancellation gates, webhook signing, release-grade backup/migration/monitoring evidence and machine-readable provider evidence. Previously verified plan IDs remain historical provider evidence; this runtime preflight did not re-query Razorpay. |

**Local URLs while the supervised runtime remains running:** Buyer login `http://127.0.0.1:5173/auth/buyer-login/bidmi-local-a3613dc8`; billing `http://127.0.0.1:5173/buyer/billing`; API health `http://127.0.0.1:8000/health`.

**Local-only synthetic login:** `bidmi-local-ab64ab95@example.test` / `BuyerLocal-bf84c3a13fd2568a5e20ba883d2193ccQ9!`. Change or discard this synthetic account when the disposable run is stopped. It grants no real-provider checkout access.

**Operational follow-up:** install/sign in to the approved tunnel client and explicitly route its HTTPS origin to `http://127.0.0.1:8000`; verify the Dashboard webhook's merchant/mode, signing-secret presence, event set and an actual signed delivery response before enabling ingress. Keep ingress disabled until this verification and existing preflight pass.

**Policy follow-up:** no approved numeric retention-policy reference was found in the inspected policy inputs; obtain the actual owner-approved policy reference (do not invent a duration). Cycle counts remain unapproved/unconfigured. Finance must separately approve GST applicability/jurisdiction, invoice issuer and numbering, tax invoice policy, refunds and credit notes. These gates remain closed.


### Runtime reachability recheck — 2026-11-07

The initial supervised run recorded HTTP 200 for the API health, Buyer login API, billing API and Buyer SPA route. A later check from the current shell could not see listeners on ports 5173, 8000 or 51980 and HTTP requests to the API/UI returned `HttpRequestException`; the Windows process-inspection API was also denied. Therefore the run evidence above is historical, and the runtime is **not currently confirmed reachable**. No tunnel, webhook or checkout was enabled. Re-run the isolated startup from the approved host execution boundary before treating the URLs as currently working.

### Manual setup follow-up — 2026-11-07

A fresh isolated runtime was restarted through the approved host execution boundary. Current run evidence: disposable PostgreSQL on `127.0.0.1:62879`, API health at `http://127.0.0.1:62894/api/v1/health` returned HTTP 200, and the Buyer SPA at `http://127.0.0.1:62893/auth/buyer-login/bidmi-local-73ead9c0` returned HTTP 200. The run applied 101 migrations; billing checkout and webhook ingress remain false. Local release preflight remains `ready=false`, exit 1.

The user-supplied tunnel webhook URL returned HTTP 401 to a status-only HEAD request. This is not evidence of routing to BID MI and is not a webhook delivery test. No tunnel client (`cloudflared`, `ngrok`, or `devtunnel`) is installed in this host session. No signed event was sent; the signing secret was not read or exposed. Keep webhook ingress disabled until an authenticated/authorized tunnel route is available and actual signed delivery is verified.


## Latest live local status — 2026-11-07

- **Disposable DB:** `bidmi_test_razorpay_4bd370103eb644b2`, PostgreSQL 18.1 on `127.0.0.1:62879`; `pg_isready` reported accepting connections. Instance marker and system ID are recorded in ignored local evidence. This is not `bidmi_dev` or a shared/production database.
- **Migrations/recovery:** 101 migrations applied; 69 public tables. Isolated backup 529,144 bytes (SHA-256 `1af800ab1e8c5bc893e505ddde102b098819087bb335431b0ef35f859fe2e07d`); restore into a distinct disposable DB retained 101 migration records and one synthetic Buyer.
- **Live HTTP checks:** API `http://127.0.0.1:62894/api/v1/health` HTTP 200; Buyer login `http://127.0.0.1:62893/auth/buyer-login/bidmi-local-73ead9c0` HTTP 200; Billing `http://127.0.0.1:62893/buyer/billing` HTTP 200.
- **Workers/gates:** webhook ingress, webhook processing worker, invoice worker, email worker and checkout remain disabled. Live Mode remains disabled.
- **Tunnel:** supplied endpoint `https://txpsm68n-5000.inc1.devtunnels.ms/api/v1/billing/webhooks/razorpay` returned HTTP 401 to HEAD. No supported tunnel client is installed. No signed webhook was sent or processed; signing-secret match is unverified.
- **Credential status only:** `backend/.env.development` contains a Test-key-prefixed Key ID and non-empty Key Secret, Account ID and webhook secret fields. Values were not displayed. The isolated runtime is explicitly `BILLING_PROVIDER_MODE=disabled` and does not load these provider credentials. Their validity and Dashboard Account ID match were not verified this run.
- **Plan:** historical authorized read-only verification recorded BASIC Monthly `plan_Tvc4oiPXLmRGAv`, INR 1,180,000 paise (₹11,800), monthly. No provider request was repeated. `total_count` is a subscription-creation parameter, not part of the plan record; the adapter sends the policy's `totalCount`. The current proposal is 12 monthly cycles / 1 yearly cycle with a new Buyer authorization required at finite expiry; both counts and expiry behavior remain unapproved and inactive. Razorpay's [Create a Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) uses `total_count` to define billing cycles (or a bounded end date); no value has been activated.
- **Preflight:** `ready=false`, exit 1. Valid: all six local mapping records, owner-approved billing interval, cancellation, entitlement and Enterprise contact-sales decisions, Live Mode disabled. Missing: Test Mode runtime/approval wiring, Finance tax and invoice approvals, subscription tax policy, complete commercial policy/cycle count, checkout/provider and cancellation gates, webhook signing/HTTPS evidence, release-grade migration/backup and monitoring evidence, and machine-readable provider plan evidence. The owner authorization and commercial approval documents exist, but the current isolated runtime is deliberately not configured to activate checkout.
- **Retention:** no approved retention-policy reference was found. Obtain the real policy document/reference; no duration was added.


### Authorized read-only Razorpay verification — 2026-11-07

One GET of `GET /v1/plans/plan_Tvc4oiPXLmRGAv` using the existing `rzp_test_` key pair returned HTTP 200. Sanitized response matched BASIC Monthly: plan ID exact, amount 1,180,000 paise, INR, period `monthly`, interval `1`. No provider writes were made. The configured Account ID field is non-empty, but no owner-provided Dashboard Account ID value/evidence was available to compare; account identity is therefore **UNVERIFIED**. Credentials were not printed.

The plan response does not set a subscription cycle count. BID MI's adapter sends `total_count` when creating a subscription; the approved commercial policy has no owner-confirmed finite count/end boundary. The proposed initial Test Mode values are 12 monthly / 1 yearly cycle, explicitly unapproved and not activated; expiry requires a new Buyer-authorized subscription rather than silent chaining. No subscription was created.


## 2026-11-07 read-only Dashboard and evidence follow-up

- Razorpay Dashboard showed **Test Mode** active. The BID MI webhook was **Enabled** at the configured `/api/v1/billing/webhooks/razorpay` URL, with the 10 expected events and a configured secret; it was last updated 06 Nov 2026. No Dashboard settings were edited. The Dashboard Account ID matched the configured local Account ID in a comparison that did not record either value.
- The supplied tunnel root and local API root returned HTTP 404 with identical response hashes. The webhook path through the tunnel and directly through the local API returned HTTP 401 with identical response hashes. Source inspection shows the app mounts the webhook route only when `BILLING_RAZORPAY_WEBHOOK_ENABLED=true`; current runtime has ingress disabled. The prior 401 was therefore the local app's response for its absent route, not a tunnel-auth challenge. This verifies tunnel routing to the local API, not webhook delivery.
- The Dashboard secret is marked configured; the local `.env.development` has a webhook-secret field, but no signed event was sent, so equality is unverified. Durable inbox persistence and worker processing were not tested. No event was replayed or transaction initiated.
- One authorized read-only Test Mode request for BASIC Monthly returned HTTP 200 and matched plan ID, ₹11,800 (1,180,000 paise), INR and monthly interval 1. The prior all-six verification is owner-reported and was not repeated. Cycle count is subscription-level; no owner-approved `total_count`/end-boundary decision exists, so no subscription was created.

### Evidence available versus preflight fields

The release preflight accepts an evidence object with `backup`, `migration`, `deployment` and `provider` sections. Local run evidence contains an isolated custom backup (529,144 bytes, SHA-256 `1af800ab1e8c5bc893e505ddde102b098819087bb335431b0ef35f859fe2e07d`), successful restore into a separate disposable database, 101 applied/restored migration rows, verified target identity and the current BASIC Monthly provider response. However, the preflight also requires approved `approvalRef` values for backup, migration and provider evidence, plus `migration.driftReviewed=true`; no separate operational approval references or drift comparison exist. I did not create a machine evidence file that could make those checks appear approved. The current local migration is from a fresh disposable cluster; no production migration/drift evidence is claimed. Production deployment, monitoring and rollback evidence remain absent.

### Finance inputs to approve

| Decision owner | Required written input | Status |
|---|---|---|
| Finance / Tax | GST applicability and treatment of the six gross prices; tax classification, place-of-supply/jurisdiction, exemptions, and CGST/SGST versus IGST rules | Pending |
| Finance / Legal | Supplier legal name, registered address, state code and GSTIN | Pending |
| Finance / Legal | Authoritative invoice issuer, numbering series/rules, customer billing/GSTIN requirements and actual retention-policy reference | Pending |
| Finance | Partial/full refund treatment, tax reversal, credit-note issuer/numbering and reconciliation policy | Pending |
| Project owner / Commercial | Finite `total_count` or end date, and what happens at that boundary (renewal/re-subscription) | Pending; no value inferred |


## Focused webhook and policy verification — 2026-11-07

**Local synthetic evidence only; not a Razorpay Dashboard delivery.** The focused router/runtime/worker tests passed 8/8 (exit 0): exact raw-body HMAC validation, invalid signature rejection before persistence, duplicate acknowledgement, wrong account rejection, retryable persistence failure, disabled-by-default ingress and worker non-overlap. The isolated HTTP-to-PostgreSQL integration passed 1/1 (exit 0): a test-only secret signed a synthetic event; the route accepted it, the durable inbox stored it, the worker processed it, verified payment evidence activated the synthetic tenant entitlement, replay returned duplicate acknowledgement without a second transition, and a wrong plan was quarantined without a payment write. The durable inbox integration file passed 16/16 (exit 0) on a fresh harness-owned disposable PostgreSQL cluster, including all 10 event types, invalid/duplicate/replay behavior, equal-timestamp ordering, cancellation fencing, failed-payment safety, tenant/payment mismatch controls and provider-fetch retry. Commercial-policy and release-preflight tests passed 13/13 (exit 0). The focused runner applied 101 migrations to its temporary cluster.

Two existing test-fixture queries supplied application `createdAt` instead of persisted provider `providerCreatedAt` to the entitlement assertion; those test-only queries now select `providerCreatedAt`. No runtime billing behavior or release gate changed. A first HTTP test attempt in the restricted shell was denied by loopback `EACCES`; rerunning the same tests through the approved host boundary passed. The durable-inbox file was run on a fresh temporary cluster to avoid a static test Plan ID collision in the previously used disposable DB. The runner stopped and cleaned up only its own `.phase10-pg-*` cluster.

**Tunnel/provider boundary:** the existing HTTPS tunnel route was previously confirmed to return the same 401 response as the local disabled webhook route; that shows the request reaches the isolated API, not that Dashboard delivery succeeded. Dashboard showed Test Mode, an enabled webhook at the configured BID MI endpoint, the 10 expected events and a configured signing secret. No signed provider event has been delivered, so Dashboard/local signing-secret equality, provider HTTP delivery, inbox persistence and worker processing remain **NOT VERIFIED externally**. Local HTTPS ingress remains disabled.

**Cycle proposal, not approval:** the existing adapter passes finite `total_count` and the policy schema supports the proposed values. The proposal is 12 MONTH cycles and 1 YEAR cycle. At expiry, require a new Buyer-authorized subscription; never silently chain or charge. These counts remain unset/unapproved until the owner explicitly confirms both the cycle counts and expiry behavior. No subscription was created.

**Operational evidence located:** ignored isolated-run metadata is at `.phase14-local/razorpay-local-2026-11-07T06-19-52-711Z-5fb3366e/runtime-operations.json`; it records the dedicated disposable DB, 101 migrations and separate-database backup/restore rehearsal. The backup was 529,144 bytes with SHA-256 `1af800ab1e8c5bc893e505ddde102b098819087bb335431b0ef35f859fe2e07d`. This is local synthetic evidence only. No separate operational approval references or drift review were supplied, so no machine evidence JSON was generated; these artifacts do not satisfy production backup/migration checks.

**Finance decisions still required:** approve GST applicability and inclusive treatment for the gross provider amounts; approved rate/source, tax classification, exemptions, place-of-supply and CGST/SGST versus IGST rules; supplier legal name/address/state code/GSTIN; customer billing/GSTIN requirements; authoritative invoice issuer, numbering series, compliance/retention references; and refund, tax reversal and credit-note issuer/numbering/reconciliation policy. The schema's `tax` fields are `pricingMode`, `placeOfSupplyRule`, `taxRateSource`, `complianceReference` and `decisionRef`; `invoice` fields are `issuer`, `authoritativeDocument`, `numberingPolicy`, `complianceReference` and `decisionRef`. Runtime also requires the corresponding `BILLING_INVOICE_*` approvals and supplier details. The current commercial schema has no complete refund/credit-note policy section. All Finance gates remain closed.

**Latest checkout preflight:** isolated runtime metadata reports `checkoutAvailable=false`, `webhookIngress=false`, `releasePreflightReady=false` (exit 1). Outstanding checks are `razorpayTestMode`, `testModeApproval`, `taxApproval`, `subscriptionTaxCollection`, `invoiceApproval`, `commercialPolicy`, `checkoutPolicyAndProviderGate`, `cancellationPolicyAndProviderGate`, `webhookSigning`, `backupRestoreEvidence`, `databaseMigrationEvidence`, `deploymentHostAndMonitoringEvidence` and `providerPlanIdExistenceEvidence`. A separate `npm run release:preflight` in the current shell (without loading isolated runtime configuration) also returned `ready=false`, exit 1; it made no provider or database calls. Live Mode remains disabled.

**Buyer URL last verified in the isolated run:** `http://127.0.0.1:62893/auth/buyer-login/bidmi-local-73ead9c0`; billing page `http://127.0.0.1:62893/buyer/billing`. This is the prior runtime evidence, not a fresh listener check in this turn. Checkout is unavailable.


## Remaining readiness gap review — 2026-11-07

### Owner decisions

- **Finite term:** `MONTH=12`, `YEAR=1`, with a new Buyer-authorized subscription required at expiry, remains a proposal. The existing policy draft has `subscriptionTerm.approved=true` and a decision reference for the term section, but both cycle counts are null. No cycle values were added or activated. Owner must explicitly confirm these exact values and expiry behavior (or amend them); then the approved decision reference must be recorded in `BILLING_COMMERCIAL_POLICY_JSON.subscriptionTerm` and the policy updated.
- **Retention:** the existing commercial approval points to an existing retention policy but no actual policy document/reference is present in the inspected evidence. Owner/operator must supply that real reference if required by the applicable policy; no duration is inferred.

### Actual artifacts mapped to preflight requirements

| Preflight requirement | Existing artifact/evidence | What it proves | Still missing |
|---|---|---|---|
| `backupRestoreEvidence` | `.phase14-local/razorpay-local-2026-11-07T06-19-52-711Z-5fb3366e/billing-runtime.backup` and `runtime-operations.json` | Disposable local backup exists (529,144 bytes; SHA-256 `1af800ab1e8c5bc893e505ddde102b098819087bb335431b0ef35f859fe2e07d`); restore DB is separate and metadata records 101 migration rows/one synthetic Buyer. | Preflight `approvalRef` from the responsible DB operator; evidence JSON asserting artifact availability, integrity and isolated restore. This is not production backup/restore evidence. |
| `databaseMigrationEvidence` | Same runtime metadata and focused fresh-cluster runner result | Target was a loopback disposable DB with system identifier/instance marker; 101 migrations applied and restored ledger count recorded as 101. | DB-operator `approvalRef`, explicit drift review and pending-migration review. A fresh test DB does not prove deployed schema parity or migration safety on a server. |
| `providerPlanIdExistenceEvidence` | Existing commercial approval and prior provider-verification report | Owner approval lists the six amounts/IDs; historical reports record actual Test Mode checks, including a sanitized BASIC Monthly GET. No plan re-requests were made for this task. | A machine-readable, redacted per-plan verification record with merchant/mode, exact IDs, INR amount/interval, timestamp and an authorized provider-evidence reference. Do not substitute the general owner authorization reference for the provider verification record. |
| `deploymentHostAndMonitoringEvidence` | Local runtime metadata and historical local HTTP-health records | Isolated local API/frontend ports and local health checks were recorded. | This does not prove staging host authorization, Compose/Nginx/TLS/firewall validation, worker startup, monitoring/alerts or rollback. The infrastructure operator must supply actual results and a deployment evidence reference for each required flag. No production evidence exists. |

The current `release-preflight.json` is a status report, not an evidence package. Preflight requires: backup `approvalRef` plus `artifactAvailable`, `integrityVerified`, `isolatedRestoreVerified`; migration `approvalRef` plus target identity, complete ledger, drift and pending reviews; deployment `approvalRef` plus `hostAuthorized`, `dockerComposeValidated`, `nginxValidated`, `tlsValid`, `firewallReviewed`, `healthChecksVerified`, `workerStartupVerified`, `monitoringVerified`, `rollbackVerified`; provider `approvalRef` plus `planIdsVerified`. Do not invent or reuse unrelated approvals for these fields.

### Finance approval form

Finance’s blank decision form is [BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md](../billing/BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md). No rates, supplier identity, issuer or policy values were populated. The existing invoice runtime only supports inclusive 18% tax and an application-authoritative invoice for the current gross candidates; a different Finance decision requires an implementation change before use. Refund/credit-note policy is not fully represented in the current schema and needs an approved policy plus a scoped ledger/service extension before processing.

### Real signed webhook: minimum steps, not performed

1. Infrastructure operator confirms the isolated API and HTTPS tunnel are current, routed only to `/api/v1/billing/webhooks/razorpay`, and authorized for the test window; record HTTP routing evidence separately from a webhook delivery.
2. Authorized Test Mode operator configures the matching Test Mode merchant Account ID, Test Key ID/secret and Dashboard webhook signing secret in the isolated runtime’s secret store. Compare secrets only by performing a signed delivery; never print or log them.
3. Run the existing isolated Test Mode preflight against the isolated runtime. Only after its applicable webhook and operational checks pass should the operator configure `BILLING_PROVIDER_MODE=razorpay_test`, `BILLING_RAZORPAY_TEST_APPROVED=true` with the real owner authorization reference, and `BILLING_RAZORPAY_WEBHOOK_ENABLED=true`, while retaining the correct `RAZORPAY_ACCOUNT_ID`, `RAZORPAY_WEBHOOK_SECRET`, and Test Mode API credentials. Keep checkout and invoice gates disabled until their own approvals pass. Do not edit the production environment. The current preflight is not ready, so none of these gates were changed.
4. Start/restart only the isolated API so the existing receiver mounts and its durable inbox worker starts; verify health and worker readiness. Do not use `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED` or the Platform Admin checkout control for this receiver-only check.
5. Razorpay’s documentation describes Test Mode webhook events as triggered by Test Mode transactions; no non-payment Dashboard “send test event” capability is assumed. Therefore, with checkout blocked, do not attempt to manufacture a real provider event. After checkout preflight and separate Test Mode payment authorization pass, the owner may complete the explicitly authorized synthetic Test Mode transaction and we can correlate its real signed delivery. If a documented non-payment delivery facility is independently confirmed for this account, it may be used instead without creating a chargeable subscription.
6. Confirm the event is idempotent on replay and remains bound to the intended account/application/tenant. This verifies the Dashboard secret only after a genuine signature succeeds. It does not approve checkout, tax invoices or production.

This receiver-only procedure was **not executed**: runtime metadata records provider mode/receiver disabled and no actual signed Dashboard delivery evidence exists. The local synthetic tests above do not satisfy this provider check.

### Gate status

Latest isolated-run metadata has checkout, webhook ingress, invoice worker and email worker disabled; `releasePreflightReady=false` (exit 1). Its outstanding checks are Test Mode runtime and test approval wiring, tax and invoice approvals, subscription tax collection, complete commercial policy, checkout and cancellation gates, webhook signing, approved backup/migration/deployment evidence and machine-readable provider-plan evidence. Live Mode is disabled. No payment was initiated.

The Platform Admin checkout preflight additionally requires (and currently lacks) the environment-scoped `RazorpayTestProviderVerification` audit record whose non-synthetic verified variants cover all six mappings and whose approval reference matches `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF`; external-verification authorization/reference; webhook HTTPS verification/reference; the distinct manual activation reference; and operational-gates approval/reference. It also checks finite monthly/yearly counts, the persisted approved database mappings against policy, entitlement bridge, and current global Test Mode flags. Any environment values should be set by the authorized operator in the isolated secret/config store only after the relevant evidence exists. The separate `BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF` must identify actual isolated environment backup, migration, deployment, monitoring and recovery evidence—not the owner authorization or Finance decision.

### Follow-up evidence review — owner decision, Finance fields, provider record, tunnel

- The owner decision form for `MONTH=12`, `YEAR=1`, new Buyer authorization at finite expiry, and no automatic extension is now present in `docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md`. It is marked **PENDING OWNER CONFIRMATION**. The policy remains unchanged; no approval reference was created.
- Finance’s exact blank policy/runtime fields are listed in `docs/billing/BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md`, including the `tax.*`, `invoice.*`, supplier, customer billing, retention, refund and credit-note inputs. Inclusive 18% invoice behavior remains unchanged; Finance approval is pending.
- No machine-readable six-plan provider verification artifact or `RazorpayTestProviderVerification` audit row was found. The plan IDs and approved Test Mode prices are recorded, and the prior report contains a sanitized BASIC Monthly GET result; other provider response evidence is not persisted per plan. Historical phase reports mark the six-plan verification blocked/not queried. Therefore I did not synthesize an artifact from mapping data or the owner authorization document. The authorized operator must run the existing Platform Admin `verifyTestProvider` action with the separate external-verification approval reference; it performs read-only plan GETs, compares all six IDs/amounts/currency/periods, then writes the required audit event and fingerprint.
- A status-only GET to the configured public HTTPS tunnel and to the isolated API’s exact webhook route both returned HTTP 401, 61 bytes, and identical SHA-256 `BDB3E4E3A9D80FDD906186A1F6FB342A9EF38045F9D66FE67827FE90A6057855`. This confirms the tunnel routes to the intended API response. It does not verify webhook signature, secret equality, delivery, durable inbox or worker processing. No event payload was sent.
- Razorpay’s [Test Webhooks guidance](https://axisbank-docs.razorpay.com/webhooks/test/) says Test Mode webhook events are triggered by Test Mode transactions. No separate non-payment event facility was confirmed for this account; since checkout preflight is blocked, no real provider event was attempted.

### Configuration and audit lookup — 2026-11-07

- `backend/.env.development` status-only inspection: `BILLING_PROVIDER_MODE=disabled`; Test Key ID, API secret, Account ID and webhook secret fields are present (values not read out); external-verification authorization/reference, Test Mode approval/reference, `BILLING_CONTROL_ENVIRONMENT`, and commercial policy JSON are absent; checkout, webhook and Live Mode authorization are false. This is file configuration, not proof of the active process environment.
- The supported `verifyTestProvider` action was not invoked: current configuration does not satisfy its Test Mode mode, external-authorization, environment-scope and approved policy requirements. No provider requests or audit writes were made.
- A read-only attempt to inspect the provider-verification audit row connected to the disposable database named in run metadata, but its server address did not match the recorded isolation identity. Other identity fields matched. The query stopped before reading audit rows. Resolve this mismatch through the approved isolated harness; do not relax the identity guard.
- Source inspection confirms a webhook-only mode is technically possible: the webhook runtime/worker is gated independently from checkout flags. It still requires `BILLING_PROVIDER_MODE=razorpay_test`, explicit test approval/reference, Test Mode API credentials, expected Account ID, webhook secret and `BILLING_RAZORPAY_WEBHOOK_ENABLED=true`. The current runtime remains disabled. Do not configure or start this path until the isolated database identity is re-established and the operator’s authorized webhook test window is recorded.

### Operator evidence packet requirements (distinct signoffs)

| Evidence packet | Operator must record | Current status |
|---|---|---|
| Backup/restore | Isolated Test Mode database identity; backup artifact reference, byte size and SHA-256; separate restore-target identity; restore verification result/time; DB operator and actual approval reference. Keep production backup/restore evidence in a separate packet. | Local synthetic artifact exists in run metadata; operator approval reference absent. |
| Migration ledger | Exact target identity, applied migration count/list or ledger digest, pending-migration review, application time, DB operator and actual approval reference. | Disposable replay recorded 101 migrations; no current target-verified signed operator packet. |
| Schema drift | Independently compare the intended source Prisma schema/migration head with the target schema; record comparison tool/version, target identity, drift result/artifact, reviewer, date and approval reference. This is separate from “101 migrations applied.” | Not verified for staging; no drift artifact/reference found. |
| Staging operations | Environment/host scope and release SHA; Compose/process manager, Nginx/TLS and firewall checks; health checks; webhook route; worker readiness; monitoring/alerts; backup/restore and rollback evidence; operator and approval reference. | No verified staging packet. Local ports/health do not establish staging or production readiness. |

Do not turn a passing technical rehearsal into an operator approval automatically. Use each packet’s actual reference in its corresponding preflight fields only after the named operator reviews the evidence.

