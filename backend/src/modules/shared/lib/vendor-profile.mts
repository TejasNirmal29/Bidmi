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

const PROFILE_SECTION_LABELS = {
  company: "Company Details",
  registration: "Registration & Compliance",
  locations: "Locations",
  contacts: "Contact Persons",
  banking: "Banking Information",
  documents: "Vendor Documents",
  capabilities: "Business Capabilities",
} as const;

type ProfileLike = {
  logoUrl?: string | null;
  tradingName?: string | null;
  legalName?: string | null;
  description?: string | null;
  businessType?: string | null;
  supplyCategories?: string[] | null;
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
  contacts?: Array<{
    role?: string | null;
    isPrimary?: boolean | null;
    phone?: string | null;
  }>;
  documents?: Array<{ documentType?: string | null }>;
};

type ProfileCheck = {
  sectionKey: keyof typeof PROFILE_SECTION_LABELS;
  key: string;
  label: string;
  done: boolean;
};

export function maskBankAccount(account?: string | null): string | null {
  if (!account) return null;
  const digits = account.replace(/\s/g, "");
  if (digits.length <= 4) return "****";
  return `****${digits.slice(-4)}`;
}

/** Strip spaces; returns null when empty. */
export function normalizeBankAccountNumber(
  value?: string | null,
): string | null {
  if (value == null) return null;
  const digits = String(value).replace(/\s/g, "");
  return digits || null;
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

const BANK_ACCOUNT_RE = /^[0-9]{9,18}$/;
const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/i;

export function validateBankAccountNumber(value?: string | null): boolean {
  const digits = normalizeBankAccountNumber(value);
  if (!digits) return true;
  return BANK_ACCOUNT_RE.test(digits);
}

export function validateSwiftCode(value?: string | null): boolean {
  if (!value?.trim()) return true;
  return SWIFT_RE.test(value.trim());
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

function hasPrimaryPhone(profile: ProfileLike): boolean {
  if (profile.primaryPhone?.trim()) return true;
  return Boolean(
    profile.contacts?.some(
      (c) =>
        (c.role === "PRIMARY" || c.isPrimary) && c.phone?.trim(),
    ),
  );
}

export function computeProfileCompletion(profile: ProfileLike) {
  const checks: ProfileCheck[] = [
    {
      sectionKey: "company",
      key: "logo",
      label: "Company logo",
      done: Boolean(profile.logoUrl),
    },
    {
      sectionKey: "company",
      key: "companyName",
      label: "Trading Name",
      done: Boolean(profile.tradingName?.trim()),
    },
    {
      sectionKey: "company",
      key: "legalName",
      label: "Legal entity name",
      done: Boolean(profile.legalName?.trim()),
    },
    {
      sectionKey: "company",
      key: "description",
      label: "Company description",
      done: Boolean(profile.description?.trim()),
    },
    {
      sectionKey: "company",
      key: "businessType",
      label: "Business type",
      done: Boolean(profile.businessType?.trim()),
    },
    {
      sectionKey: "company",
      key: "industry",
      label: "Supply categories",
      done: Boolean(profile.supplyCategories?.some((item) => item?.trim())),
    },
    {
      sectionKey: "registration",
      key: "gst",
      label: "GST number",
      done: Boolean(profile.gstNumber?.trim()),
    },
    {
      sectionKey: "registration",
      key: "pan",
      label: "PAN number",
      done: Boolean(profile.panNumber?.trim()),
    },
    {
      sectionKey: "locations",
      key: "address",
      label: "Head office address",
      done: Boolean(
        profile.addresses?.some(
          (a) => a.addressLine1?.trim() && a.city?.trim(),
        ),
      ),
    },
    {
      sectionKey: "contacts",
      key: "phone",
      label: "Primary contact number",
      done: hasPrimaryPhone(profile),
    },
    {
      sectionKey: "banking",
      key: "bank",
      label: "Bank account details",
      done: Boolean(
        profile.bankName?.trim() &&
          profile.bankAccountNumber?.trim() &&
          profile.bankIfscCode?.trim(),
      ),
    },
    {
      sectionKey: "capabilities",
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
      sectionKey: "documents",
      key: `doc:${docType}`,
      label: docType,
      done: hasDoc(profile.documents, docType),
    });
  }

  const completed = checks.filter((c) => c.done).length;
  const total = checks.length;
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  const missingChecks = checks.filter((c) => !c.done);
  const missing = missingChecks.map(
    (c) => `${PROFILE_SECTION_LABELS[c.sectionKey]} — ${c.label}`,
  );
  const missingBySection = Object.entries(PROFILE_SECTION_LABELS)
    .map(([sectionKey, sectionLabel]) => ({
      sectionKey,
      sectionLabel,
      items: missingChecks
        .filter((c) => c.sectionKey === sectionKey)
        .map((c) => c.label),
    }))
    .filter((section) => section.items.length > 0);
  const recommendedMissing = RECOMMENDED_VENDOR_DOCUMENT_TYPES.filter(
    (t) => !hasDoc(profile.documents, t),
  );

  return {
    percentage,
    completed,
    total,
    missing,
    missingBySection,
    recommendedMissing,
    recommendedActions: [
      ...missing.slice(0, 5).map((m) => `Complete ${m}`),
      ...recommendedMissing.slice(0, 3).map((m) => `Upload ${m}`),
    ],
  };
}
