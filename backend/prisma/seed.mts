import { PrismaClient, UserRole, BuyerPermission, VendorStatus } from "./generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import PasswordService from "../src/lib/brcypt.mjs";

import dotenv from "dotenv";
const envFile = `.env.${process.env.NODE_ENV || "development"}`;
dotenv.config({ path: envFile });

const getRequiredEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required to run the seed.`);
  return value;
};

const databaseUrl = getRequiredEnv("DATABASE_URL");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

// ─── Buyer Users ──────────────────────────────────────────────────────────────
const buyerUsers = [
  {
    email: getRequiredEnv("SEED_ADMIN_EMAIL"),
    name: "Kavitha Rao",
    password: "Admin@1234",
    phone: "+91-98200-00001",
    buyerPermission: BuyerPermission.PROCUREMENT_ADMIN,
    jobTitle: "Procurement Manager",
  },
  {
    email: getRequiredEnv("SEED_STAFF_EMAIL"),
    name: "Arjun Nair",
    password: "Staff@1234",
    phone: "+91-98200-00002",
    buyerPermission: BuyerPermission.PROCUREMENT_STAFF,
    jobTitle: "Procurement Analyst",
  },
  {
    email: getRequiredEnv("SEED_VIEWER_EMAIL"),
    name: "Priya Menon",
    password: "Viewer@1234",
    phone: null,
    buyerPermission: BuyerPermission.VIEWER,
    jobTitle: "Finance Controller",
  },
];

// ─── Vendor Companies ─────────────────────────────────────────────────────────
type VendorSeed = {
  vendorCode: string;
  tradingName: string;
  legalName?: string;
  gstNumber?: string;
  panNumber?: string;
  supplyCategory: string;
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
    tradingName: "TechSoft Solutions",
    legalName: "TechSoft Solutions Pvt Ltd",
    gstNumber: "27AABCT1111A1Z1",
    panNumber: "AABCT1111A",
    supplyCategory: "IT Hardware",
    primaryEmail: "contact@techsoft.in",
    primaryContactName: "Ravi Mehta",
    primaryPhone: "+91-98200-10001",
    city: "Mumbai",
    state: "Maharashtra",
    rating: 4.7,
    certifications: ["ISO 9001", "CE"],
    establishedYear: 2009,
    employeeCount: 320,
    annualTurnoverBand: "₹10 Cr – ₹50 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0002",
    tradingName: "Infra Systems Ltd",
    legalName: "Infra Systems Limited",
    gstNumber: "27AABCI2222B1Z2",
    panNumber: "AABCI2222B",
    supplyCategory: "IT Services",
    primaryEmail: "contact@infrasys.in",
    primaryContactName: "Amit Desai",
    primaryPhone: "+91-98200-10002",
    city: "Pune",
    state: "Maharashtra",
    rating: 4.5,
    certifications: ["ISO 27001"],
    establishedYear: 2011,
    employeeCount: 180,
    annualTurnoverBand: "₹1 Cr – ₹10 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0003",
    tradingName: "BrightTech Pvt Ltd",
    gstNumber: "29AABCB3333C1Z3",
    panNumber: "AABCB3333C",
    supplyCategory: "IT Hardware",
    primaryEmail: "info@brighttech.in",
    primaryContactName: "Sonal Patil",
    primaryPhone: "+91-98200-10003",
    city: "Bengaluru",
    state: "Karnataka",
    rating: 4.2,
    certifications: ["CE"],
    establishedYear: 2014,
    employeeCount: 95,
    annualTurnoverBand: "₹1 Cr – ₹10 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0004",
    tradingName: "CoreEdge Technologies",
    gstNumber: "36AABCC4444D1Z4",
    panNumber: "AABCC4444D",
    supplyCategory: "IT Hardware",
    primaryEmail: "sales@coreedge.in",
    primaryContactName: "Nikhil Jain",
    primaryPhone: "+91-98200-10004",
    city: "Hyderabad",
    state: "Telangana",
    rating: 4.4,
    certifications: ["ISO 9001", "BIS"],
    establishedYear: 2012,
    employeeCount: 210,
    annualTurnoverBand: "₹10 Cr – ₹50 Cr",
    status: VendorStatus.ACTIVE,
  },
  {
    vendorCode: "VEN-0005",
    tradingName: "SwiftSupply Co",
    supplyCategory: "Office Supplies",
    primaryEmail: "hello@swiftsupply.in",
    primaryContactName: "Pooja Shah",
    city: "Ahmedabad",
    state: "Gujarat",
    status: VendorStatus.PENDING,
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
  { email: "ravi.mehta@techsoft.in",    name: "Ravi Mehta",  jobTitle: "Sales Director",  vendorCode: "VEN-0001", isAdmin: true },
  { email: "amit.desai@infrasys.in",    name: "Amit Desai",  jobTitle: "Account Manager", vendorCode: "VEN-0002", isAdmin: true },
  { email: "sonal.patil@brighttech.in", name: "Sonal Patil", jobTitle: "BD Executive",    vendorCode: "VEN-0003", isAdmin: true },
  { email: "nikhil.jain@coreedge.in",   name: "Nikhil Jain", jobTitle: "VP Sales",        vendorCode: "VEN-0004", isAdmin: true },
];

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log("🌱  Seeding database...\n");

  // ── 1. Buyer Users ──────────────────────────────────────────────────────────
  console.log("Seeding Buyer Users...");

  for (const buyer of buyerUsers) {
    const passwordHash = await PasswordService.hash(buyer.password);

    const user = await prisma.user.upsert({
      where: { email: buyer.email },
      update: {
        name: buyer.name,
        buyerPermission: buyer.buyerPermission,
        jobTitle: buyer.jobTitle,
      },
      create: {
        email: buyer.email,
        name: buyer.name,
        passwordHash,
        role: UserRole.BUYER,
        buyerPermission: buyer.buyerPermission,
        jobTitle: buyer.jobTitle,
        phone: buyer.phone,
        isActive: true,
      },
    });

    console.log(`  OK  ${user.name} (${user.buyerPermission}) — ${user.email} [id: ${user.id}]`);
  }

  // ── 2. Vendors ──────────────────────────────────────────────────────────────
  console.log("\nSeeding Vendors...");

  const vendorMap: Record<string, { id: string }> = {};

  for (const v of vendorSeeds) {
    const vendor = await prisma.vendor.upsert({
      where: { primaryEmail: v.primaryEmail },
      update: {
        tradingName: v.tradingName,
        status: v.status,
      },
      create: {
        vendorCode: v.vendorCode,
        tradingName: v.tradingName,
        legalName: v.legalName ?? null,
        gstNumber: v.gstNumber ?? null,
        panNumber: v.panNumber ?? null,
        supplyCategory: v.supplyCategory,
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
    console.log(`  OK  ${v.tradingName} (${v.status}) — ${v.primaryEmail} [id: ${vendor.id}]`);
  }

  // ── 3. Vendor Users ─────────────────────────────────────────────────────────
  console.log("\nSeeding Vendor Users...");

  const vendorPasswordHash = await PasswordService.hash("Vendor@1234");

  for (const vu of vendorUserSeeds) {
    const vendorId = vendorMap[vu.vendorCode]?.id;
    if (!vendorId) {
      console.warn(`  ⚠  No vendor found for code ${vu.vendorCode} — skipping ${vu.email}`);
      continue;
    }

    const user = await prisma.user.upsert({
      where: { email: vu.email },
      update: {
        name: vu.name,
        jobTitle: vu.jobTitle,
      },
      create: {
        email: vu.email,
        name: vu.name,
        passwordHash: vendorPasswordHash,
        role: UserRole.VENDOR,
        jobTitle: vu.jobTitle,
        isActive: true,
      },
    });

    await prisma.vendorMember.upsert({
      where: { userId: user.id },
      update: { isAdmin: vu.isAdmin },
      create: {
        vendorId,
        userId: user.id,
        isAdmin: vu.isAdmin,
      },
    });

    console.log(`  OK  ${user.name} (${vu.jobTitle}) — ${user.email} → ${vu.vendorCode} [id: ${user.id}]`);
  }

  // ── 4. Platform Config ──────────────────────────────────────────────────────
  console.log("\nSeeding Platform Config...");

  const config = await prisma.platformConfig.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      companyName: "Meridian Enterprises Ltd",
      defaultCurrency: "INR",
      defaultGstPercent: 18,
      rfqCodePrefix: "RFQ",
      poCodePrefix: "PO",
      vendorCodePrefix: "VEN",
      submissionReminderLeadHours: 24,
      allowVendorSelfRegistration: false,
    },
  });

  console.log(`  OK  PlatformConfig [id: ${config.id}] — ${config.companyName}`);

  console.log("\n✅  Seed complete.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });