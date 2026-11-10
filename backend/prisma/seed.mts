import {
  PrismaClient,
  UserRole,
  BuyerPermission,
  VendorStatus,
  RfqStatus,
  RfqType,
  VendorSelectionMode,
  OrganizationStatus,
} from "./generated/prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import PasswordService from "../src/lib/brcypt.mts";
import {
  defaultDocumentRequirements,
  DocumentRequirementAudience,
  DEPARTMENT_CATEGORIES,
  DEPARTMENTS,
  RFQ_CATEGORIES,
} from "../src/constants/rfq-options.mts";

import dotenv from "dotenv";

const envFile = `.env.${process.env.NODE_ENV || "development"}`;
dotenv.config({ path: envFile });
dotenv.config();

const getRequiredEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required to run the seed.`);
  return value;
};

const isDev = (process.env.NODE_ENV ?? "development") === "development";

const getSeedValue = (key: string, devFallback: string): string => {
  const value = process.env[key];
  if (value) return value;
  if (isDev) return devFallback;
  throw new Error(`${key} is required when seeding outside development`);
};

const databaseUrl = getRequiredEnv("DATABASE_URL");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const DEFAULT_ORG_SLUG = "default";

/** Stable UUIDs for seeded plan/org rows (must match cuid→uuid migration). */
const SEED_PLAN_BASIC_ID = "01900000-0000-7000-8000-000000000003";
const SEED_PLAN_BUSINESS_ID = "01900000-0000-7000-8000-000000000001";
const SEED_PLAN_ENTERPRISE_ID = "01900000-0000-7000-8000-000000000002";
const SEED_DEFAULT_ORG_ID = "01900000-0000-7000-8000-000000000010";

const DEV_PASSWORDS = {
  admin: getSeedValue("SEED_ADMIN_PASSWORD", "Admin@1234"),
  staff: getSeedValue("SEED_STAFF_PASSWORD", "Staff@1234"),
  vendor: getSeedValue("SEED_VENDOR_PASSWORD", "Vendor@1234"),
  platform: getSeedValue("PLATFORM_SA_PASSWORD", "Platform@1234"),
} as const;

const PLATFORM_SA_EMAIL = getSeedValue(
  "PLATFORM_SA_EMAIL",
  "platform@bidmi.local",
);

const departmentCategoriesJson = Object.fromEntries(
  Object.entries(DEPARTMENT_CATEGORIES).map(([key, value]) => [key, [...value]]),
);

const PLAN_SEEDS = [
  {
    id: SEED_PLAN_BASIC_ID,
    code: "BASIC",
    name: "Basic",
    description: "Experience BID MI firsthand with AI-driven procurement features.",
    supportTier: null,
    sortOrder: 0,
    maxVendors: 25,
    maxSuperAdmins: 1,
    maxEmployees: 3,
    storageMb: null,
    publicationStatus: "PUBLIC",
    isDefault: true,
    trialDurationDays: 30,
    salesAssisted: false,
    featureVendorPortal: true,
    featureRfq: true,
    featureBidSubmission: true,
    featureNegotiations: false,
    featureBudget: false,
    featurePurchaseOrders: false,
    featureApprovalWorkflow: false,
    featureAdvancedAnalytics: false,
    featureEmailNotifications: true,
    featureReminders: false,
    featureAuditLogs: false,
    featureRbac: true,
    featureMfa: true,
    featureWhiteLabel: false,
  },
  {
    id: SEED_PLAN_BUSINESS_ID,
    code: "BUSINESS",
    name: "Business",
    description:
      "Designed for growing organizations managing multiple vendors & tenders.",
    supportTier: "48h",
    sortOrder: 1,
    maxVendors: 1000,
    maxSuperAdmins: 3,
    maxEmployees: 10,
    storageMb: 51200,
    featurePurchaseOrders: true,
    featureWhiteLabel: false,
  },
  {
    id: SEED_PLAN_ENTERPRISE_ID,
    code: "ENTERPRISE",
    name: "Enterprise",
    description:
      "Built for enterprises requiring complete procurement automation.",
    supportTier: "8x5",
    sortOrder: 2,
    maxVendors: null,
    maxSuperAdmins: null,
    maxEmployees: null,
    storageMb: null,
    featurePurchaseOrders: true,
    featureWhiteLabel: true,
    salesAssisted: true,
  },
] as const;

// ─── Buyer Users ──────────────────────────────────────────────────────────────
const buyerUsers = [
  {
    email: getSeedValue("SEED_ADMIN_EMAIL", "admin@iravya.ai"),
    name: "Bidmi Admin",
    password: DEV_PASSWORDS.admin,
    phone: "+91-98200-00001",
    buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
    jobTitle: "Procurement Manager",
  },
  {
    email: getSeedValue("SEED_STAFF_EMAIL", "staff@iravya.ai"),
    name: "Bidmi Staff",
    password: DEV_PASSWORDS.staff,
    phone: "+91-98200-00002",
    buyerPermission: BuyerPermission.PROCUREMENT_STAFF,
    jobTitle: "Procurement Officer",
  },
];

// ─── Vendor Companies ─────────────────────────────────────────────────────────
type VendorSeed = {
  vendorCode: string;
  tradingName: string;
  legalName?: string;
  gstNumber?: string;
  panNumber?: string;
  supplyCategories: string[];
  primaryEmail: string;
  primaryContactName?: string;
  primaryPhone?: string;
  city?: string;
  state?: string;
  rating?: number;
  certifications?: string[];
  establishedYear?: number;
  employeeCount?: number;
  annualTurnoverBand?: string;
  status: VendorStatus;
};

const vendorSeeds: VendorSeed[] = [
  {
    vendorCode: "VEN-0001",
    tradingName: "Racca Infotech",
    legalName: "Racca Infotech Pvt Ltd",
    gstNumber: "27AABCR1111A1Z1",
    panNumber: "AABCR1111A",
    supplyCategories: ["IT Services"],
    primaryEmail: "contact@raccainfotech.com",
    primaryContactName: "Racca Admin",
    primaryPhone: "+91-98200-10001",
    city: "Mumbai",
    state: "Maharashtra",
    rating: 4.8,
    certifications: ["ISO 9001", "ISO 27001"],
    establishedYear: 2010,
    employeeCount: 450,
    annualTurnoverBand: "₹10 Cr – ₹50 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0002",
    tradingName: "Iravya",
    legalName: "Iravya Technologies Pvt Ltd",
    gstNumber: "27AABCI2222B1Z2",
    panNumber: "AABCI2222B",
    supplyCategories: ["IT Services"],
    primaryEmail: "contact@iravya.ai",
    primaryContactName: "Iravya Admin",
    primaryPhone: "+91-98200-10002",
    city: "Mumbai",
    state: "Maharashtra",
    rating: 4.9,
    certifications: ["ISO 9001"],
    establishedYear: 2015,
    employeeCount: 120,
    annualTurnoverBand: "₹1 Cr – ₹10 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0003",
    tradingName: "Decorspace",
    legalName: "Decorspace Interiors Pvt Ltd",
    gstNumber: "29AABCD3333C1Z3",
    panNumber: "AABCD3333C",
    supplyCategories: ["Interior Design"],
    primaryEmail: "contact@decorspace.in",
    primaryContactName: "Decorspace Admin",
    primaryPhone: "+91-98200-10003",
    city: "Bengaluru",
    state: "Karnataka",
    rating: 4.5,
    certifications: ["ISO 9001"],
    establishedYear: 2012,
    employeeCount: 85,
    annualTurnoverBand: "₹1 Cr – ₹10 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0004",
    tradingName: "TCS",
    legalName: "Tata Consultancy Services Limited",
    gstNumber: "27AABCT4444D1Z4",
    panNumber: "AABCT4444D",
    supplyCategories: ["IT Services"],
    primaryEmail: "vendor@tcs.com",
    primaryContactName: "TCS Vendor Desk",
    primaryPhone: "+91-98200-10004",
    city: "Mumbai",
    state: "Maharashtra",
    rating: 4.7,
    certifications: ["ISO 27001", "CMMI"],
    establishedYear: 1968,
    employeeCount: 600000,
    annualTurnoverBand: "₹50 Cr+",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0005",
    tradingName: "Tata",
    legalName: "Tata Group",
    gstNumber: "27AABCT5555E1Z5",
    panNumber: "AABCT5555E",
    supplyCategories: ["Manufacturing"],
    primaryEmail: "contact@tata.com",
    primaryContactName: "Tata Procurement",
    primaryPhone: "+91-98200-10005",
    city: "Mumbai",
    state: "Maharashtra",
    rating: 4.6,
    certifications: ["ISO 9001", "BIS"],
    establishedYear: 1868,
    employeeCount: 1000000,
    annualTurnoverBand: "₹50 Cr+",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0006",
    tradingName: "Ri Interior",
    legalName: "Ri Interior Solutions Pvt Ltd",
    gstNumber: "36AABCR6666F1Z6",
    panNumber: "AABCR6666F",
    supplyCategories: ["Interior Design"],
    primaryEmail: "contact@riinterior.in",
    primaryContactName: "Ri Interior Admin",
    primaryPhone: "+91-98200-10006",
    city: "Hyderabad",
    state: "Telangana",
    rating: 4.4,
    certifications: ["ISO 9001"],
    establishedYear: 2016,
    employeeCount: 60,
    annualTurnoverBand: "₹1 Cr – ₹10 Cr",
    status: VendorStatus.ACTIVE,
  },
];

// ─── Vendor Users ─────────────────────────────────────────────────────────────
type VendorUserSeed = {
  email: string;
  name: string;
  jobTitle: string;
  vendorCode: string;
  isAdmin: boolean;
};

const vendorUserSeeds: VendorUserSeed[] = [
  {
    email: getSeedValue("SEED_VENDOR1_EMAIL", "racca@iravya.ai"),
    name: "Racca Vendor Admin",
    jobTitle: "Account Manager",
    vendorCode: "VEN-0001",
    isAdmin: true,
  },
  {
    email: getSeedValue("SEED_VENDOR2_EMAIL", "iravya-vendor@iravya.ai"),
    name: "Iravya Vendor Admin",
    jobTitle: "Sales Lead",
    vendorCode: "VEN-0002",
    isAdmin: true,
  },
  {
    email: getSeedValue("SEED_VENDOR3_EMAIL", "decorspace@iravya.ai"),
    name: "Decorspace Vendor Admin",
    jobTitle: "BD Manager",
    vendorCode: "VEN-0003",
    isAdmin: true,
  },
  {
    email: getSeedValue("SEED_VENDOR4_EMAIL", "tcs@iravya.ai"),
    name: "TCS Vendor Admin",
    jobTitle: "Partner Manager",
    vendorCode: "VEN-0004",
    isAdmin: true,
  },
  {
    email: getSeedValue("SEED_VENDOR5_EMAIL", "tata@iravya.ai"),
    name: "Tata Vendor Admin",
    jobTitle: "Procurement Lead",
    vendorCode: "VEN-0005",
    isAdmin: true,
  },
  {
    email: getSeedValue("SEED_VENDOR6_EMAIL", "riinterior@iravya.ai"),
    name: "Ri Interior Vendor Admin",
    jobTitle: "Sales Director",
    vendorCode: "VEN-0006",
    isAdmin: true,
  },
];

function daysFromNow(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date;
}

function mapDocumentRequirements(requireTechnicalBid: boolean) {
  return defaultDocumentRequirements(requireTechnicalBid).map((req) => ({
    audience: req.audience,
    documentType: req.documentType,
    isRequired: req.isRequired,
    isTechnical: req.isTechnical,
    sortOrder: req.sortOrder,
  }));
}

function buyerPackageAttachments(uploadedById: string) {
  return [
    {
      documentType: "BOQ (Bill of Quantities)",
      displayName: "seed-boq.pdf",
      fileUrl: "/uploads/rfq/seed/boq.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 48_000,
      uploadedById,
    },
    {
      documentType: "Technical Specifications",
      displayName: "seed-specs.pdf",
      fileUrl: "/uploads/rfq/seed/specs.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 72_000,
      uploadedById,
    },
  ];
}

/** Backfill required buyer-package attachments (idempotent — safe on re-seed). */
async function ensureBuyerPackageAttachments(
  organizationId: string,
  rfqCode: string,
  uploadedById: string,
) {
  const rfq = await prisma.rfq.findUnique({
    where: {
      organizationId_rfqCode: { organizationId, rfqCode },
    },
    select: {
      id: true,
      attachments: { select: { documentType: true } },
      documentRequirements: {
        select: { audience: true, documentType: true, isRequired: true },
      },
    },
  });
  if (!rfq) return;

  const requiredTypes = rfq.documentRequirements
    .filter(
      (req) =>
        req.audience === DocumentRequirementAudience.BUYER_PACKAGE &&
        req.isRequired,
    )
    .map((req) => req.documentType);

  const attachedTypes = new Set(rfq.attachments.map((a) => a.documentType));
  const missingTypes = requiredTypes.filter((type) => !attachedTypes.has(type));
  if (!missingTypes.length) return;

  const templates = buyerPackageAttachments(uploadedById);
  const toCreate = missingTypes.map((documentType) => {
    const template = templates.find((t) => t.documentType === documentType);
    if (template) return { ...template, rfqId: rfq.id };
    const slug = documentType.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      rfqId: rfq.id,
      documentType,
      displayName: `seed-${slug}.pdf`,
      fileUrl: "/uploads/rfq/seed/placeholder.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 1024,
      uploadedById,
    };
  });

  await prisma.rfqAttachment.createMany({ data: toCreate });
}

async function seedEntityCounters(
  organizationId: string,
  year: number,
  rfqCount: number,
) {
  const counters = [
    { entityType: "RFQ", lastValue: rfqCount },
    { entityType: "QUO", lastValue: 0 },
    { entityType: "PO", lastValue: 0 },
    { entityType: "VEN", lastValue: vendorSeeds.length },
  ];

  for (const counter of counters) {
    const existing = await prisma.entityCounter.findUnique({
      where: {
        organizationId_entityType_year: {
          organizationId,
          entityType: counter.entityType,
          year,
        },
      },
    });

    if (!existing) {
      await prisma.entityCounter.create({
        data: {
          organizationId,
          entityType: counter.entityType,
          year,
          lastValue: counter.lastValue,
        },
      });
      continue;
    }

    if (existing.lastValue < counter.lastValue) {
      await prisma.entityCounter.update({
        where: {
          organizationId_entityType_year: {
            organizationId,
            entityType: counter.entityType,
            year,
          },
        },
        data: { lastValue: counter.lastValue },
      });
    }
  }
}

async function seedSampleRfqs(
  organizationId: string,
  adminUserId: string,
  vendorIds: string[],
) {
  console.log("\nSeeding sample RFQs (document requirements)...");

  const invitedVendorIds = vendorIds.slice(0, 6);
  const deadline = daysFromNow(14);
  const delivery = daysFromNow(45);
  const now = new Date();

  const standardReqs = mapDocumentRequirements(false);
  const technicalReqs = mapDocumentRequirements(true);

  await prisma.rfq.upsert({
    where: {
      organizationId_rfqCode: {
        organizationId,
        rfqCode: "RFQ-2026-0001",
      },
    },
    update: {},
    create: {
      organizationId,
      rfqCode: "RFQ-2026-0001",
      title: "Office Laptop Refresh — Standard Bidding",
      category: "IT Hardware",
      requestingDept: "IT",
      currency: "INR",
      description:
        "Seed RFQ for standard vendor document checklist (Commercial Proposal + Compliance Certificate).",
      submissionDeadline: deadline,
      expectedDelivery: delivery,
      publishedAt: now,
      status: RfqStatus.OPEN,
      rfqType: RfqType.PRIVATE,
      vendorSelectionMode: VendorSelectionMode.SPECIFIC,
      requireTechnicalBid: false,
      createdById: adminUserId,
      lineItems: {
        create: [
          {
            lineCode: "L1",
            name: "Business Laptop 14-inch",
            quantity: 25,
            uom: "Unit",
            sortPosition: 0,
          },
          {
            lineCode: "L2",
            name: "Docking Station USB-C",
            quantity: 25,
            uom: "Unit",
            sortPosition: 1,
          },
        ],
      },
      attachments: { create: buyerPackageAttachments(adminUserId) },
      documentRequirements: { create: standardReqs },
      invitedVendors: {
        create: invitedVendorIds.map((vendorId) => ({ vendorId })),
      },
      activityFeed: {
        create: {
          eventLabel: "RFQ Created",
          actorName: "Seed",
          occurredAt: now,
        },
      },
    },
  });

  await prisma.rfq.upsert({
    where: {
      organizationId_rfqCode: {
        organizationId,
        rfqCode: "RFQ-2026-0002",
      },
    },
    update: {},
    create: {
      organizationId,
      rfqCode: "RFQ-2026-0002",
      title: "Data Centre UPS — Two-Envelope Technical Bid",
      category: "IT Hardware",
      requestingDept: "Operations",
      currency: "INR",
      description:
        "Seed RFQ with requireTechnicalBid enabled. Technical docs visible to buyer during OPEN; commercial envelope unseals on close.",
      submissionDeadline: deadline,
      expectedDelivery: delivery,
      publishedAt: now,
      status: RfqStatus.OPEN,
      rfqType: RfqType.PRIVATE,
      vendorSelectionMode: VendorSelectionMode.SPECIFIC,
      requireTechnicalBid: true,
      createdById: adminUserId,
      lineItems: {
        create: [
          {
            lineCode: "L1",
            name: "3-Phase UPS 40 kVA",
            quantity: 2,
            uom: "Unit",
            sortPosition: 0,
          },
        ],
      },
      attachments: { create: buyerPackageAttachments(adminUserId) },
      documentRequirements: { create: technicalReqs },
      invitedVendors: {
        create: invitedVendorIds.map((vendorId) => ({ vendorId })),
      },
      activityFeed: {
        create: {
          eventLabel: "RFQ Created",
          actorName: "Seed",
          occurredAt: now,
        },
      },
    },
  });

  await prisma.rfq.upsert({
    where: {
      organizationId_rfqCode: {
        organizationId,
        rfqCode: "RFQ-2026-0003",
      },
    },
    update: {},
    create: {
      organizationId,
      rfqCode: "RFQ-2026-0003",
      title: "Draft RFQ — Office Supplies",
      category: "Office Supplies",
      requestingDept: "Admin",
      currency: "INR",
      description: "Draft RFQ with buyer package documents — ready to publish.",
      submissionDeadline: deadline,
      expectedDelivery: delivery,
      status: RfqStatus.DRAFT,
      rfqType: RfqType.PRIVATE,
      vendorSelectionMode: VendorSelectionMode.SPECIFIC,
      requireTechnicalBid: false,
      createdById: adminUserId,
      lineItems: {
        create: [
          {
            lineCode: "L1",
            name: "A4 Copier Paper (500 sheets)",
            quantity: 100,
            uom: "Box",
            sortPosition: 0,
          },
        ],
      },
      attachments: { create: buyerPackageAttachments(adminUserId) },
      documentRequirements: {
        create: standardReqs.filter(
          (req) => req.audience === DocumentRequirementAudience.BUYER_PACKAGE,
        ),
      },
      invitedVendors: {
        create: invitedVendorIds.slice(0, 1).map((vendorId) => ({ vendorId })),
      },
      activityFeed: {
        create: {
          eventLabel: "RFQ Created",
          actorName: "Seed",
          occurredAt: now,
        },
      },
    },
  });

  console.log("  OK  RFQ-2026-0001 — OPEN (standard vendor docs)");
  console.log("  OK  RFQ-2026-0002 — OPEN (two-envelope / technical bid)");
  console.log("  OK  RFQ-2026-0003 — DRAFT (buyer package complete — publishable)");

  for (const rfqCode of ["RFQ-2026-0001", "RFQ-2026-0002", "RFQ-2026-0003"]) {
    await ensureBuyerPackageAttachments(organizationId, rfqCode, adminUserId);
  }
}

function printLoginSummary() {
  console.log("\n────────────────────────────────────────────────────────");
  console.log("  Bidmi seed login credentials");
  console.log("────────────────────────────────────────────────────────");
  console.log(
    "  Platform SA     ",
    PLATFORM_SA_EMAIL,
    " / ",
    DEV_PASSWORDS.platform,
  );
  console.log("  (platform login — no orgSlug)");
  console.log(
    "  Buyer (Admin)   ",
    buyerUsers[0].email,
    " / ",
    DEV_PASSWORDS.admin,
    "  orgSlug=default",
  );
  console.log(
    "  Buyer (Staff)   ",
    buyerUsers[1].email,
    " / ",
    DEV_PASSWORDS.staff,
    "  orgSlug=default",
  );
  console.log(
    "  Vendor (any)    ",
    vendorUserSeeds[0].email,
    " / ",
    DEV_PASSWORDS.vendor,
    "  orgSlug=default",
  );
  console.log("────────────────────────────────────────────────────────");
  console.log("  Vendors: Racca Infotech, Iravya, Decorspace, TCS, Tata, Ri Interior");
  console.log("  Sample RFQs: RFQ-2026-0001 (open), RFQ-2026-0002 (technical),");
  console.log("               RFQ-2026-0003 (draft — publishable)");
  console.log("────────────────────────────────────────────────────────\n");
}

async function resetSeedData() {
  console.log("Resetting demo procurement data...");

  await prisma.negotiationMessage.deleteMany();
  await prisma.negotiation.deleteMany();
  await prisma.priceRevision.deleteMany();
  await prisma.quotationDocument.deleteMany();
  await prisma.quotationLine.deleteMany();
  await prisma.quotationSnapshot.deleteMany();
  await prisma.quotation.deleteMany();
  await prisma.bidRanking.deleteMany();
  await prisma.biddingTimer.deleteMany();
  await prisma.purchaseOrderDocument.deleteMany();
  await prisma.purchaseOrderLine.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.rfqActivityEvent.deleteMany();
  await prisma.rfqAttachment.deleteMany();
  await prisma.rfqDocumentRequirement.deleteMany();
  await prisma.rfqLineItem.deleteMany();
  await prisma.rfqVendor.deleteMany();
  await prisma.rfq.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.vendorDocument.deleteMany();
  await prisma.vendorAddress.deleteMany();
  await prisma.vendorContact.deleteMany();
  await prisma.vendorMember.deleteMany();
  await prisma.userSession.deleteMany({
    where: { user: { role: UserRole.VENDOR } },
  });
  await prisma.user.deleteMany({ where: { role: UserRole.VENDOR } });
  await prisma.vendor.deleteMany();

  await prisma.user.updateMany({
    where: { buyerPermission: BuyerPermission.VIEWER },
    data: {
      buyerPermission: BuyerPermission.PROCUREMENT_STAFF,
      isActive: false,
    },
  });

  console.log("  OK  Cleared vendors, RFQs, and legacy viewer accounts");
}

async function seedPlans() {
  console.log("Seeding Plans...");
  const byCode: Record<string, string> = {};

  for (const plan of PLAN_SEEDS) {
    const basicFeatures = plan.code === "BASIC" ? {
      featureVendorPortal: plan.featureVendorPortal,
      featureRfq: plan.featureRfq,
      featureBidSubmission: plan.featureBidSubmission,
      featureNegotiations: plan.featureNegotiations,
      featureBudget: plan.featureBudget,
      featureApprovalWorkflow: plan.featureApprovalWorkflow,
      featureAdvancedAnalytics: plan.featureAdvancedAnalytics,
      featureEmailNotifications: plan.featureEmailNotifications,
      featureReminders: plan.featureReminders,
      featureAuditLogs: plan.featureAuditLogs,
      featureRbac: plan.featureRbac,
      featureMfa: plan.featureMfa,
    } : {};
    const row = await prisma.plan.upsert({
      where: { code: plan.code },
      // Existing administrator edits remain authoritative on repeat seed runs.
      update: {},
      create: {
        id: plan.id,
        code: plan.code,
        name: plan.name,
        description: plan.description,
        supportTier: plan.supportTier,
        sortOrder: plan.sortOrder,
        maxVendors: plan.maxVendors,
        maxSuperAdmins: plan.maxSuperAdmins,
        maxEmployees: plan.maxEmployees,
        storageMb: plan.storageMb,
        featurePurchaseOrders: plan.featurePurchaseOrders,
        featureWhiteLabel: plan.featureWhiteLabel,
        ...basicFeatures,
        isActive: true,
        publicationStatus: "PUBLIC",
        isDefault: plan.code === "BASIC",
        trialDurationDays: plan.code === "BASIC" ? 30 : null,
        salesAssisted: plan.code === "ENTERPRISE",
      },
    });
    byCode[plan.code] = row.id;
    console.log(`  OK  Plan ${plan.code} — ${plan.name}`);
  }

  return byCode;
}

async function seedPlanPriceDrafts(plansByCode: Record<string, string>) {
  const drafts = [
    { code: "BASIC", interval: "MONTH", amountMinor: 199_900 },
    { code: "BASIC", interval: "YEAR", amountMinor: 1_999_000 },
    { code: "BUSINESS", interval: "MONTH", amountMinor: 599_900 },
    { code: "BUSINESS", interval: "YEAR", amountMinor: 5_999_000 },
    { code: "ENTERPRISE", interval: "MONTH", amountMinor: 1_499_900 },
    { code: "ENTERPRISE", interval: "YEAR", amountMinor: 14_999_000 },
  ] as const;

  for (const draft of drafts) {
    const planId = plansByCode[draft.code];
    if (!planId) throw new Error(`${draft.code} plan is required before seeding its draft prices`);
    const reusable = await prisma.planPrice.findFirst({
      where: {
        planId,
        interval: draft.interval,
        currency: "INR",
        amountMinor: draft.amountMinor,
        isApproved: false,
        razorpayPlanId: null,
        effectiveFrom: null,
      },
      select: { id: true },
    });
    if (reusable) continue;

    const latest = await prisma.planPrice.findFirst({
      where: { planId, interval: draft.interval },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const version = (latest?.version ?? 0) + 1;
    const id = randomUUID();
    await prisma.planPrice.create({
      data: {
        id,
        planId,
        version,
        interval: draft.interval,
        currency: "INR",
        amountMinor: draft.amountMinor,
        isApproved: false,
        razorpayPlanId: null,
        taxPolicy: { pricingTreatment: "GST_EXCLUDED", approvalStatus: "PENDING" },
        effectiveFrom: null,
        effectiveUntil: null,
      },
    });
    await prisma.auditLog.create({
      data: {
        id: randomUUID(),
        entityType: "PlanPrice",
        entityId: id,
        action: "PLATFORM_BILLING_PRICE_DRAFT_CREATED",
        description: `Seeded draft INR ${draft.interval.toLowerCase()} price for ${draft.code}; not approved for checkout.`,
        changePayload: {
          planCode: draft.code,
          interval: draft.interval,
          currency: "INR",
          amountMinor: draft.amountMinor,
          version,
          approved: false,
          providerPlanLinked: false,
          source: "development seed proposal",
        },
      },
    });
  }
}

async function seedDefaultOrganization(businessPlanId: string) {
  console.log("\nSeeding default Organization...");

  const org = await prisma.organization.upsert({
    where: { slug: DEFAULT_ORG_SLUG },
    update: {
      name: "Iravya Enterprises Ltd",
      companyName: "Iravya Enterprises Ltd",
      planId: businessPlanId,
      status: OrganizationStatus.ACTIVE,
      departments: [...DEPARTMENTS],
      rfqCategories: [...RFQ_CATEGORIES],
      departmentCategories: departmentCategoriesJson,
    },
    create: {
      id: SEED_DEFAULT_ORG_ID,
      slug: DEFAULT_ORG_SLUG,
      name: "Iravya Enterprises Ltd",
      companyName: "Iravya Enterprises Ltd",
      planId: businessPlanId,
      status: OrganizationStatus.ACTIVE,
      departments: [...DEPARTMENTS],
      rfqCategories: [...RFQ_CATEGORIES],
      departmentCategories: departmentCategoriesJson,
    },
  });

  console.log(`  OK  Organization slug=${org.slug} — ${org.companyName}`);
  return org;
}

/** Platform users use a partial unique index on email WHERE organizationId IS NULL. */
async function seedPlatformSuperAdmin() {
  console.log("\nSeeding Platform Super Admin...");

  const email = PLATFORM_SA_EMAIL.toLowerCase().trim();
  const passwordHash = await PasswordService.hash(DEV_PASSWORDS.platform);

  const existing = await prisma.user.findFirst({
    where: {
      email,
      organizationId: null,
      role: UserRole.PLATFORM_SUPER_ADMIN,
    },
  });

  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: {
          name: "Platform Super Admin",
          passwordHash,
          isActive: true,
          organizationId: null,
        },
      })
    : await prisma.user.create({
        data: {
          email,
          name: "Platform Super Admin",
          passwordHash,
          role: UserRole.PLATFORM_SUPER_ADMIN,
          isActive: true,
          organizationId: null,
        },
      });

  console.log(`  OK  ${user.name} — ${user.email} (organizationId=null)`);
  return user;
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  if (
    nodeEnv === "production" &&
    process.env.ALLOW_PRODUCTION_SEED !== "true"
  ) {
    throw new Error(
      "Refusing to seed production database. Set ALLOW_PRODUCTION_SEED=true to proceed.",
    );
  }

  console.log("🌱  Seeding database...\n");

  if (process.env.SEED_RESET === "true") {
    await resetSeedData();
  }

  // ── 1. Plans ────────────────────────────────────────────────────────────────
  const plansByCode = await seedPlans();
  await seedPlanPriceDrafts(plansByCode);
  const businessPlanId = plansByCode.BUSINESS;
  if (!businessPlanId) {
    throw new Error("BUSINESS plan was not seeded");
  }

  // ── 2. Default organization ─────────────────────────────────────────────────
  const org = await seedDefaultOrganization(businessPlanId);
  const organizationId = org.id;

  // ── 3. Platform super admin (no tenant) ─────────────────────────────────────
  await seedPlatformSuperAdmin();

  // ── 4. Buyer Users (org-scoped) ─────────────────────────────────────────────
  console.log("\nSeeding Buyer Users...");

  let adminUserId = "";

  for (const buyer of buyerUsers) {
    const passwordHash = await PasswordService.hash(buyer.password);
    const email = buyer.email.toLowerCase().trim();

    const user = await prisma.user.upsert({
      where: {
        organizationId_email: { organizationId, email },
      },
      update: {
        name: buyer.name,
        buyerPermission: buyer.buyerPermission,
        jobTitle: buyer.jobTitle,
        passwordHash,
        isActive: true,
        organizationId,
      },
      create: {
        email,
        name: buyer.name,
        passwordHash,
        role: UserRole.BUYER,
        buyerPermission: buyer.buyerPermission,
        jobTitle: buyer.jobTitle,
        phone: buyer.phone,
        isActive: true,
        organizationId,
      },
    });

    if (buyer.buyerPermission === BuyerPermission.PROCUREMENT_ADMIN) {
      adminUserId = user.id;
    }

    console.log(`  OK  ${user.name} (${user.buyerPermission}) — ${user.email}`);
  }

  // ── 5. Vendors (org-scoped) ─────────────────────────────────────────────────
  console.log("\nSeeding Vendors...");

  const vendorMap: Record<string, { id: string }> = {};

  for (const v of vendorSeeds) {
    const vendor = await prisma.vendor.upsert({
      where: {
        organizationId_vendorCode: {
          organizationId,
          vendorCode: v.vendorCode,
        },
      },
      update: {
        tradingName: v.tradingName,
        status: v.status,
        primaryEmail: v.primaryEmail,
        organizationId,
      },
      create: {
        organizationId,
        vendorCode: v.vendorCode,
        tradingName: v.tradingName,
        legalName: v.legalName ?? null,
        gstNumber: v.gstNumber ?? null,
        panNumber: v.panNumber ?? null,
        supplyCategories: v.supplyCategories,
        primaryEmail: v.primaryEmail,
        primaryContactName: v.primaryContactName ?? null,
        primaryPhone: v.primaryPhone ?? null,
        city: v.city ?? null,
        state: v.state ?? null,
        rating: v.rating ?? null,
        certifications: v.certifications ?? [],
        establishedYear: v.establishedYear ?? null,
        employeeCount: v.employeeCount ?? null,
        annualTurnoverBand: v.annualTurnoverBand ?? null,
        status: v.status,
      },
    });

    vendorMap[v.vendorCode] = vendor;
    console.log(`  OK  ${v.tradingName} (${v.status}) — ${v.primaryEmail}`);
  }

  // ── 6. Vendor Users (org-scoped) ────────────────────────────────────────────
  console.log("\nSeeding Vendor Users...");

  const vendorPasswordHash = await PasswordService.hash(DEV_PASSWORDS.vendor);

  for (const vu of vendorUserSeeds) {
    const vendorId = vendorMap[vu.vendorCode]?.id;
    if (!vendorId) {
      console.warn(`  ⚠  No vendor found for code ${vu.vendorCode} — skipping ${vu.email}`);
      continue;
    }

    const email = vu.email.toLowerCase().trim();

    const user = await prisma.user.upsert({
      where: {
        organizationId_email: { organizationId, email },
      },
      update: {
        name: vu.name,
        jobTitle: vu.jobTitle,
        passwordHash: vendorPasswordHash,
        isActive: true,
        organizationId,
      },
      create: {
        email,
        name: vu.name,
        passwordHash: vendorPasswordHash,
        role: UserRole.VENDOR,
        jobTitle: vu.jobTitle,
        isActive: true,
        organizationId,
      },
    });

    await prisma.vendorMember.upsert({
      where: { userId: user.id },
      update: { isAdmin: vu.isAdmin, vendorId },
      create: {
        vendorId,
        userId: user.id,
        isAdmin: vu.isAdmin,
      },
    });

    console.log(`  OK  ${user.name} — ${user.email} → ${vu.vendorCode}`);
  }

  // ── 7. Entity counters ────────────────────────────────────────────────────
  console.log("\nSeeding Entity Counters...");
  await seedEntityCounters(organizationId, new Date().getFullYear(), 3);
  console.log("  OK  RFQ/QUO/PO/VEN counters initialized");

  // ── 8. Sample RFQs with document requirements ─────────────────────────────
  const activeVendorIds = [
    "VEN-0001",
    "VEN-0002",
    "VEN-0003",
    "VEN-0004",
    "VEN-0005",
    "VEN-0006",
  ]
    .map((code) => vendorMap[code]?.id)
    .filter(Boolean) as string[];

  if (adminUserId && activeVendorIds.length) {
    await seedSampleRfqs(organizationId, adminUserId, activeVendorIds);
  } else {
    console.warn("\n  ⚠  Skipping sample RFQs — admin user or vendors missing");
  }

  printLoginSummary();
  console.log("✅  Seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
