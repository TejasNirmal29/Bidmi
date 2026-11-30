export type RazorpayMandateKind = "DOMESTIC_CARD" | "INTERNATIONAL_CARD" | "UPI_AUTOPAY" | "EMANDATE" | "UNKNOWN";

export type RazorpayUpdateCapability =
  | { eligible: true; mode: "IMMEDIATE_PRORATED"; evidence: "ACCOUNT_AND_PAYMENT_METHOD_CONFIRMED" }
  | { eligible: false; mode: "REPLACEMENT_REQUIRED" | "END_OF_CYCLE_OFFER_ONLY" | "UNSUPPORTED" | "UNVERIFIED"; reason: string };

/**
 * Razorpay plan-update eligibility is payment-method and account-specific.
 * Missing evidence is deliberately represented as UNVERIFIED; this module
 * never guesses from a subscription being ACTIVE or from a generic amount cap.
 */
export function assessRazorpaySubscriptionUpdate(input: {
  mandateKind: RazorpayMandateKind;
  subscriptionStatus: string;
  merchantInternationalCardUpdatesEnabled?: boolean;
  currencySupportedForInternationalRecurring?: boolean;
}): RazorpayUpdateCapability {
  const status = input.subscriptionStatus.toLowerCase();
  if (status !== "active" && status !== "authenticated") {
    return { eligible: false, mode: "UNSUPPORTED", reason: "SUBSCRIPTION_NOT_ACTIVE_OR_AUTHENTICATED" };
  }
  switch (input.mandateKind) {
    case "DOMESTIC_CARD":
      return { eligible: false, mode: "END_OF_CYCLE_OFFER_ONLY", reason: "DOMESTIC_CARD_PLAN_CHANGES_NOT_SUPPORTED_IN_PLACE" };
    case "UPI_AUTOPAY":
      return { eligible: false, mode: "REPLACEMENT_REQUIRED", reason: "UPI_AUTOPAY_PLAN_UPDATES_NOT_SUPPORTED" };
    case "EMANDATE":
      return { eligible: false, mode: "REPLACEMENT_REQUIRED", reason: "EMANDATE_PLAN_UPDATES_NOT_SUPPORTED" };
    case "UNKNOWN":
      return { eligible: false, mode: "UNVERIFIED", reason: "MANDATE_TYPE_NOT_VERIFIED" };
    case "INTERNATIONAL_CARD":
      if (input.merchantInternationalCardUpdatesEnabled !== true || input.currencySupportedForInternationalRecurring !== true) {
        return { eligible: false, mode: "UNVERIFIED", reason: "INTERNATIONAL_ACCOUNT_OR_CURRENCY_ELIGIBILITY_NOT_VERIFIED" };
      }
      return { eligible: true, mode: "IMMEDIATE_PRORATED", evidence: "ACCOUNT_AND_PAYMENT_METHOD_CONFIRMED" };
  }
}
