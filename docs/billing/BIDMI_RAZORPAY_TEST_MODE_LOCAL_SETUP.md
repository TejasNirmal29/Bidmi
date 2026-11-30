# BID MI Razorpay Test Mode Local Read-Only Setup

This procedure prepares the isolated local API for the audited, read-only six-plan verification flow. It does not open Checkout, accept payments, enable webhook ingress, or change Live Mode. Provider calls are not performed by setup itself.

## Secure Windows credential storage

Use Windows Credential Manager; do not put provider credentials in `.env`, PowerShell command arguments, shell history, repository files, or tickets.

1. Open **Control Panel → Credential Manager → Windows Credentials → Add a generic credential**.
2. Set **Internet or network address** to `BidMI/Razorpay/TestModeApi`.
3. Set **User name** to the Razorpay **Test Mode** Key ID (`rzp_test_...`) and **Password** to its Key Secret.
4. Save it under the Windows user account that will run the local launcher. The launcher reads this generic credential using the Windows Credential Manager API. It never prints the credential values.
5. Obtain the merchant Account ID from the intended Test Mode Dashboard and enter it only at the launcher's hidden-independent prompt. The ID is not a secret; it is still not written to a repository file.

Credential Manager protects the password using Windows user-scoped credential storage. The Key ID remains metadata in the credential entry. Remove or rotate the entry through Credential Manager when it is no longer needed.

The separate persistent `backend/scripts/local-billing-test-env.mjs` runner uses the existing `backend/.env.development` file for Test Mode credentials. Its normal `--provider=test` profile remains read-only: checkout, webhook ingress and entitlements are disabled. Do not copy credential values into shell commands or generated runtime files.

## Guarded launcher

From the repository root, run:

```powershell
./scripts/start-local.ps1 -DatabaseName bidmi_phase5_ui_9fc8c8ad -RazorpayTestReadOnly
```

The explicit database name is intentional. The currently verified API is attached to `bidmi_phase5_ui_9fc8c8ad` with 102 migrations. `bidmi_phase14_local` is a different database in the same disposable PostgreSQL instance and currently has only 97 migrations, so read-only mode rejects it. Stop the recorded old local API/frontend using `./scripts/stop-local.ps1` before starting another runtime; the launcher verifies the cluster and target database identity before migrations or startup and will not migrate an existing database with pending migrations. It loads the commercial policy already validated by the local startup flow, selects `razorpay_test`, and launches the API/frontend on loopback. It keeps these controls disabled:

- `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED=false`
- `BILLING_RAZORPAY_TEST_APPROVED=false`
- `BILLING_RAZORPAY_WEBHOOK_ENABLED=false`
- `BILLING_ENTITLEMENT_BRIDGE_ENABLED=false`
- Live Mode authorization

For this mode, Node's network guard allows loopback and only `GET https://api.razorpay.com/v1/plans/{one-of-the-six-approved-plan-ids}`. It blocks provider writes, other provider endpoints, other external hosts, and the raw Node HTTP clients for external hosts. The guard is defense in depth; the existing authenticated Platform Admin action remains the supported verification path.

The stored policy must retain the approved gross paise values, exact six plan IDs, cycle decision MONTH `12` / YEAR `1`, and Enterprise self-service disabled. Finance tax/invoice fields remain pending. The launcher does not create or promote price approvals; the verification action still requires six valid local maker-checker-approved mappings and an authenticated Platform Super Admin.

## Later read-only provider verification

After identity-specific Super Admin provisioning and genuine local maker-checker approvals are complete:

1. Start using the guarded launcher above and verify the displayed environment and checkout-disabled state in Platform Admin.
2. Open **Platform Admin → Billing → Test Mode** at `http://127.0.0.1:5174/platform/billing` (use the actual port shown by the launcher if its selected port differs).
3. Confirm all six local mappings show `VALID`, provider mode is Test Mode, and checkout remains disabled.
4. Select **Verify Provider Connection**, review its warning, and type the exact confirmation `VERIFY RAZORPAY TEST CONNECTION`.
5. The existing endpoint performs six plan GET requests, compares Plan ID, gross amount in paise, INR, period and interval, then records the authenticated operator, authorization reference and verification fingerprint in the audit log.

The existing Test Mode owner authorization is the source for read-only plan verification. This procedure does not authorize checkout or payment initiation. Provider verification is not proof of successful webhook delivery, Finance approval, or production readiness.

## Explicit local Test Sandbox checkout

The persistent sandbox supports only one BASIC Monthly Test Mode subscription. It requires the existing synthetic `bidmi_test_localbilling` database, loopback application, six exact synthetic price mappings and these operator confirmations: (1) Test Mode API and webhook secrets were securely rotated, (2) the configured merchant account ID was compared with Test Mode Dashboard details, and (3) a Test Mode webhook endpoint and HTTPS tunnel already forward to `http://127.0.0.1:51488/api/v1/billing/webhooks/razorpay`. This command does not create or modify a Dashboard endpoint or tunnel:

```powershell
cd J:\Iravya\Bidmi\backend
$env:BIDMI_LOCAL_BILLING_TEST_ROOT='J:\Iravya\Bidmi\.phase14-local\local-billing-test-utc'
node .\scripts\local-billing-test-env.mjs start --provider=test --enable-sandbox-checkout --confirm-credentials-rotated --confirm-merchant-account --confirm-test-webhook-configured
```

Pass each confirmation only after the corresponding operator action is complete. The launcher verifies the marked PostgreSQL cluster, database, role, port and loopback URL before starting. The network guard permits one exact BASIC Monthly subscription POST plus narrowly scoped reconciliation GETs; it blocks other provider writes, Live Mode and external hosts. The sandbox policy does not approve tax or legal invoices, suppresses invoice integration and email delivery, and permits paid access only after a signed webhook with a captured payment. The browser callback alone cannot activate access. Enterprise checkout remains unavailable.

Normal `node .\scripts\local-billing-test-env.mjs start --provider=test` does not enable the sandbox. Stop the local runtime with `node .\scripts\local-billing-test-env.mjs stop`; the persistent synthetic database is retained.

## Synthetic checks

Run the isolated mock-based checks from `backend/`:

```powershell
node --import tsx --test src/modules/billing/platform/razorpay-test-plan-verification.test.mts
node --test scripts/razorpay-plan-readonly-network-guard.test.mjs
```

These tests use synthetic credentials and mocked provider responses; they do not contact Razorpay.
