export type CollectionStrategyType =
  | "PROVIDER_MANAGED_PRORATION"
  | "FUTURE_START_WITH_ADDON"
  | "SEPARATE_DIFFERENTIAL"
  | "ZERO_PAYABLE";

export interface CollectionStrategySelectionInput {
  payableMinor: number;
  providerManagedProrationVerified: boolean;
  futureStartAddonVerified: boolean;
  separateDifferentialVerified: boolean;
}

export interface CollectionStrategyDecision {
  strategy: CollectionStrategyType;
  requiresPaymentCapture: boolean;
  allowsSeparateOrder: boolean;
  allowsUpfrontAddon: boolean;
}

/**
 * Selects a single, mutually exclusive collection strategy.
 * Never combines collection strategies for the same amount.
 * Fails closed if no verified strategy is available.
 */
export function selectMutuallyExclusiveCollectionStrategy(
  input: CollectionStrategySelectionInput,
): CollectionStrategyDecision {
  if (!Number.isSafeInteger(input.payableMinor) || input.payableMinor < 0) {
    throw new Error("INVALID_PAYABLE_AMOUNT");
  }

  if (input.payableMinor === 0) {
    return {
      strategy: "ZERO_PAYABLE",
      requiresPaymentCapture: false,
      allowsSeparateOrder: false,
      allowsUpfrontAddon: false,
    };
  }

  if (input.providerManagedProrationVerified) {
    return {
      strategy: "PROVIDER_MANAGED_PRORATION",
      requiresPaymentCapture: true,
      allowsSeparateOrder: false,
      allowsUpfrontAddon: false,
    };
  }

  if (input.futureStartAddonVerified) {
    return {
      strategy: "FUTURE_START_WITH_ADDON",
      requiresPaymentCapture: true,
      allowsSeparateOrder: false,
      allowsUpfrontAddon: true,
    };
  }

  if (input.separateDifferentialVerified) {
    return {
      strategy: "SEPARATE_DIFFERENTIAL",
      requiresPaymentCapture: true,
      allowsSeparateOrder: true,
      allowsUpfrontAddon: false,
    };
  }

  throw new Error("NO_VERIFIED_COLLECTION_STRATEGY_AVAILABLE");
}
