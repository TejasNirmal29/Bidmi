/**
 * BID MI's signup offer is a product entitlement, not a paid-billing approval.
 * Keep these immutable terms aligned with the matching database catalog row.
 */
export const BASIC_FREE_TRIAL_CATALOG = Object.freeze({
  code: "BIDMI_BASIC_30D_NO_CARD",
  version: 1,
  planCode: "BASIC",
  durationDays: 30,
  perOrganizationLimit: 1,
  paymentMethodRequired: false,
  postExpiryBehavior: "SUSPEND",
  policyVersion: "BIDMI_BASIC_30D_NO_CARD_V1",
  trialDecisionRef: "BIDMI_PRODUCT_TRIAL_TERMS_V1",
  entitlementDecisionRef: "BIDMI_PRODUCT_BASIC_ENTITLEMENTS_V1",
  catalogDecisionRef: "BIDMI_PRODUCT_TRIAL_CATALOG_V1",
  decouplingDecisionRef: "BIDMI_PRODUCT_NO_CARD_TRIAL_V1",
});

export const BASIC_FREE_TRIAL_DURATION_MS = BASIC_FREE_TRIAL_CATALOG.durationDays * 86_400_000;

