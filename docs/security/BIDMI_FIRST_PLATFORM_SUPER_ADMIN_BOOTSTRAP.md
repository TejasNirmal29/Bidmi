# First Platform Super Admin Bootstrap

## Existing provisioning and MFA

The Platform Admin `POST /operators` flow is already authenticated and restricted to Platform Admins, so it cannot create the first account. The generic Prisma seed is not appropriate for a real operator because it uses development seed credentials. No first-account bootstrap command or public bootstrap endpoint existed.

The new bootstrap is a local, operator-invoked command. It creates exactly one `PLATFORM_SUPER_ADMIN` with MFA initially unset. The normal `/api/v1/auth/platform/login` flow then requires authenticator enrollment before issuing an access session. It adds no public route and does not seed any additional operator.

## Authorization required before execution

The general project-owner Test Mode authorization does not identify the first Admin. Before running the command, the owner or security approver must provide a separate identity-specific approval record containing all fields in `backend/src/modules/platform/first-super-admin-bootstrap.mts`:

- `status`: `APPROVED` and scope `BIDMI_FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAP`
- A genuine traceable authorization reference and approver name/email, with authority `PROJECT_OWNER` or `SECURITY`
- The exact approved operator name and email
- The exact guarded local runtime scope, `phase14-local-<runId>`
- The exact disposable database host, port, name, role, PostgreSQL system identifier and instance marker from `.phase14-local/local-services.json`
- An expiry timestamp

Save the completed record outside the repository in an operator ACL-protected JSON file. The command validates its content and consistency; it does not cryptographically validate an external signature. The operator must independently verify the approver and reference against the authoritative approval record before execution. Do not put passwords, MFA codes, secrets or tokens in this file.

The owner/security approver must separately identify the authorized operator. Do not infer the identity from existing fixtures, email addresses or prior accounts. A blank, pending template is available at `docs/security/BIDMI_FIRST_PLATFORM_SUPER_ADMIN_APPROVAL_TEMPLATE.json`; it is intentionally rejected by the command until completed with genuine approval and the current runtime identity.

## Operator procedure

1. Confirm the local services are running through `scripts/start-local.ps1` and inspect only the non-secret identity fields in `.phase14-local/local-services.json`. The command independently verifies the live loopback PostgreSQL system ID, instance marker, role, database and the API's active database session.
2. Obtain and independently validate the identity-specific owner/security approval described above. Do not proceed if any field is missing, expired or mismatched.
3. From an interactive local PowerShell terminal, run from the backend directory:

   ```powershell
   Set-Location J:\Iravya\Bidmi\backend
   node --import tsx scripts/bootstrap-first-platform-super-admin.mts `
     --runtime-state ..\.phase14-local\local-services.json `
     --authorization-file C:\secure\approvals\bidmi-first-platform-admin.json
   ```

   Replace only the authorization-file path with the actual protected file path. The command asks for the approved email and an initial password with terminal echo disabled. Use a unique password; do not pass it as an argument, environment variable or file content. On success, the database records the approval reference and SHA-256 fingerprint in the same transaction as the new account. The audit record makes the bootstrap single-use even if the authorization file is copied or replayed.
4. Open the local Platform Admin page at `http://127.0.0.1:<webPort>/auth/platform`, sign in with the approved email/password, and complete authenticator enrollment. Store recovery codes using the organization's secure credential process. The command itself does not reveal or create MFA secrets.
5. After MFA is enrolled, use the existing Platform Admin operator screen (`/platform/admins`) to provision a second distinct, authorized Admin through the normal flow. Verify each person's identity, active status, MFA requirement, role and corresponding audit entry. Use separate accounts for maker/checker actions.
6. Confirm billing remains disabled. Bootstrap does not approve prices, Finance policy, Razorpay verification, checkout, webhook ingress or provider subscriptions.

## Guardrails and tests

- Requires the guarded `phase14-local` runtime, loopback PostgreSQL, `bidmi_phase*` runtime database/role, matching system ID/marker and a live API session to that database.
- Requires provider mode disabled and checkout, webhook, entitlement bridge and Live Mode approval gates false.
- Requires an unexpired, identity-specific approval matching the exact runtime and target database.
- Refuses to run when an active Platform Super Admin exists, the approved email is already in use, or any prior bootstrap audit record exists.
- Uses a PostgreSQL transaction advisory lock; creates the user and audit entry atomically. The password hash is produced by the existing password service. No password, MFA seed, OTP, token or credential is logged.
- Enforces the existing strong-password schema. MFA remains mandatory through the existing Platform login flow.
- Automated coverage uses only synthetic identities in the fresh isolated test cluster. The command has not been run against the existing integration database, and no genuine Admin was created.

## Current execution status

**Not executed.** The project has not supplied an identity-specific approval reference, approved name/email, or matching protected authorization file. The existing general owner authorization is not sufficient to identify an account. Obtain those actual values from the owner/security approver before using the command.
