# Basic 30-Day Free Trial: Production Setup and Operations

This setup enables a non-chargeable Basic trial without enabling Razorpay checkout. No production configuration or database was changed while preparing this document.

## Required approvals

The trial remains disabled until an authorized owner records actual references for the trial terms, entitlement activation, trial catalog, and decoupling from paid prices. Do not use sample references or seed data as approvals. Paid plan prices, tax, invoice, and Razorpay approvals remain separate.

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

`BILLING_ENTITLEMENT_BRIDGE_ENABLED` remains rendered as `false`. The trial-only bridge is separate and does not enable paid entitlements. The deployment renderer rejects mismatched trial switches and incomplete trial approval JSON. The application parses the full JSON with `CommercialPolicySchema` and fails closed on malformed input.

The trial JSON fields are the actual `CommercialPolicySchema` structure; preserve all other commercial decisions as pending unless separately approved. Replace every `<...>` placeholder with an actual approval record before enabling the flags. This example is intentionally not deployable:

```json
{
  "checkoutEnabled": false,
  "prices": [],
  "intervals": { "approved": false, "decisionRef": null },
  "subscriptionTerm": { "approved": false, "decisionRef": null, "cycleCounts": { "MONTH": null, "YEAR": null } },
  "trial": {
    "approved": true,
    "decisionRef": "<approved trial policy reference>",
    "policyVersion": "<approved version>",
    "enabled": true,
    "durationDays": 30,
    "perOrganizationLimit": 1,
    "paymentMethodRequired": false,
    "postExpiryBehavior": "SUSPEND"
  },
  "trialCatalog": {
    "approved": true,
    "decisionRef": "<approved catalog reference>",
    "enabled": true,
    "code": "<approved unique code>",
    "version": 1,
    "planCode": "BASIC",
    "decoupledFromPaidPricing": true,
    "decouplingDecisionRef": "<approved decoupling reference>"
  },
  "entitlementActivation": {
    "approved": true,
    "decisionRef": "<approved entitlement reference>",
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

## Provisioning an existing database

The general Prisma seed does not create trial catalog rows. After migration and deployment, an authorized operator can run the narrow provisioning command against the intended database from the backend container. It checks `current_database()` and `current_user`, requires an explicit confirmation token, validates the approved policy, takes a transaction-scoped advisory lock, refuses to overwrite a conflicting version, and refuses a competing active Basic trial entry. It is idempotent when the row already matches.

```sh
docker compose exec \
  -e BILLING_TRIAL_CATALOG_PROVISIONING_CONFIRM=PROVISION_APPROVED_BASIC_TRIAL \
  -e BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE="$DB_NAME" \
  -e BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE_ROLE="$DB_USER" \
  backend npm run provision:basic-trial:production
```

This command was not run against production. Do not run it until the policy is approved, the database backup is verified, and the expected database and role have been independently confirmed.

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

- No real trial, catalog, or entitlement approval references were supplied or verified in this task; production activation must remain disabled.
- Production PlanPrice approval and mappings were not inspected because production data access is outside the authorized scope. Paid checkout readiness is a separate unresolved check.
- Existing-organization Platform Admin recovery, authenticated trial activation, and browser expiry/Billing flows passed in the isolated release-candidate acceptance run. This local evidence does not substitute for production approval or deployment verification.
