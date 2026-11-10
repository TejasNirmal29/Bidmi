import crypto from "crypto";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { authRepository } from "@/modules/auth/repository.mts";
import PasswordService from "@/lib/brcypt.mts";
import { issueVendorInviteEmail } from "@/modules/auth/password-reset.mts";
import { assertBuyer, assertVendor, assertBuyerCanWrite, assertAdmin } from "@/modules/shared/lib/guards.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { AUDIT } from "@/constants/main.mts";
import AuditService from "@/utils/audit.service.mts";
import { assertCanAddVendor, withOrgQuotaLock } from "@/lib/planLimits.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { pool, prismaUnscoped } from "@/lib/prisma.mts";
import {
  CreateVendorDto,
  normalizeVendorCategories,
  normalizeIravyaContactPhone,
  type CreateVendorDtoType,
  type UpdateVendorProfileDtoType,
  type VendorInvitationsQueryDtoType,
  type VendorListQueryDtoType,
} from "./dto.mts";
import {
  parseVendorBulkFile,
  buildVendorBulkTemplate,
} from "./bulk.mts";
import {
  computeProfileCompletion,
  maskBankAccount,
  validateGstNumber,
  validateIfscCode,
  validatePanNumber,
} from "@/modules/shared/lib/vendor-profile.mts";

type VendorListRow = Awaited<
  ReturnType<typeof vendorRepository.findDirectoryList>
>["data"][number];

async function withIravyaVendorRegistryLock<T>(work: () => Promise<T>): Promise<T> {
  const connection = await pool.connect();
  const lockKey = 1_147_966_021;
  let locked = false;
  try {
    await connection.query("SELECT pg_advisory_lock($1)", [lockKey]);
    locked = true;
    return await work();
  } finally {
    try {
      if (locked) await connection.query("SELECT pg_advisory_unlock($1)", [lockKey]);
    } finally {
      connection.release();
    }
  }
}

function mapVendorRow(row: VendorListRow) {
  const hasLogin = (row._count?.members ?? 0) > 0;
  const inviteStatus =
    row.status === "INACTIVE"
      ? "Inactive"
      : row.status === "BLACKLISTED"
        ? "Blacklisted"
        : row.status === "ACTIVE"
          ? "Active"
          : hasLogin
            ? "Invited"
            : "Pending Invite";
  const categories = normalizeVendorCategories(row.supplyCategories ?? []);
  const primary = categories[0] ?? "";

  return {
    id: row.id,
    vendorCode: row.vendorCode,
    name: row.tradingName,
    tradingName: row.tradingName,
    legalName: row.legalName,
    category: primary,
    categories,
    supplyCategories: categories,
    contactPerson: row.primaryContactName,
    primaryContactName: row.primaryContactName,
    email: row.primaryEmail,
    primaryEmail: row.primaryEmail,
    secondaryEmail: row.secondaryEmail ?? null,
    phone: row.primaryPhone,
    primaryPhone: row.primaryPhone,
    location: row.city,
    city: row.city,
    website: row.website,
    address: row.addressLine1,
    addressLine1: row.addressLine1,
    bank: row.bankName,
    bankName: row.bankName,
    bankAccountHolder: row.bankAccountHolder ?? null,
    bankAccountNumberMasked: maskBankAccount(row.bankAccountNumber),
    bankIfscCode: row.bankIfscCode ?? null,
    bankBranchName: row.bankBranchName ?? null,
    bankSwiftCode: row.bankSwiftCode ?? null,
    gst: row.gstNumber,
    pan: row.panNumber,
    rating: row.rating ? Number(row.rating) : null,
    cumulativePoValue: row.cumulativePoValue
      ? Number(row.cumulativePoValue)
      : 0,
    totalPoCount: row.totalPoCount,
    totalBusiness: row.cumulativePoValue
      ? Number(row.cumulativePoValue)
      : 0,
    invoices: row.totalPoCount,
    status: row.status,
    inviteStatus,
    hasLogin,
    canSendInvite: row.status === "PENDING",
    canReactivate: row.status === "INACTIVE",
  };
}

function serializeVendorProfile(
  row: NonNullable<Awaited<ReturnType<typeof vendorRepository.findProfileById>>>,
) {
  const completion = computeProfileCompletion(row);
  return {
    id: row.id,
    vendorCode: row.vendorCode,
    tradingName: row.tradingName,
    legalName: row.legalName,
    companyName: row.tradingName,
    status: row.status,
    verificationStatus: row.verificationStatus,
    verifiedAt: row.verifiedAt,
    logoUrl: row.logoUrl,
    bannerUrl: row.bannerUrl,
    description: row.description,
    businessType: row.businessType,
    supplyCategories: row.supplyCategories ?? [],
    industry: row.supplyCategories?.[0] ?? null,
    establishedYear: row.establishedYear,
    employeeCount: row.employeeCount,
    annualTurnoverBand: row.annualTurnoverBand,
    website: row.website,
    corporateEmail: row.corporateEmail ?? row.primaryEmail,
    primaryEmail: row.primaryEmail,
    secondaryEmail: row.secondaryEmail ?? null,
    primaryPhone: row.primaryPhone,
    primaryContactName: row.primaryContactName,
    gstNumber: row.gstNumber,
    panNumber: row.panNumber,
    cinNumber: row.cinNumber,
    msmeNumber: row.msmeNumber,
    taxRegistrationDetails: row.taxRegistrationDetails,
    otherRegistrations: row.otherRegistrations,
    country: row.country,
    bankAccountHolder: row.bankAccountHolder,
    bankName: row.bankName,
    bankAccountNumberMasked: maskBankAccount(row.bankAccountNumber),
    bankIfscCode: row.bankIfscCode,
    bankBranchName: row.bankBranchName,
    bankSwiftCode: row.bankSwiftCode,
    productCategories: row.productCategories ?? [],
    servicesOffered: row.servicesOffered ?? [],
    brands: row.brands ?? [],
    manufacturingCapabilities: row.manufacturingCapabilities,
    deliveryRegions: row.deliveryRegions ?? [],
    certifications: row.certifications ?? [],
    addresses: row.addresses ?? [],
    contacts: row.contacts ?? [],
    documents: (row.documents ?? []).map((d) => ({
      ...d,
      isExpired: d.expiresAt ? new Date(d.expiresAt) < new Date() : false,
    })),
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    profileCompletion: completion,
  };
}

async function sendVendorInviteEmail(input: {
  user: { id: string; email: string; name: string };
  vendor: {
    tradingName: string;
    vendorCode: string;
    organizationId: string;
    isIravyaProcurementOnly: boolean;
  };
  invitedByName?: string;
}) {
  const org = await prismaUnscoped.organization.findUnique({
    where: { id: input.vendor.organizationId },
    select: { name: true, slug: true },
  });
  if (!org) throw new AppError("Organization not found", 404);

  await issueVendorInviteEmail({
    user: input.user,
    organizationName: org.name,
    organizationSlug: org.slug,
    vendorTradingName: input.vendor.tradingName,
    vendorCode: input.vendor.vendorCode,
    isIravyaProcurementOnly: input.vendor.isIravyaProcurementOnly,
    invitedByName: input.invitedByName,
  });
}

async function assertVendorIdentifiersAvailable(
  dto: Pick<CreateVendorDtoType, "email" | "secondaryEmail" | "gst" | "pan">,
  organizationId: string,
  excludeVendorId?: string,
) {
  const emails = [dto.email, dto.secondaryEmail].filter(
    (value): value is string => Boolean(value),
  );
  for (const email of emails) {
    const existingVendor = await vendorRepository.findByEmail(
      email,
      excludeVendorId,
    );
    if (existingVendor) {
      throw new AppError(
        "A vendor with this email already exists in this organization",
        409,
      );
    }
    // Scope to this org — the same email may be a vendor in another tenant.
    const existingUser = await authRepository.findVendorByEmail(
      email,
      organizationId,
    );
    if (existingUser) {
      throw new AppError(
        "A vendor portal login already uses this email in this organization. Pick another contact email, or open the existing vendor and resend invite.",
        409,
      );
    }
    // Buyer emails are allowed as vendor *contact* emails. Portal invite still
    // cannot create a second User with the same (organizationId, email).
  }

  if (dto.gst) {
    const existingGst = await vendorRepository.findByGst(dto.gst, excludeVendorId);
    if (existingGst) {
      throw new AppError("A vendor with this GST already exists", 409);
    }
  }
  if (dto.pan) {
    const existingPan = await vendorRepository.findByPan(dto.pan, excludeVendorId);
    if (existingPan) {
      throw new AppError("A vendor with this PAN already exists", 409);
    }
  }
}

function bulkFailureReason(err: unknown): string {
  if (err instanceof AppError) return err.message;
  if (
    err &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  ) {
    return "A vendor with this email, GST, or PAN already exists";
  }
  if (err instanceof Error) return err.message;
  return "Unable to create vendor";
}

async function assertValidVendorCategories(categories: string[]) {
  const lists = await platformConfigRepository.getRfqLists();
  const byLower = new Map(
    lists.rfqCategories.map((item) => [item.toLowerCase().trim(), item]),
  );
  const resolved: string[] = [];
  for (const category of categories) {
    const canonical = byLower.get(category.trim().toLowerCase());
    if (!canonical) {
      throw new AppError(`Choose a valid category: ${category}`, 400);
    }
    if (!resolved.some((item) => item.toLowerCase() === canonical.toLowerCase())) {
      resolved.push(canonical);
    }
  }
  if (!resolved.length) {
    throw new AppError("Select at least one supply category", 400);
  }
  return resolved;
}

class VendorService {
  async listInvitations(
    params: VendorInvitationsQueryDtoType,
    actor: JWTPayload,
  ) {
    assertVendor(actor);
    return rfqRepository.findVendorInvitations(actor.vendorId!, params);
  }

  async getAwardStatus(actor: JWTPayload) {
    assertVendor(actor);
    return rfqRepository.findAwardedForVendor(actor.vendorId!);
  }

  async getProfile(actor: JWTPayload) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;
    const row = await vendorRepository.findProfileById(vendorId);
    if (!row) throw new AppError("Vendor profile not found", 404);
    return serializeVendorProfile(row);
  }

  async updateProfile(
    dto: UpdateVendorProfileDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;

    if (dto.gstNumber && !validateGstNumber(dto.gstNumber)) {
      throw new AppError("Invalid GST number format", 400);
    }
    if (dto.panNumber && !validatePanNumber(dto.panNumber)) {
      throw new AppError("Invalid PAN number format", 400);
    }
    if (dto.bankIfscCode && !validateIfscCode(dto.bankIfscCode)) {
      throw new AppError("Invalid IFSC code format", 400);
    }

    if (dto.secondaryEmail !== undefined) {
      const normalizedSecondary = dto.secondaryEmail
        ? dto.secondaryEmail.toLowerCase().trim()
        : null;
      dto.secondaryEmail = normalizedSecondary;
      const current = await vendorRepository.findById(vendorId);
      if (
        normalizedSecondary &&
        current?.primaryEmail?.toLowerCase() === normalizedSecondary
      ) {
        throw new AppError(
          "Secondary email must be different from primary email",
          400,
        );
      }
      if (normalizedSecondary) {
        const organizationId = requireOrganizationId(actor.organizationId);
        await assertVendorIdentifiersAvailable(
          { email: normalizedSecondary, secondaryEmail: undefined, gst: "", pan: "" },
          organizationId,
          vendorId,
        );
      }
    }

    const updated = await vendorRepository.updateProfile(vendorId, dto);
    void AuditService.log({
      action: AUDIT.VENDOR_UPDATED,
      entityType: "Vendor",
      entityId: vendorId,
      performedByUserId: actor.sub,
      vendorId,
      description: "Vendor profile updated",
      ipAddress: ip,
    });
    return serializeVendorProfile(updated);
  }

  async list(params: VendorListQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const result = await vendorRepository.findDirectoryList(params);
    return {
      ...result,
      data: result.data.map(mapVendorRow),
    };
  }

  async create(dto: CreateVendorDtoType, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const organizationId = requireOrganizationId(actor.organizationId);
    await assertVendorIdentifiersAvailable(dto, organizationId);
    const categories = await assertValidVendorCategories(
      dto.categories?.length ? dto.categories : [dto.category],
    );
    dto.category = categories[0];
    dto.categories = categories;

    const vendor = await withOrgQuotaLock(organizationId, "vendors", async () => {
      await assertCanAddVendor(organizationId);
      return vendorRepository.create(dto, organizationId);
    });
    void AuditService.log({
      action: AUDIT.VENDOR_CREATED,
      entityType: "Vendor",
      entityId: vendor.id,
      performedByUserId: actor.sub,
      vendorId: vendor.id,
      description: `Vendor profile created: ${vendor.tradingName}`,
      ipAddress: ip,
    });
    return mapVendorRow(vendor);
  }

  async createForPlatform(dto: CreateVendorDtoType, catalogCategoryIds: string[], actor: JWTPayload, ip?: string) {
    return withIravyaVendorRegistryLock(() => this.createForPlatformLocked(dto, catalogCategoryIds, actor, ip));
  }

  async createForPlatformProcurementItem(dto: CreateVendorDtoType, requestId: string, itemId: string, actor: JWTPayload, ip?: string) {
    const item = await prismaUnscoped.iravyaServiceRequestItem.findFirst({
      where: { id: itemId, requestId },
      select: { category: true, request: { select: { industry: true } } },
    });
    if (!item) throw new AppError("Procurement item not found", 404);
    const category = await prismaUnscoped.iravyaProcurementCategory.findFirst({
      where: { name: item.category, isActive: true, catalog: { name: item.request.industry, isActive: true } },
      select: { id: true },
    });
    if (!category) throw new AppError("No active Vendor category mapping exists for this item", 409);
    return this.createForPlatform(dto, [category.id], actor, ip);
  }

  async updateForPlatform(id: string, dto: CreateVendorDtoType, catalogCategoryIds: string[], actor: JWTPayload, ip?: string) {
    if (actor.actorType !== "PLATFORM" || actor.role !== "PLATFORM_SUPER_ADMIN") {
      throw new AppError("Forbidden: platform administrator access required", 403);
    }
    return withIravyaVendorRegistryLock(async () => {
      const existing = await prismaUnscoped.vendor.findFirst({
        where: { id, isIravyaProcurementOnly: true, organization: { isIravyaVendorTenant: true, deletedAt: null } },
        select: { id: true, organizationId: true, primaryEmail: true },
      });
      if (!existing) throw new AppError("Iravya Vendor not found", 404);

      const uniqueCategoryIds = [...new Set(catalogCategoryIds)];
      if (!uniqueCategoryIds.length || uniqueCategoryIds.length !== catalogCategoryIds.length) throw new AppError("Select one or more distinct industry categories", 400);
      const catalogCategories = await prismaUnscoped.iravyaProcurementCategory.findMany({
        where: { id: { in: uniqueCategoryIds }, isActive: true, catalog: { isActive: true } },
        select: { id: true, name: true },
      });
      if (catalogCategories.length !== uniqueCategoryIds.length) throw new AppError("One or more selected industry categories are no longer active", 409);

      const primaryPhone = normalizeIravyaContactPhone(dto.phone);
      const secondaryPhone = dto.secondaryPhone ? normalizeIravyaContactPhone(dto.secondaryPhone) : undefined;
      if (!primaryPhone || (dto.secondaryPhone && !secondaryPhone)) throw new AppError("Enter a valid primary and secondary contact phone number", 400);
      if (Boolean(dto.secondaryContactName) !== Boolean(dto.secondaryEmail)) throw new AppError("Enter both the secondary contact name and email, or leave both blank", 400);
      const nextEmail = dto.email.trim().toLowerCase();
      const secondaryEmail = dto.secondaryEmail?.trim().toLowerCase();
      const registryScope = { isIravyaProcurementOnly: true, organization: { isIravyaVendorTenant: true, deletedAt: null } };
      const emailValues = [nextEmail, secondaryEmail].filter((value): value is string => Boolean(value));
      const emailConflict = await prismaUnscoped.vendor.findFirst({
        where: { ...registryScope, id: { not: id }, OR: emailValues.flatMap((email) => [
          { primaryEmail: { equals: email, mode: "insensitive" as const } },
          { secondaryEmail: { equals: email, mode: "insensitive" as const } },
        ]) }, select: { id: true },
      });
      if (emailConflict) throw new AppError("This contact email is already registered to another Iravya Vendor", 409);
      const identifierConflict = await prismaUnscoped.vendor.findFirst({
        where: { ...registryScope, id: { not: id }, OR: [
          { gstNumber: { equals: dto.gst, mode: "insensitive" } },
          { panNumber: { equals: dto.pan, mode: "insensitive" } },
        ] }, select: { id: true },
      });
      if (identifierConflict) throw new AppError("Another Iravya Vendor already uses this GST or PAN", 409);

      const categories = [...new Set(catalogCategories.map(({ name }) => name))];
      const emailChanged = existing.primaryEmail.toLowerCase() !== nextEmail;
      let primaryUserId: string | undefined;
      try {
        await prismaUnscoped.$transaction(async (tx) => {
          const vendor = await tx.vendor.update({
            where: { id },
            data: {
              tradingName: dto.name.trim(), legalName: dto.legalName.trim(),
              gstNumber: dto.gst.trim().toUpperCase(), panNumber: dto.pan.trim().toUpperCase(),
              supplyCategories: categories, primaryContactName: dto.contactPerson.trim(),
              primaryEmail: nextEmail, secondaryEmail: secondaryEmail ?? null,
              primaryPhone, city: dto.location.trim(), addressLine1: dto.address.trim(), addressLine2: null,
            },
            select: { id: true, organizationId: true },
          });
          const members = await tx.vendorMember.findMany({ where: { vendorId: id }, select: { userId: true, user: { select: { email: true } } } });
          const primaryMember = members.find(({ user }) => user.email.toLowerCase() === existing.primaryEmail.toLowerCase()) ?? members[0];
          if (primaryMember) {
            primaryUserId = primaryMember.userId;
            await tx.user.update({
              where: { id: primaryMember.userId },
              data: {
                name: dto.contactPerson.trim(), email: nextEmail, phone: primaryPhone,
                ...(emailChanged ? { tokenVersion: { increment: 1 } } : {}),
              },
            });
            if (emailChanged) await tx.userSession.deleteMany({ where: { userId: primaryMember.userId } });
          }
          await tx.vendorContact.deleteMany({ where: { vendorId: id, isPrimary: false } });
          if (dto.secondaryContactName && secondaryEmail) {
            await tx.vendorContact.create({ data: {
              vendorId: id, role: "OPERATIONS", name: dto.secondaryContactName.trim(), designation: "Secondary Contact",
              email: secondaryEmail, phone: secondaryPhone ?? null, isPrimary: false,
            } });
          }
          await tx.iravyaVendorCategory.deleteMany({ where: { vendorId: id } });
          await tx.iravyaVendorCategory.createMany({ data: uniqueCategoryIds.map((categoryId) => ({ vendorId: id, categoryId })) });
          await tx.organization.update({
            where: { id: vendor.organizationId },
            data: { name: `${dto.name.trim()} · Iravya Supplier`, companyName: dto.name.trim(), rfqCategories: categories, departmentCategories: { Procurement: categories } },
          });
        });
      } catch (error) {
        if ((error as { code?: string })?.code === "P2002") throw new AppError("This email, GSTIN, or PAN is already in use", 409);
        throw error;
      }
      if (emailChanged && primaryUserId) {
        const { invalidateTokenVersionCache } = await import("@/lib/auth-token.mts");
        invalidateTokenVersionCache(primaryUserId);
      }
      void AuditService.log({
        action: AUDIT.VENDOR_UPDATED, entityType: "Vendor", entityId: id, organizationId: existing.organizationId,
        performedByUserId: actor.sub, vendorId: id, description: `Platform administrator updated Iravya Vendor ${dto.name.trim()}`, ipAddress: ip,
      });
      return id;
    });
  }

  async setPlatformIravyaVendorStatus(id: string, status: "ACTIVE" | "INACTIVE", actor: JWTPayload, ip?: string) {
    if (actor.actorType !== "PLATFORM" || actor.role !== "PLATFORM_SUPER_ADMIN") {
      throw new AppError("Forbidden: platform administrator access required", 403);
    }
    const vendor = await prismaUnscoped.vendor.findFirst({
      where: { id, isIravyaProcurementOnly: true, organization: { isIravyaVendorTenant: true, deletedAt: null } },
      select: { id: true, tradingName: true, status: true, members: { select: { userId: true } } },
    });
    if (!vendor) throw new AppError("Iravya Vendor not found", 404);
    if (vendor.status === "BLACKLISTED") throw new AppError("Blacklisted Vendors cannot be activated from this screen", 409);
    if (vendor.status !== status) {
      await prismaUnscoped.$transaction(async (tx) => {
        await tx.vendor.update({ where: { id }, data: { status } });
        if (vendor.members.length) {
          await tx.user.updateMany({ where: { id: { in: vendor.members.map(({ userId }) => userId) } }, data: { isActive: status === "ACTIVE", tokenVersion: { increment: 1 } } });
          await tx.userSession.deleteMany({ where: { userId: { in: vendor.members.map(({ userId }) => userId) } } });
        }
      });
      if (vendor.members.length) {
        const { invalidateTokenVersionCache } = await import("@/lib/auth-token.mts");
        for (const { userId } of vendor.members) invalidateTokenVersionCache(userId);
      }
      void AuditService.log({
        action: status === "ACTIVE" ? AUDIT.VENDOR_ACTIVATED : AUDIT.VENDOR_DEACTIVATED,
        entityType: "Vendor", entityId: id, performedByUserId: actor.sub, vendorId: id,
        description: `Platform administrator set Iravya Vendor ${vendor.tradingName} to ${status}`, ipAddress: ip,
      });
    }
    return { id, status };
  }

  private async createForPlatformLocked(dto: CreateVendorDtoType, catalogCategoryIds: string[], actor: JWTPayload, ip?: string) {
    if (actor.actorType !== "PLATFORM" || actor.role !== "PLATFORM_SUPER_ADMIN") {
      throw new AppError("Forbidden: platform administrator access required", 403);
    }
    const uniqueCategoryIds = [...new Set(catalogCategoryIds)];
    if (!uniqueCategoryIds.length || uniqueCategoryIds.length !== catalogCategoryIds.length) throw new AppError("Select one or more distinct industry categories", 400);
    const catalogCategories = await prismaUnscoped.iravyaProcurementCategory.findMany({
      where: { id: { in: uniqueCategoryIds }, isActive: true, catalog: { isActive: true } },
      select: { id: true, name: true },
    });
    if (catalogCategories.length !== uniqueCategoryIds.length) throw new AppError("One or more selected industry categories are no longer active", 409);
    const categories = [...new Set(catalogCategories.map((category) => category.name))];
    const primaryPhone = normalizeIravyaContactPhone(dto.phone);
    const secondaryPhone = dto.secondaryPhone ? normalizeIravyaContactPhone(dto.secondaryPhone) : undefined;
    if (!primaryPhone || (dto.secondaryPhone && !secondaryPhone)) throw new AppError("Enter a valid primary and secondary contact phone number", 400);
    dto.phone = primaryPhone;
    dto.secondaryPhone = secondaryPhone ?? undefined;
    if (Boolean(dto.secondaryContactName) !== Boolean(dto.secondaryEmail)) throw new AppError("Enter both the secondary contact name and email, or leave both blank", 400);
    const registryScope = { isIravyaProcurementOnly: true, organization: { isIravyaVendorTenant: true, deletedAt: null } };
    const emailChecks = [dto.email, dto.secondaryEmail].filter((value): value is string => Boolean(value));
    const emailConflict = emailChecks.length
      ? await prismaUnscoped.vendor.findFirst({
          where: { ...registryScope, OR: emailChecks.flatMap((email) => [
            { primaryEmail: { equals: email, mode: "insensitive" as const } },
            { secondaryEmail: { equals: email, mode: "insensitive" as const } },
          ]) },
          select: { id: true },
        })
      : null;
    if (emailConflict) throw new AppError("This contact email is already registered to an Iravya Vendor", 409);
    const identifierConflict = await prismaUnscoped.vendor.findFirst({
      where: { ...registryScope, OR: [
        { gstNumber: { equals: dto.gst, mode: "insensitive" } },
        { panNumber: { equals: dto.pan, mode: "insensitive" } },
      ] },
      select: { id: true },
    });
    if (identifierConflict) throw new AppError("A vendor with this GST or PAN is already registered for Iravya Procurement", 409);
    const plan = await prismaUnscoped.plan.findUnique({ where: { code: "IRAVYA_VENDOR_PORTAL" } });
    if (!plan?.isInternal || !plan.isActive) throw new AppError("Iravya supplier portal plan is not configured", 503);
    const baseSlug = dto.name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "supplier";
    const organization = await prismaUnscoped.organization.create({
      data: {
        name: `${dto.name} · Iravya Supplier`,
        slug: `iravya-supplier-${baseSlug}-${crypto.randomUUID().slice(0, 8)}`,
        companyName: dto.name,
        planId: plan.id,
        rfqCategories: categories,
        departments: ["Procurement"],
        departmentCategories: { Procurement: categories },
        isIravyaVendorTenant: true,
      },
      select: { id: true, name: true },
    });
    let vendor;
    try {
      vendor = await runWithOrganization(organization.id, async () => {
        await assertVendorIdentifiersAvailable(dto, organization.id);
        dto.category = categories[0];
        dto.categories = categories;
        const createdVendor = await vendorRepository.create(dto, organization.id, true);
        await prismaUnscoped.iravyaVendorCategory.createMany({ data: uniqueCategoryIds.map((categoryId) => ({ vendorId: createdVendor.id, categoryId })) });
        return createdVendor;
      });
    } catch (error) {
      await prismaUnscoped.organization.delete({ where: { id: organization.id } }).catch(() => undefined);
      throw error;
    }
    void AuditService.log({
      action: AUDIT.VENDOR_CREATED,
      entityType: "Vendor",
      entityId: vendor.id,
      organizationId: organization.id,
      performedByUserId: actor.sub,
      vendorId: vendor.id,
      description: `Platform administrator registered Iravya-only supplier ${vendor.tradingName}`,
      ipAddress: ip,
    });
    return mapVendorRow(vendor);
  }

  async getById(id: string, actor: JWTPayload) {
    assertBuyer(actor);
    const vendor = await vendorRepository.findById(id);
    if (!vendor) throw new AppError("Vendor not found", 404);
    return mapVendorRow(vendor);
  }

  async update(id: string, dto: CreateVendorDtoType, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const existing = await vendorRepository.findById(id);
    if (!existing) throw new AppError("Vendor not found", 404);
    if (existing.status === "INACTIVE") {
      throw new AppError("Inactive vendors cannot be edited", 400);
    }

    await assertVendorIdentifiersAvailable(
      dto,
      requireOrganizationId(actor.organizationId),
      id,
    );
    const categories = await assertValidVendorCategories(
      dto.categories?.length ? dto.categories : [dto.category],
    );
    dto.category = categories[0];
    dto.categories = categories;

    const vendor = await vendorRepository.updateDirectory(id, dto);
    if (!vendor) throw new AppError("Vendor not found", 404);

    void AuditService.log({
      action: AUDIT.VENDOR_UPDATED,
      entityType: "Vendor",
      entityId: vendor.id,
      performedByUserId: actor.sub,
      vendorId: vendor.id,
      description: `Vendor profile updated: ${vendor.tradingName}`,
      ipAddress: ip,
    });
    return mapVendorRow(vendor);
  }

  async bulkTemplate(actor: JWTPayload) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    const lists = await platformConfigRepository.getRfqLists();
    return buildVendorBulkTemplate(lists.rfqCategories);
  }

  async bulkCreate(
    file: { buffer: Buffer; originalname: string },
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);

    const parsedRows = await parseVendorBulkFile(file);
    const results: Array<{
      row: number;
      name: string;
      email: string;
      status: "created" | "failed";
      reason?: string;
      vendorId?: string;
    }> = [];

    for (const item of parsedRows) {
      const parsed = CreateVendorDto.safeParse(item.data);
      if (!parsed.success) {
        const reason = parsed.error.issues
          .map((issue) =>
            issue.path.length
              ? `${issue.path.join(".")}: ${issue.message}`
              : issue.message,
          )
          .join("; ");
        results.push({
          row: item.row,
          name: item.data.name || "",
          email: item.data.email || "",
          status: "failed",
          reason: reason || "Invalid row",
        });
        continue;
      }

      try {
        const vendor = await this.create(parsed.data, actor, ip);
        results.push({
          row: item.row,
          name: vendor.name,
          email: vendor.email,
          status: "created",
          vendorId: vendor.id,
        });
      } catch (err) {
        results.push({
          row: item.row,
          name: parsed.data.name,
          email: parsed.data.email,
          status: "failed",
          reason: bulkFailureReason(err),
        });
      }
    }

    const created = results.filter((row) => row.status === "created").length;
    const failed = results.filter((row) => row.status === "failed").length;
    return { created, failed, total: results.length, results };
  }

  async sendLoginInvite(vendorId: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);

    const vendor = await vendorRepository.findById(vendorId);
    if (!vendor) throw new AppError("Vendor not found", 404);
    if (vendor.status === "ACTIVE") {
      throw new AppError("Vendor is already active", 400);
    }
    if (vendor.status === "BLACKLISTED") {
      throw new AppError("Blacklisted vendors cannot be invited to the portal", 400);
    }
    if (vendor.status === "INACTIVE") {
      throw new AppError(
        "Reactivate this vendor first, then send a login invite",
        400,
      );
    }
    if (vendor.status !== "PENDING") {
      throw new AppError("Only pending vendors can receive a login invite", 400);
    }

    const hasMember = await vendorRepository.hasMember(vendorId);
    if (hasMember) {
      const existingUser = await authRepository.findVendorByEmail(
        vendor.primaryEmail,
        requireOrganizationId(actor.organizationId),
      );
      if (!existingUser) {
        throw new AppError("Vendor login account not found", 404);
      }

      await sendVendorInviteEmail({
        user: existingUser,
        vendor: {
          tradingName: vendor.tradingName,
          vendorCode: vendor.vendorCode,
          organizationId: vendor.organizationId,
          isIravyaProcurementOnly: vendor.isIravyaProcurementOnly,
        },
        invitedByName: actor.name,
      });
      void AuditService.log({
        action: AUDIT.VENDOR_INVITED,
        entityType: "Vendor",
        entityId: vendorId,
        performedByUserId: actor.sub,
        vendorId,
        description: `Login invite resent to ${vendor.primaryEmail}`,
        ipAddress: ip,
      });

      const updated = await vendorRepository.findById(vendorId);
      if (!updated) throw new AppError("Vendor not found", 404);
      return mapVendorRow(updated);
    }

    const organizationId = requireOrganizationId(actor.organizationId);
    const existingUser = await authRepository.findVendorByEmail(
      vendor.primaryEmail,
      organizationId,
    );
    if (existingUser) {
      throw new AppError(
        "A vendor portal login already uses this email in this organization. Open that vendor to resend invite, or change this vendor’s contact email.",
        409,
      );
    }

    const buyerWithEmail = await authRepository.findBuyerByEmail(
      vendor.primaryEmail,
      organizationId,
    );
    if (buyerWithEmail) {
      throw new AppError(
        "This email belongs to a buyer account, so it cannot be used for vendor portal login. Change the vendor contact email, then send the invite.",
        400,
      );
    }

    const placeholderHash = await PasswordService.hash(
      crypto.randomBytes(32).toString("hex"),
    );

    const user = await authRepository.createVendorUser({
      email: vendor.primaryEmail,
      name: vendor.primaryContactName || vendor.tradingName,
      passwordHash: placeholderHash,
      vendorId,
      isAdmin: true,
    });

    await sendVendorInviteEmail({
      user,
      vendor: {
        tradingName: vendor.tradingName,
        vendorCode: vendor.vendorCode,
        organizationId: vendor.organizationId,
        isIravyaProcurementOnly: vendor.isIravyaProcurementOnly,
      },
      invitedByName: actor.name,
    });
    void AuditService.log({
      action: AUDIT.VENDOR_INVITED,
      entityType: "Vendor",
      entityId: vendorId,
      performedByUserId: actor.sub,
      vendorId,
      description: `Login invite sent to ${vendor.primaryEmail}`,
      ipAddress: ip,
    });

    const updated = await vendorRepository.findById(vendorId);
    if (!updated) throw new AppError("Vendor not found", 404);
    return mapVendorRow(updated);
  }

  async sendIravyaVendorInvite(vendorId: string, actor: JWTPayload, ip?: string) {
    if (actor.actorType !== "PLATFORM" || actor.role !== "PLATFORM_SUPER_ADMIN") {
      throw new AppError("Forbidden: platform administrator access required", 403);
    }
    const vendor = await prismaUnscoped.vendor.findFirst({ where: { id: vendorId, isIravyaProcurementOnly: true } });
    if (!vendor?.isIravyaProcurementOnly || !vendor.organizationId) {
      throw new AppError("Iravya supplier not found", 404);
    }
    const delegatedActor: JWTPayload = {
      ...actor,
      actorType: "BUYER",
      organizationId: vendor.organizationId,
      buyerPermission: "PROCUREMENT_ADMIN",
    };
    return runWithOrganization(vendor.organizationId, () => this.sendLoginInvite(vendorId, delegatedActor, ip));
  }

  async deactivate(vendorId: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    assertAdmin(actor);

    const vendor = await vendorRepository.findById(vendorId);
    if (!vendor) throw new AppError("Vendor not found", 404);
    if (vendor.status === "INACTIVE") {
      throw new AppError("Vendor is already inactive", 400);
    }

    const { vendor: updated, memberUserIds } =
      await vendorRepository.deactivate(vendorId);

    const { invalidateTokenVersionCache } = await import(
      "@/lib/auth-token.mts"
    );
    for (const userId of memberUserIds) {
      invalidateTokenVersionCache(userId);
    }

    void AuditService.log({
      action: AUDIT.VENDOR_DEACTIVATED,
      entityType: "Vendor",
      entityId: vendorId,
      performedByUserId: actor.sub,
      vendorId,
      description: `Vendor deactivated: ${vendor.tradingName}`,
      ipAddress: ip,
    });

    return mapVendorRow(updated);
  }

  async reactivate(vendorId: string, actor: JWTPayload, ip?: string) {
    assertBuyer(actor);
    assertBuyerCanWrite(actor);
    assertAdmin(actor);

    const vendor = await vendorRepository.findById(vendorId);
    if (!vendor) throw new AppError("Vendor not found", 404);
    if (vendor.status !== "INACTIVE") {
      throw new AppError("Only inactive vendors can be reactivated", 400);
    }

    const { vendor: updated, memberUserIds } =
      await vendorRepository.reactivate(vendorId);

    const { invalidateTokenVersionCache } = await import(
      "@/lib/auth-token.mts"
    );
    for (const userId of memberUserIds) {
      invalidateTokenVersionCache(userId);
    }

    void AuditService.log({
      action: AUDIT.VENDOR_ACTIVATED,
      entityType: "Vendor",
      entityId: vendorId,
      performedByUserId: actor.sub,
      vendorId,
      description: `Vendor reactivated: ${vendor.tradingName}`,
      ipAddress: ip,
    });

    return mapVendorRow(updated);
  }
}

export const vendorService = new VendorService();
export const vendorDashboardService = vendorService;
export const vendorDirectoryService = vendorService;
