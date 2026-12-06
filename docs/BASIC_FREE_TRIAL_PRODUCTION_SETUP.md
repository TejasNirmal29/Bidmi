# Basic 30-Day Free Trial: Production Setup and Operations

This setup enables a non-chargeable Basic trial without enabling Razorpay checkout.

## Recorded trial approval

The authorized business owner approved the trial terms, catalog provisioning, entitlement activation, and independence from paid pricing. The internal approval record is [BASIC_FREE_TRIAL_V1.md](approvals/BASIC_FREE_TRIAL_V1.md). Its decision reference is `BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D`, used for `trial.decisionRef`, `trialCatalog.decisionRef`, `entitlementActivation.decisionRef`, and `trialCatalog.decouplingDecisionRef`. Identity matches the authenticated GitHub profile; designation is self-attested and not independently checked against corporate records. Paid plan prices, tax, invoices, renewal, cancellation, and other subscription policies remain unapproved.

## GitHub configuration

The production `deploy.yml` renderer reads repository or environment **Variables** first, then repository **Secrets** (`vars.NAME || secrets.NAME`). Add these only after the corresponding owner decisions are approved:

| Name | Required value |
|---|---|
| `BILLING_MODE` | `disabled` (paid checkout stays disabled) |
| `BILLING_TRIAL_CATALOG_ENABLED` | `true` |
| `BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED` | `true` |
| `BILLING_COMMERCIAL_POLICY_JSON` | One-line JSON conforming to the backend schema below, with real approval references |
| `CUSTOMER_REGISTRATION_ENABLED` | `true` only when verification email delivery is operational |
| `EMAIL_OUTBOX_ENABLED` | `true` with validated SMTP and sender settings |

`BILLING_ENTITLEMENT_BRIDGE_ENABLED` remains rendered as `false`. The trial-only bridge is separate and does not enable paid entitlements. The deployment renderer rejects mismatched trial switches, incomplete trial policy JSON, and obvious placeholder approval references. This is only a syntax/placeholder check: it cannot prove that an approval reference is genuine or authorized. The application parses the full JSON with `CommercialPolicySchema` and fails closed on malformed input.

The trial JSON fields below use the actual `CommercialPolicySchema`; paid policy decisions remain pending. All four trial approval fields use the recorded internal decision reference. Policy version is `1`, catalog code is `BASIC_FREE_TRIAL`, and catalog version is `1`.

```json
{
  "checkoutEnabled": false,
  "prices": [],
  "intervals": { "approved": false, "decisionRef": null },
  "subscriptionTerm": { "approved": false, "decisionRef": null, "cycleCounts": { "MONTH": null, "YEAR": null } },
  "trial": {
    "approved": true,
    "decisionRef": "BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D",
    "policyVersion": "1",
    "enabled": true,
    "durationDays": 30,
    "perOrganizationLimit": 1,
    "paymentMethodRequired": false,
    "postExpiryBehavior": "SUSPEND"
  },
  "trialCatalog": {
    "approved": true,
    "decisionRef": "BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D",
    "enabled": true,
    "code": "BASIC_FREE_TRIAL",
    "version": 1,
    "planCode": "BASIC",
    "decoupledFromPaidPricing": true,
    "decouplingDecisionRef": "BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D"
  },
  "entitlementActivation": {
    "approved": true,
    "decisionRef": "BIDMI-DECISION-BASIC-TRIAL-V1-26E9C2E6-2985-4B63-B13D-2B344E427C3D",
    "enabled": true
  },
  "renewal": { "approved": false, "decisionRef": null, "retryAfterDays": null, "gracePeriodDays": null, "restriction": null },
  "cancellation": { "approved": false, "decisionRef": null, "effectiveTiming": null, "reactivationAllowed": null, "retentionDays": null, "retentionMode": null, "retentionPolicyRef": null },
  "tax": { "approved": false, "decisionRef": null, "pricingMode": null, "placeOfSupplyRule": null, "taxRateSource": null, "complianceReference": null },
  "invoice": { "approved": false, "decisionRef": null, "issuer": null, "authoritativeDocument": null, "numberingPolicy": null, "complianceReference": null },
  "planChanges": { "approved": false, "decisionRef": null, "enabled": null, "effectiveTiming": null, "prorationTreatment": null, "overQuotaHandling": null },
  "enterpriseSelfService": { "approved": false, "decisionRef": null, "enabled": null },
  "legacyOrganizationMapping": { "approved": false, "decisionRef": null }
}
```

## Production verification record (2026-12-05)

- Production deployment workflow: [run 47501997957](https://github.com/TejasNirmal29/Bidmi/actions/runs/47501997957); the deploy job succeeded. The overall workflow failed because Playwright shard 2/4 expected an RFQ status of `OPEN` but received `DRAFT`; other listed validation jobs passed.
- Effective runtime trial-policy hash matched the schema-validated policy. Runtime values: `BILLING_MODE=disabled`, trial catalog and trial entitlement bridge enabled, paid entitlement bridge disabled, Razorpay checkout disabled, and Razorpay webhook processing disabled.
- Read-only database attestation: `bidmi_production`, role `bidmi_user`; 130 migrations applied, latest `20261203120000_org_po_self_approval`.
- The deployment backup and integrity gate completed before migrations; the deployment job passed migration and backend/frontend/email-worker health checks.
- The guarded catalog provisioner created the approved `BASIC_FREE_TRIAL` version 1 entry. A subsequent read-only query confirmed it is enabled and currently active, with 30 days, one per organization, no payment method, `SUSPEND` expiry, policy version `1`, and all four approval references matching.
- A controlled registration was verified by the recipient on 2026-12-05. The production verification page confirmed “Your BASIC trial is active” and displayed the persisted expiry date (Jan 4, 2027).
- Read-only database verification found the registration verified and consumed at `2026-12-05T09:14:31.973Z`; one linked `TRIALING` subscription expires at `2027-01-04T09:14:31.838Z`. `REGISTRATION_VERIFICATION` and `BASIC_TRIAL_WELCOME` outbox messages both reached `SENT` with one attempt each.
- The authenticated Buyer welcome popup and Billing page have not yet been visually verified. The recipient must sign in through the production login page to complete that UI check; authentication will not be automated by this operator.

## Provisioning an existing database

The general Prisma seed does not create trial catalog rows. After migration and deployment, an authorized operator can run the narrow provisioning command against the intended database from the backend container. It checks `current_database()` and `current_user`, requires an explicit confirmation token, validates the approved policy, takes a transaction-scoped advisory lock, refuses to overwrite a conflicting version, and refuses a competing active Basic trial entry. It is idempotent when the row already matches.

```sh
docker compose exec \
  -e BILLING_TRIAL_CATALOG_PROVISIONING_CONFIRM=PROVISION_APPROVED_BASIC_TRIAL \
  -e BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE="$DB_NAME" \
  -e BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE_ROLE="$DB_USER" \
  backend npm run provision:basic-trial:production
```

This command was run against production after the owner approval was recorded, the deployment backup gate passed, and the target database and role were confirmed. It returned `Approved Basic trial catalog provisioned.` A read-only follow-up confirmed the active catalog row and matching approval references. Do not rerun with changed policy values; the command is idempotent for the matching approved row and fails closed on conflicting catalog state.

## Effective behavior and checks

- Verified registration creates the organization, owner, billing customer, and one catalog-linked `TRIALING` subscription in one serializable transaction. Trial dates begin at verification, not signup. The trial path does not consult paid prices, provider plan IDs, payment authorization, or Razorpay.
- `BILLING_MODE=disabled` remains compatible with free-trial activation. The paid entitlement bridge and all Razorpay checkout/webhook controls remain disabled.
- The current Basic website-aligned limits resolve to 2 employees, 1 Super Admin, 250 published Buyer RFQs per Asia/Kolkata month, unlimited vendors, and no subscription storage quota. Monthly RFQ publication is atomically recorded and idempotent. Iravya trial access requires its separate resolver and catalog policy; a null request limit means unlimited.
- The expiry worker changes due trials to `EXPIRED`; backend access checks also compare the stored expiry, so a delayed worker does not preserve access. Expiry does not create a paid subscription or charge a customer.
- `TRIAL_ACTIVATION_UNAVAILABLE` records a sanitized reason in Platform Billing audit. A verified organization stays on the closed onboarding plan and can retry via the existing approved trial enrollment flow after the configuration/catalog defect is corrected. It is not told that a trial is active.
- Welcome acknowledgement is stored on the applicable active Basic trial. Repeated acknowledgements do not change trial dates. The Buyer welcome gate and active banner use authenticated subscription data, not local storage.

## Rollback

Do not delete trial rows, subscriptions, histories, or acknowledgements. A code rollback should preserve the additive nullable acknowledgement column and all trial data. Disabling either trial switch blocks new trial activation and may make active trial entitlement checks fail closed; coordinate a customer-access plan before changing those switches. Do not turn on paid billing as a rollback workaround.

## Current release blockers

- Trial/catalog/entitlement approval was recorded in `approvals/BASIC_FREE_TRIAL_V1.md`, with the same decision reference in all four policy fields. Account identity matched the authenticated GitHub profile; the business designation is self-attested rather than independently verified against corporate records.
- Production activation was verified for one controlled newly registered organization. No existing-organization recovery was run; eligible missed activations still require a read-only recovery preview and case-by-case authorized Platform Admin action.
- The production UI popup and Billing page remain unverified pending a recipient-authenticated session. The production registration verification screen and persisted trial/outbox evidence were verified.
- Paid `PlanPrice` approvals and provider mappings remain a separate unresolved commercial check. Paid checkout and Razorpay remain disabled; this does not block the approved non-chargeable trial.
- The successful production deploy job used commit `77d7f6a95c930f9d121e2709ef88c2e225d80689`; the overall GitHub Actions run was not fully green because browser shard 2/4 failed on an RFQ status assertion. That regression remains a CI blocker for a clean release verdict.
