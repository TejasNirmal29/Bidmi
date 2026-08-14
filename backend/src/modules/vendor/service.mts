import crypto from "crypto";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { authRepository } from "@/modules/auth/repository.mts";
import PasswordService from "@/lib/brcypt.mts";
import MailService from "@/utils/mailer.mts";
import JWTService from "@/lib/jwt.mts";
import { assertBuyer, assertVendor, assertBuyerCanWrite, assertAdmin } from "@/modules/shared/lib/guards.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { AUDIT } from "@/constants/main.mts";
import AuditService from "@/utils/audit.service.mts";
import {
  CreateVendorDto,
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

function mapVendorRow(row: VendorListRow) {
  const hasLogin = (row._count?.members ?? 0) > 0;
  const inviteStatus =
    row.status === "ACTIVE"
      ? "Active"
      : hasLogin
        ? "Invited"
        : "Pending Invite";

  return {
    id: row.id,
    vendorCode: row.vendorCode,
    name: row.tradingName,
    tradingName: row.tradingName,
    legalName: row.legalName,
    category: row.supplyCategory,
    supplyCategory: row.supplyCategory,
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
    canSendInvite: row.status !== "ACTIVE",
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
    supplyCategory: row.supplyCategory,
    industry: row.supplyCategory,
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
    bankAccountNumber: row.bankAccountNumber,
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

async function sendVendorInviteEmail(user: {
  id: string;
  email: string;
  name: string;
}) {
  const token = JWTService.signPasswordResetToken({
    userId: user.id,
    email: user.email,
    actorType: "VENDOR",
  });
  const frontendUrl = (
    process.env.FRONTEND_URL ?? "http://localhost:5173"
  ).replace(/\/$/, "");
  const resetUrl = `${frontendUrl}/auth/reset-password?token=${encodeURIComponent(token)}`;

  await MailService.sendPasswordResetEmail({
    to: user.email,
    name: user.name,
    resetUrl,
    expiresInMinutes: Math.floor(JWTService.resetTokenExpirySeconds / 60),
  });
}

async function assertVendorIdentifiersAvailable(
  dto: Pick<CreateVendorDtoType, "email" | "secondaryEmail" | "gst" | "pan">,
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
      throw new AppError("A vendor with this email already exists", 409);
    }
    const existingUser = await authRepository.findVendorByEmail(email);
    if (existingUser) {
      throw new AppError("A vendor user with this email already exists", 409);
    }
    const buyerWithEmail = await authRepository.findBuyerByEmail(email);
    if (buyerWithEmail) {
      throw new AppError(
        "This email is already used by a buyer account. Use a different vendor contact email.",
        400,
      );
    }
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

async function assertValidVendorCategory(category: string) {
  const lists = await platformConfigRepository.getRfqLists();
  const match = lists.rfqCategories.some(
    (item) => item.toLowerCase() === category.trim().toLowerCase(),
  );
  if (!match) {
    throw new AppError("Choose a valid category", 400);
  }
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
        await assertVendorIdentifiersAvailable(
          { email: normalizedSecondary, gst: "", pan: "" },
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
    await assertVendorIdentifiersAvailable(dto);
    await assertValidVendorCategory(dto.category);

    const vendor = await vendorRepository.create(dto);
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

    await assertVendorIdentifiersAvailable(dto, id);
    await assertValidVendorCategory(dto.category);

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

    const hasMember = await vendorRepository.hasMember(vendorId);
    if (hasMember) {
      const existingUser = await authRepository.findVendorByEmail(
        vendor.primaryEmail,
      );
      if (!existingUser) {
        throw new AppError("Vendor login account not found", 404);
      }

      await sendVendorInviteEmail(existingUser);
      void AuditService.log({
        action: AUDIT.VENDOR_INVITED,
        entityType: "Vendor",
        entityId: vendorId,
        performedByUserId: actor.sub,
        vendorId,
        description: `Login invite resent to ${vendor.primaryEmail}`,
      });

      const updated = await vendorRepository.findById(vendorId);
      if (!updated) throw new AppError("Vendor not found", 404);
      return mapVendorRow(updated);
    }

    const existingUser = await authRepository.findVendorByEmail(
      vendor.primaryEmail,
    );
    if (existingUser) {
      throw new AppError("A user with this email already exists", 409);
    }

    const buyerWithEmail = await authRepository.findBuyerByEmail(
      vendor.primaryEmail,
    );
    if (buyerWithEmail) {
      throw new AppError(
        "This email is already used by a buyer account. Use a different vendor contact email for portal login.",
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

    await sendVendorInviteEmail(user);
    void AuditService.log({
      action: AUDIT.VENDOR_INVITED,
      entityType: "Vendor",
      entityId: vendorId,
      performedByUserId: actor.sub,
      vendorId,
      description: `Login invite sent to ${vendor.primaryEmail}`,
    });

    const updated = await vendorRepository.findById(vendorId);
    if (!updated) throw new AppError("Vendor not found", 404);
    return mapVendorRow(updated);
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
}

export const vendorService = new VendorService();
export const vendorDashboardService = vendorService;
export const vendorDirectoryService = vendorService;
