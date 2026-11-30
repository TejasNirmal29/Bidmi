# BID MI Billing Operational Activation Runbook

This runbook covers the six owner-approved Razorpay Test Mode prices only. It does not approve Finance policy, enable checkout, authorize Live Mode, or authorize production deployment. Keep checkout and invoice issuance blocked until the applicable approvals are recorded and readiness checks pass.

## 1. First Platform Super Admin

The preserved operational database currently has no active Platform Super Admin. Do not seed an Admin or use synthetic identities. The supported bootstrap is `backend/scripts/bootstrap-first-platform-super-admin.mts`; it requires a one-use, identity-bound approval from the Project Owner or Security authority, an exact guarded runtime/database identity, billing provider disabled, and a password entered through its hidden interactive prompt.

1. The Project Owner or Security approver prepares the strict authorization JSON from `first-super-admin-bootstrap.mts` with the exact approved name/email, runtime scope, database identity, expiry, authorization reference, and approver identity. Store it outside the repository with access restricted to the operator; never commit it.
2. Confirm the target environment is the specifically authorized local/staging database and that `local-services.json`, API health, PostgreSQL system identifier, instance marker, role, and port all match. The bootstrap script independently checks these values and refuses non-loopback or mismatched targets.
3. From `backend`, run:

   ```powershell
   node --import tsx scripts/bootstrap-first-platform-super-admin.mts --runtime-state .phase14-local/local-services.json --authorization-file <absolute-path-outside-repository>
   ```

4. Enter the exact approved email and set the initial password at the hidden prompt. The script is one-use and writes an audit record. It does not enable billing.
5. Have the new Admin sign in through the Platform Admin login UI and complete required MFA enrollment. Confirm `/auth/me` identifies a tenantless `PLATFORM_SUPER_ADMIN` session and MFA is enabled.

The current bootstrap implementation is constrained to its guarded `phase14-local` runtime, loopback PostgreSQL, and disabled provider/checkout. Do not adapt or bypass those checks to provision an unapproved target. If the desired staging target does not satisfy those exact checks, obtain an authorized bootstrap path for that target before proceeding.

## 2. Second distinct Admin and maker-checker

1. The first Admin creates/onboards a second genuine, individually authorized Platform Super Admin through the existing Platform Admin user-management workflow; do not share credentials.
2. The second Admin signs in and completes MFA. Verify both accounts are active and independently attributable in audit records.
3. Admin A (maker) opens **Platform Admin → Billing → Plan pricing**. For each existing incorrect row, create a revised draft with the approved amount and submit it with the commercial approval reference below. Do not approve one’s own submission.
4. Admin B (checker) reviews each draft against the approved policy and independently approves or rejects it with a reason. Verify six current approved versions and audit events before linking.
5. Through each approved row’s **Link Test Mode Plan** action, enter the matching Plan ID and the separately authorized provider-verification reference. The mapping action does not itself verify Razorpay; preserve the prior read-only 6/6 verification evidence and verify persisted amounts/currency/intervals match it.

| Plan | Amount (INR) | Amount (paise) | Razorpay Test Plan ID |
|---|---:|---:|---|
| BASIC Monthly | 11,800 | 1,180,000 | `plan_Tvc4oiPXLmRGAv` |
| BASIC Yearly | 1,41,600 | 14,160,000 | `plan_Tvc75n4yVR7qjF` |
| BUSINESS Monthly | 23,600 | 2,360,000 | `plan_Tvc97TN170jln4` |
| BUSINESS Yearly | 2,83,200 | 28,320,000 | `plan_TvcBEI2cTJOFAs` |
| ENTERPRISE Monthly | 35,400 | 3,540,000 | `plan_TvcE02k1frJswL` |
| ENTERPRISE Yearly | 4,24,800 | 42,480,000 | `plan_TvcGQZNV9Ss9Nc` |

Use the approved commercial reference `docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md`. Monthly `total_count=12`, yearly `total_count=1`, and fresh Buyer authorization after expiry are in `BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md`. Enterprise remains Contact Sales only.

## 3. Finance, account identity, and activation gates

Before any customer-facing checkout or invoice issuance, Finance must provide approved, traceable decisions for tax applicability/rate/source, inclusive or exclusive price treatment, place of supply, legal issuer/supplier identity and tax registration, invoice authority/numbering/compliance, and credit/refund treatment as applicable. Synthetic test fixtures are not Finance evidence. Keep the current Finance guards in force until these decisions are recorded and validated.

Separately verify the Razorpay merchant account association using an approved read-only account-identity method and retain sanitized evidence. The six successful `GET /v1/plans/{id}` responses prove plan attributes, not merchant ownership. Do not perform real subscriptions or payments as part of this runbook; any later Test Mode write operation requires its own explicit scope and existing safety gates. Live Mode and production remain out of scope.
