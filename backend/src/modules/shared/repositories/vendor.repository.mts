import { prisma } from "@/lib/prisma.mts";
import { generateEntityCode } from "@/utils/entityCode.mts";
import {
  VENDOR_LIST_SELECT,
  VENDOR_PICKER_SELECT,
  VENDOR_PROFILE_SELECT,
  VENDOR_SUMMARY_SELECT,
} from "@/modules/shared/prisma/selects.mts";
import { normalizeBankAccountNumber } from "@/modules/shared/lib/vendor-profile.mts";
import type {
  CreateVendorDtoType,
  UpdateVendorProfileDtoType,
  VendorListQueryDtoType,
} from "@/modules/vendor/dto.mts";

/** Vendor columns that cannot be set to null in Prisma. */
const NON_NULLABLE_VENDOR_FIELDS = new Set(["tradingName"]);

function sanitizeVendorScalarUpdate(
  fields: Omit<
    UpdateVendorProfileDtoType,
    "addresses" | "contacts" | "logoUrl" | "bannerUrl"
  >,
) {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (value === null && NON_NULLABLE_VENDOR_FIELDS.has(key)) continue;
    // Masked bank field: empty string must not wipe an existing account number.
    if (key === "bankAccountNumber") {
      if (typeof value === "string" && !value.trim()) continue;
      if (value === null) continue;
      data[key] = normalizeBankAccountNumber(String(value));
      continue;
    }
    if (key === "bankIfscCode" && typeof value === "string") {
      data[key] = value.trim().toUpperCase() || null;
      continue;
    }
    if (key === "bankSwiftCode" && typeof value === "string") {
      data[key] = value.trim().toUpperCase() || null;
      continue;
    }
    data[key] = value;
  }
  return data;
}

export const vendorRepository = {
  async findActiveById(id: string) {
    return prisma.vendor.findFirst({
      where: { id, status: "ACTIVE" },
      select: VENDOR_SUMMARY_SELECT,
    });
  },

  async findById(id: string) {
    return prisma.vendor.findUnique({
      where: { id },
      select: VENDOR_LIST_SELECT,
    });
  },

  async findByEmail(email: string, excludeId?: string) {
    const normalized = email.toLowerCase().trim();
    return prisma.vendor.findFirst({
      where: {
        OR: [{ primaryEmail: normalized }, { secondaryEmail: normalized }],
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
  },

  async findByGst(gst: string, excludeId?: string) {
    return prisma.vendor.findFirst({
      where: {
        gstNumber: { equals: gst.trim(), mode: "insensitive" },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
  },

  async findByPan(pan: string, excludeId?: string) {
    return prisma.vendor.findFirst({
      where: {
        panNumber: { equals: pan.trim(), mode: "insensitive" },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
  },

  async create(data: CreateVendorDtoType, organizationId: string, isIravyaProcurementOnly = false) {
    const vendorCode = await generateEntityCode("VEN", "VEN", organizationId);
    const bankName = data.bankName?.trim() || data.bank?.trim() || null;
    return prisma.vendor.create({
      data: {
        organizationId,
        vendorCode,
        isIravyaProcurementOnly,
        tradingName: data.name,
        legalName: data.legalName,
        gstNumber: data.gst,
        panNumber: data.pan,
        supplyCategories: data.categories?.length
          ? data.categories
          : [data.category],
        primaryContactName: data.contactPerson,
        primaryEmail: data.email.toLowerCase().trim(),
        secondaryEmail: data.secondaryEmail
          ? data.secondaryEmail.toLowerCase().trim()
          : null,
        primaryPhone: data.phone,
        ...(data.secondaryContactName
          ? { contacts: { create: {
              role: "OPERATIONS",
              name: data.secondaryContactName,
              designation: "Secondary Contact",
              email: data.secondaryEmail ?? null,
              phone: data.secondaryPhone ?? null,
              isPrimary: false,
            } } }
          : {}),
        bankName,
        bankAccountHolder: data.bankAccountHolder?.trim() || null,
        bankAccountNumber: normalizeBankAccountNumber(data.bankAccountNumber),
        bankIfscCode: data.bankIfscCode?.trim().toUpperCase() || null,
        bankBranchName: data.bankBranchName?.trim() || null,
        bankSwiftCode: data.bankSwiftCode?.trim().toUpperCase() || null,
        website: data.website || null,
        addressLine1: data.address,
        city: data.location,
        status: "PENDING",
      },
      select: VENDOR_LIST_SELECT,
    });
  },

  async updateDirectory(id: string, data: CreateVendorDtoType) {
    const nextEmail = data.email.toLowerCase().trim();
    const bankName = data.bankName?.trim() || data.bank?.trim() || null;
    const categories = data.categories?.length
      ? data.categories
      : [data.category];
    return prisma.$transaction(async (tx) => {
      const existing = await tx.vendor.findUnique({
        where: { id },
        select: { primaryEmail: true, bankAccountNumber: true },
      });
      if (!existing) return null;

      const nextAccount = normalizeBankAccountNumber(data.bankAccountNumber);

      const vendor = await tx.vendor.update({
        where: { id },
        data: {
          tradingName: data.name,
          legalName: data.legalName,
          gstNumber: data.gst,
          panNumber: data.pan,
          supplyCategories: categories,
          primaryContactName: data.contactPerson,
          primaryEmail: nextEmail,
          secondaryEmail: data.secondaryEmail
            ? data.secondaryEmail.toLowerCase().trim()
            : null,
          primaryPhone: data.phone,
          bankName,
          bankAccountHolder: data.bankAccountHolder?.trim() || null,
          // Keep existing account when the form leaves the field blank (masked UX).
          ...(nextAccount ? { bankAccountNumber: nextAccount } : {}),
          bankIfscCode: data.bankIfscCode?.trim().toUpperCase() || null,
          bankBranchName: data.bankBranchName?.trim() || null,
          bankSwiftCode: data.bankSwiftCode?.trim().toUpperCase() || null,
          website: data.website || null,
          addressLine1: data.address,
          city: data.location,
        },
        select: VENDOR_LIST_SELECT,
      });

      if (existing.primaryEmail !== nextEmail || data.contactPerson) {
        const members = await tx.vendorMember.findMany({
          where: { vendorId: id },
          select: { userId: true, user: { select: { email: true } } },
        });
        const match =
          members.find((m) => m.user.email === existing.primaryEmail) ??
          members[0];
        if (match) {
          await tx.user.update({
            where: { id: match.userId },
            data: {
              name: data.contactPerson,
              ...(existing.primaryEmail !== nextEmail ? { email: nextEmail } : {}),
            },
          });
        }
      }

      return vendor;
    });
  },

  async activate(id: string) {
    return prisma.vendor.update({
      where: { id },
      data: { status: "ACTIVE" },
      select: VENDOR_SUMMARY_SELECT,
    });
  },

  async deactivate(id: string) {
    return prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.update({
        where: { id },
        data: { status: "INACTIVE" },
        select: VENDOR_LIST_SELECT,
      });
      const members = await tx.vendorMember.findMany({
        where: { vendorId: id },
        select: { userId: true },
      });
      const memberUserIds = members.map((m) => m.userId);
      if (memberUserIds.length) {
        await tx.user.updateMany({
          where: { id: { in: memberUserIds } },
          data: { isActive: false, tokenVersion: { increment: 1 } },
        });
        await tx.userSession.deleteMany({
          where: { userId: { in: memberUserIds } },
        });
      }
      return { vendor, memberUserIds };
    });
  },

  async reactivate(id: string) {
    return prisma.$transaction(async (tx) => {
      const members = await tx.vendorMember.findMany({
        where: { vendorId: id },
        select: {
          userId: true,
          user: { select: { lastLoginAt: true } },
        },
      });
      const memberUserIds = members.map((m) => m.userId);
      const previouslyUsedPortal = members.some((m) => m.user.lastLoginAt);
      // Restored portal users who already logged in stay Active; otherwise Pending Invite.
      const nextStatus = previouslyUsedPortal ? "ACTIVE" : "PENDING";

      const vendor = await tx.vendor.update({
        where: { id },
        data: { status: nextStatus },
        select: VENDOR_LIST_SELECT,
      });

      if (memberUserIds.length) {
        await tx.user.updateMany({
          where: { id: { in: memberUserIds } },
          data: { isActive: true, tokenVersion: { increment: 1 } },
        });
        await tx.userSession.deleteMany({
          where: { userId: { in: memberUserIds } },
        });
      }
      return { vendor, memberUserIds, nextStatus };
    });
  },

  async hasMember(vendorId: string) {
    const count = await prisma.vendorMember.count({ where: { vendorId } });
    return count > 0;
  },

  async findDirectoryList(params: VendorListQueryDtoType) {
    const { page, limit, search, supplyCategory, status } = params;
    const skip = (page - 1) * limit;

    const statusFilter =
      status === "inactive"
        ? { status: "INACTIVE" as const }
        : status === "all"
          ? {
              status: {
                in: ["PENDING", "ACTIVE", "INACTIVE"] as (
                  | "PENDING"
                  | "ACTIVE"
                  | "INACTIVE"
                )[],
              },
            }
          : {
              status: {
                in: ["PENDING", "ACTIVE"] as ("PENDING" | "ACTIVE")[],
              },
            };

    const where = {
      ...statusFilter,
      AND: [
        ...(supplyCategory
          ? [{ supplyCategories: { has: supplyCategory } }]
          : []),
        ...(search
          ? [
              {
                OR: [
                  {
                    tradingName: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    vendorCode: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                  { supplyCategories: { has: search } },
                  {
                    primaryEmail: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    secondaryEmail: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    };

    const [rows, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        select: VENDOR_LIST_SELECT,
        orderBy: [{ rating: "desc" }, { tradingName: "asc" }],
        skip,
        take: limit,
      }),
      prisma.vendor.count({ where }),
    ]);

    return {
      data: rows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async findPickerList(params: {
    search?: string;
    category?: string;
    page: number;
    limit: number;
  }) {
    const { search, category, page, limit } = params;

    const where = {
      status: "ACTIVE" as const,
      members: { some: {} },
      AND: [
        ...(category ? [{ supplyCategories: { has: category } }] : []),
        ...(search
          ? [
              {
                OR: [
                  {
                    tradingName: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                  {
                    vendorCode: {
                      contains: search,
                      mode: "insensitive" as const,
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    };

    const [data, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        select: VENDOR_PICKER_SELECT,
        orderBy: [{ tradingName: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.vendor.count({ where }),
    ]);
    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async findMemberVendorId(userId: string): Promise<string | null> {
    const member = await prisma.vendorMember.findUnique({
      where: { userId },
      select: { vendorId: true },
    });
    return member?.vendorId ?? null;
  },

  async findProfileById(id: string) {
    return prisma.vendor.findUnique({
      where: { id },
      select: VENDOR_PROFILE_SELECT,
    });
  },

  async updateProfile(id: string, dto: UpdateVendorProfileDtoType) {
    const {
      addresses,
      contacts,
      logoUrl,
      bannerUrl,
      ...scalarFields
    } = dto;

    return prisma.$transaction(async (tx) => {
      if (addresses) {
        await tx.vendorAddress.deleteMany({ where: { vendorId: id } });
        if (addresses.length) {
          await tx.vendorAddress.createMany({
            data: addresses.map((a) => ({
              vendorId: id,
              type: a.type,
              country: a.country ?? "IN",
              state: a.state,
              city: a.city,
              pincode: a.pincode,
              addressLine1: a.addressLine1,
              addressLine2: a.addressLine2,
              isPrimary: a.isPrimary ?? false,
            })),
          });
        }
      }

      if (contacts) {
        await tx.vendorContact.deleteMany({ where: { vendorId: id } });
        if (contacts.length) {
          await tx.vendorContact.createMany({
            data: contacts.map((c) => ({
              vendorId: id,
              role: c.role,
              name: c.name,
              designation: c.designation,
              email: c.email,
              phone: c.phone,
              isPrimary: c.isPrimary ?? false,
            })),
          });
        }
      }

      const headOffice = addresses?.find(
        (a) => a.type === "HEAD_OFFICE" || a.isPrimary,
      );
      const primaryContact = contacts?.find(
        (c) => c.role === "PRIMARY" || c.isPrimary,
      );
      const syncedPrimaryPhone =
        primaryContact?.phone?.trim() ||
        scalarFields.primaryPhone?.trim() ||
        undefined;

      return tx.vendor.update({
        where: { id },
        data: {
          ...sanitizeVendorScalarUpdate(scalarFields),
          ...(logoUrl !== undefined ? { logoUrl } : {}),
          ...(bannerUrl !== undefined ? { bannerUrl } : {}),
          ...(headOffice
            ? {
                addressLine1: headOffice.addressLine1,
                addressLine2: headOffice.addressLine2,
                city: headOffice.city,
                state: headOffice.state,
                pincode: headOffice.pincode,
                country: headOffice.country,
              }
            : {}),
          ...(primaryContact || syncedPrimaryPhone
            ? {
                ...(primaryContact
                  ? { primaryContactName: primaryContact.name }
                  : {}),
                ...(syncedPrimaryPhone
                  ? { primaryPhone: syncedPrimaryPhone }
                  : {}),
              }
            : {}),
        },
        select: VENDOR_PROFILE_SELECT,
      });
    });
  },
};
