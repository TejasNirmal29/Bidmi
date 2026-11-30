export type UpgradePaymentMethod = "card" | "upi" | "emandate" | "netbanking" | "unknown";
export type CardNetworkRegion = "DOMESTIC" | "INTERNATIONAL" | "UNKNOWN";

export interface MethodEligibilityInput {
  method: UpgradePaymentMethod;
  cardRegion?: CardNetworkRegion;
  /** Account-level capability flags; never hardcoded or assumed true. */
  accountCapabilities?: {
    inPlaceCardUpdateVerified?: boolean;
    replacementCardVerified?: boolean;
    replacementUpiAutoPayVerified?: boolean;
    replacementEMandateVerified?: boolean;
  };
}

export interface StrategyEligibilityResult {
  inPlaceUpdateEligible: boolean;
  replacementSubscriptionEligible: boolean;
  freshMandateAuthorizationRequired: boolean;
  reason: string;
}

/**
 * Strategy-specific payment eligibility.
 * Separates source-payment validity from in-place update eligibility and
 * replacement-subscription eligibility. Never hardcodes universal recurring
 * limits and fails closed when account-level capability is unverified.
 */
export function evaluateUpgradeStrategyEligibility(
  input: MethodEligibilityInput,
): StrategyEligibilityResult {
  const caps = input.accountCapabilities ?? {};

  if (input.method === "card") {
    const inPlace =
      input.cardRegion === "INTERNATIONAL" && caps.inPlaceCardUpdateVerified === true;
    const replacement = caps.replacementCardVerified === true;
    return {
      inPlaceUpdateEligible: inPlace,
      replacementSubscriptionEligible: replacement,
      freshMandateAuthorizationRequired: true,
      reason: replacement
        ? "Card eligible for replacement workflow with fresh authorization"
        : "Card replacement capability unverified for merchant account",
    };
  }

  if (input.method === "upi") {
    // UPI AutoPay does not support in-place subscription updates; replacement requires fresh mandate.
    const replacement = caps.replacementUpiAutoPayVerified === true;
    return {
      inPlaceUpdateEligible: false,
      replacementSubscriptionEligible: replacement,
      freshMandateAuthorizationRequired: true,
      reason: replacement
        ? "UPI AutoPay eligible for replacement workflow with fresh mandate"
        : "UPI AutoPay replacement capability unverified for merchant account",
    };
  }

  if (input.method === "emandate") {
    const replacement = caps.replacementEMandateVerified === true;
    return {
      inPlaceUpdateEligible: false,
      replacementSubscriptionEligible: replacement,
      freshMandateAuthorizationRequired: true,
      reason: replacement
        ? "eMandate eligible for replacement workflow with fresh mandate"
        : "eMandate replacement capability unverified for merchant account",
    };
  }

  return {
    inPlaceUpdateEligible: false,
    replacementSubscriptionEligible: false,
    freshMandateAuthorizationRequired: true,
    reason: `Unsupported payment method for automatic upgrade: ${input.method}`,
  };
}
