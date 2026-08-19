type NegotiationCapInput = {
  allowNegotiations?: boolean | null;
  isMultiRoundNegotiation?: boolean | null;
  negotiationMaxRounds?: number | null;
};

export function resolveNegotiationMaxRounds(
  rfq: NegotiationCapInput,
): number {
  if (rfq.allowNegotiations === false) return 1;
  if (!rfq.isMultiRoundNegotiation) return 1;
  const cap = Number(rfq.negotiationMaxRounds);
  return Number.isFinite(cap) && cap >= 2 ? cap : 1;
}

export function normalizeNegotiationSettings(
  input: NegotiationCapInput,
  existing?: NegotiationCapInput,
): {
  allowNegotiations: boolean;
  isMultiRoundNegotiation: boolean;
  negotiationMaxRounds: number | null;
} {
  const allowNegotiations =
    input.allowNegotiations !== undefined
      ? input.allowNegotiations !== false
      : existing?.allowNegotiations !== false;

  if (!allowNegotiations) {
    return {
      allowNegotiations: false,
      isMultiRoundNegotiation: false,
      negotiationMaxRounds: null,
    };
  }

  const isMultiRoundNegotiation =
    input.isMultiRoundNegotiation !== undefined
      ? Boolean(input.isMultiRoundNegotiation)
      : Boolean(existing?.isMultiRoundNegotiation);

  if (!isMultiRoundNegotiation) {
    return {
      allowNegotiations: true,
      isMultiRoundNegotiation: false,
      negotiationMaxRounds: null,
    };
  }

  const negotiationMaxRounds =
    input.negotiationMaxRounds !== undefined
      ? input.negotiationMaxRounds
      : (existing?.negotiationMaxRounds ?? null);

  if (negotiationMaxRounds == null) {
    throw new Error(
      "negotiationMaxRounds is required when multi-round negotiation is enabled",
    );
  }

  return {
    allowNegotiations: true,
    isMultiRoundNegotiation: true,
    negotiationMaxRounds,
  };
}

export function hasNegotiationFieldUpdate(input: NegotiationCapInput): boolean {
  return (
    input.allowNegotiations !== undefined ||
    input.isMultiRoundNegotiation !== undefined ||
    input.negotiationMaxRounds !== undefined
  );
}
