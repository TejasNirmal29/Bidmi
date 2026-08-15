import { resolvePoTerms } from "./poTerms";

const BILLING_KEYS = [
  "billingCompanyName",
  "billingContactName",
  "billingPhone",
  "billingAddress",
  "billingCity",
  "billingState",
  "billingPincode",
  "billingGstNumber",
];

const SHIPPING_KEYS = [
  "shippingCompanyName",
  "shippingContactName",
  "shippingPhone",
  "shippingAddress",
  "shippingCity",
  "shippingState",
  "shippingPincode",
  "shippingGstNumber",
];

export function billingValuesToShipping(values = {}) {
  return {
    shippingCompanyName: values.billingCompanyName,
    shippingContactName: values.billingContactName,
    shippingPhone: values.billingPhone,
    shippingAddress: values.billingAddress,
    shippingCity: values.billingCity,
    shippingState: values.billingState,
    shippingPincode: values.billingPincode,
    shippingGstNumber: values.billingGstNumber,
  };
}

export function poAddressFormValues(po = {}) {
  return {
    ...Object.fromEntries(BILLING_KEYS.map((key) => [key, po[key] ?? ""])),
    shippingSameAsBilling: po.shippingSameAsBilling !== false,
    ...Object.fromEntries(SHIPPING_KEYS.map((key) => [key, po[key] ?? ""])),
    paymentTerms: po.paymentTerms ?? "",
    deliveryTerms: po.deliveryTerms ?? "",
    termsAndConditions: resolvePoTerms(po.termsAndConditions, po.defaultTerms),
    internalNotes: po.internalNotes ?? "",
    expectedDeliveryDate: po.expectedDeliveryDate ?? null,
    validUntil: po.validUntil ?? null,
    lineItems: po.lineItems ?? [],
  };
}

export function formatPoAddressLines(po, prefix) {
  const company = po?.[`${prefix}CompanyName`];
  const contact = po?.[`${prefix}ContactName`];
  const phone = po?.[`${prefix}Phone`];
  const street = po?.[`${prefix}Address`];
  const cityLine = [po?.[`${prefix}City`], po?.[`${prefix}State`], po?.[`${prefix}Pincode`]]
    .filter(Boolean)
    .join(", ");
  const gst = po?.[`${prefix}GstNumber`];
  return [
    company,
    contact,
    street,
    cityLine,
    phone ? `Phone: ${phone}` : null,
    gst ? `GSTIN: ${gst}` : null,
  ].filter(Boolean);
}

export { BILLING_KEYS, SHIPPING_KEYS };
