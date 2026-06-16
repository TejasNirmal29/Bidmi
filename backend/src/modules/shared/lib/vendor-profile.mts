const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export const REQUIRED_VENDOR_DOCUMENT_TYPES = [
  "Company Registration Certificate",
  "GST Certificate",
  "PAN Copy",
  "Bank Proof",
] as const;

export const RECOMMENDED_VENDOR_DOCUMENT_TYPES = [
  "MSME Certificate",
  "ISO Certificate",
  "Product Catalog",
] as const;

type ProfileLike = {
  logoUrl?: string | null;
  tradingName?: string | null;
  legalName?: string | null;
  description?: string | null;
  businessType?: string | null;
  supplyCategory?: string | null;
  establishedYear?: number | null;
  employeeCount?: number | null;
  annualTurnoverBand?: string | null;
  website?: string | null;
  corporateEmail?: string | null;
  primaryEmail?: string | null;
  primaryPhone?: string | null;
  gstNumber?: string | null;
  panNumber?: string | null;
  cinNumber?: string | null;
  msmeNumber?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankIfscCode?: string | null;
  bankAccountHolder?: string | null;
  productCategories?: string[];
  servicesOffered?: string[];
  deliveryRegions?: string[];
  addresses?: Array<{ addressLine1?: string | null; city?: string | null }>;
  documents?: Array<{ documentType?: string | null }>;
};

export function maskBankAccount(account?: string | null): string | null {
  if (!account) return null;
  const digits = account.replace(/\s/g, "");
  if (digits.length <= 4) return "****";
  return `****${digits.slice(-4)}`;
}

export function validateGstNumber(value?: string | null): boolean {
  if (!value?.trim()) return true;
  return GST_REGEX.test(value.trim().toUpperCase());
}

export function validatePanNumber(value?: string | null): boolean {
  if (!value?.trim()) return true;
  return PAN_REGEX.test(value.trim().toUpperCase());
}

export function validateIfscCode(value?: string | null): boolean {
  if (!value?.trim()) return true;
  return IFSC_REGEX.test(value.trim().toUpperCase());
}

function hasDoc(
  documents: ProfileLike["documents"],
  type: string,
): boolean {
  return Boolean(
    documents?.some(
      (d) => d.documentType?.toLowerCase() === type.toLowerCase(),
    ),
  );
}

export function computeProfileCompletion(profile: ProfileLike) {
  const checks: Array<{ key: string; label: string; done: boolean }> = [
    {
      key: "logo",
      label: "Company logo",
      done: Boolean(profile.logoUrl),
    },
    {
      key: "companyName",
      label: "Company name",
      done: Boolean(profile.tradingName?.trim()),
    },
    {
      key: "legalName",
      label: "Legal entity name",
      done: Boolean(profile.legalName?.trim()),
    },
    {
      key: "description",
      label: "Company description",
      done: Boolean(profile.description?.trim()),
    },
    {
      key: "businessType",
      label: "Business type",
      done: Boolean(profile.businessType?.trim()),
    },
    {
      key: "industry",
      label: "Industry / category",
      done: Boolean(profile.supplyCategory?.trim()),
    },
    {
      key: "gst",
      label: "GST number",
      done: Boolean(profile.gstNumber?.trim()),
    },
    {
      key: "pan",
      label: "PAN number",
      done: Boolean(profile.panNumber?.trim()),
    },
    {
      key: "address",
      label: "Head office address",
      done: Boolean(
        profile.addresses?.some(
          (a) => a.addressLine1?.trim() && a.city?.trim(),
        ),
      ),
    },
    {
      key: "phone",
      label: "Primary contact number",
      done: Boolean(profile.primaryPhone?.trim()),
    },
    {
      key: "bank",
      label: "Bank account details",
      done: Boolean(
        profile.bankName?.trim() &&
          profile.bankAccountNumber?.trim() &&
          profile.bankIfscCode?.trim(),
      ),
    },
    {
      key: "capabilities",
      label: "Product categories or services",
      done: Boolean(
        (profile.productCategories?.length ?? 0) > 0 ||
          (profile.servicesOffered?.length ?? 0) > 0,
      ),
    },
  ];

  for (const docType of REQUIRED_VENDOR_DOCUMENT_TYPES) {
    checks.push({
      key: `doc:${docType}`,
      label: docType,
      done: hasDoc(profile.documents, docType),
    });
  }

  const completed = checks.filter((c) => c.done).length;
  const total = checks.length;
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  const missing = checks.filter((c) => !c.done).map((c) => c.label);
  const recommendedMissing = RECOMMENDED_VENDOR_DOCUMENT_TYPES.filter(
    (t) => !hasDoc(profile.documents, t),
  );

  return {
    percentage,
    completed,
    total,
    missing,
    recommendedMissing,
    recommendedActions: [
      ...missing.slice(0, 5).map((m) => `Complete ${m}`),
      ...recommendedMissing.slice(0, 3).map((m) => `Upload ${m}`),
    ],
  };
}
