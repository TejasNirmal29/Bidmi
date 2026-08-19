export type PoAddressInput = {
  billingCompanyName?: string | null;
  billingContactName?: string | null;
  billingPhone?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingPincode?: string | null;
  billingGstNumber?: string | null;
  shippingSameAsBilling?: boolean | null;
  shippingCompanyName?: string | null;
  shippingContactName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingPincode?: string | null;
  shippingGstNumber?: string | null;
};

function emptyToUndef(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function billingFrom(input: PoAddressInput) {
  return {
    billingCompanyName: emptyToUndef(input.billingCompanyName),
    billingContactName: emptyToUndef(input.billingContactName),
    billingPhone: emptyToUndef(input.billingPhone),
    billingAddress: emptyToUndef(input.billingAddress),
    billingCity: emptyToUndef(input.billingCity),
    billingState: emptyToUndef(input.billingState),
    billingPincode: emptyToUndef(input.billingPincode),
    billingGstNumber: emptyToUndef(input.billingGstNumber),
  };
}

function shippingFrom(input: PoAddressInput) {
  return {
    shippingCompanyName: emptyToUndef(input.shippingCompanyName),
    shippingContactName: emptyToUndef(input.shippingContactName),
    shippingPhone: emptyToUndef(input.shippingPhone),
    shippingAddress: emptyToUndef(input.shippingAddress),
    shippingCity: emptyToUndef(input.shippingCity),
    shippingState: emptyToUndef(input.shippingState),
    shippingPincode: emptyToUndef(input.shippingPincode),
    shippingGstNumber: emptyToUndef(input.shippingGstNumber),
  };
}

export type PoAddressDefaults = {
  companyName?: string | null;
  companyAddress?: string | null;
  companyCity?: string | null;
  companyState?: string | null;
  companyPincode?: string | null;
  companyPhone?: string | null;
  companyGstNumber?: string | null;
  companyContactName?: string | null;
  deliveryLocation?: string | null;
};

function pickDefault(
  inputValue: string | null | undefined,
  defaultValue: string | null | undefined,
) {
  return emptyToUndef(inputValue) ?? emptyToUndef(defaultValue) ?? undefined;
}

export function resolvePoAddresses(
  input: PoAddressInput,
  defaults?: PoAddressDefaults,
) {
  const billing = billingFrom({
    ...input,
    billingCompanyName: pickDefault(
      input.billingCompanyName,
      defaults?.companyName,
    ),
    billingAddress: pickDefault(
      input.billingAddress,
      defaults?.companyAddress,
    ),
    billingCity: pickDefault(input.billingCity, defaults?.companyCity),
    billingState: pickDefault(input.billingState, defaults?.companyState),
    billingPincode: pickDefault(
      input.billingPincode,
      defaults?.companyPincode,
    ),
    billingPhone: pickDefault(input.billingPhone, defaults?.companyPhone),
    billingGstNumber: pickDefault(
      input.billingGstNumber,
      defaults?.companyGstNumber,
    ),
    billingContactName: pickDefault(
      input.billingContactName,
      defaults?.companyContactName,
    ),
  });

  const hasDelivery = Boolean(emptyToUndef(defaults?.deliveryLocation));
  const shippingSameAsBilling =
    input.shippingSameAsBilling ??
    (!hasDelivery && !emptyToUndef(input.shippingAddress));

  if (shippingSameAsBilling) {
    return {
      ...billing,
      shippingSameAsBilling: true,
      shippingCompanyName: billing.billingCompanyName,
      shippingContactName: billing.billingContactName,
      shippingPhone: billing.billingPhone,
      shippingAddress: billing.billingAddress,
      shippingCity: billing.billingCity,
      shippingState: billing.billingState,
      shippingPincode: billing.billingPincode,
      shippingGstNumber: billing.billingGstNumber,
    };
  }

  const shipping = shippingFrom({
    ...input,
    shippingAddress: pickDefault(
      input.shippingAddress,
      defaults?.deliveryLocation,
    ),
    shippingCompanyName:
      pickDefault(
        input.shippingCompanyName,
        billing.billingCompanyName,
      ),
  });

  return {
    ...billing,
    shippingSameAsBilling: false,
    ...shipping,
  };
}
