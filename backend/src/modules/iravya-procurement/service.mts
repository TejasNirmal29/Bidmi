import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { IravyaOfferFinancialModel, IravyaOfferTier, IravyaProcurementTier, IravyaRequestStatus, Prisma, VendorStatus } from "@prisma/client.ts";
import { prisma, prismaUnscoped } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import { generateEntityCode } from "@/utils/entityCode.mts";
import { generatePoCode } from "@/modules/shared/lib/code-generators.mts";
import { assertSafeContent, scanForVirus, UPLOAD_BASE_DIR, VIRUS_SCAN_ENABLED } from "@/middlewares/upload.mts";
import AuditService from "@/utils/audit.service.mts";
import { AUDIT, type AuditAction } from "@/constants/main.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import type { ConfigureSubscriptionDtoType, CreateRequestDtoType, PlatformSaveOffersDtoType, UpdateRequestDtoType, VendorSubmitSourcingQuoteDtoType } from "./validation.mts";
import { effectiveSubscriptionStatus, offerTiersForSubscription } from "./subscriptionSyncPolicy.mts";
import { evaluateItemVendorQuotes as calculateVendorQuoteRanks } from "./vendor-quote-evaluation.mts";
import { hasSelectableBuyerOfferTier } from "./offer-selection-readiness.mts";

const isProduction = process.env.NODE_ENV === "production";
const isSecureRuntime = isProduction || process.env.NODE_ENV === "staging";
const platformVisibleRequestStatuses: IravyaRequestStatus[] = [
  IravyaRequestStatus.APPROVED,
  IravyaRequestStatus.DELIVERY_FAILED,
  IravyaRequestStatus.SENT_TO_RIPL,
  IravyaRequestStatus.RESPONSE_RECEIVED,
  IravyaRequestStatus.OFFER_SELECTED,
  IravyaRequestStatus.IN_PROGRESS,
  IravyaRequestStatus.COMPLETED,
];

function recordRequestEvent(
  action: AuditAction,
  request: { id: string; requestCode: string; organizationId: string },
  actor?: JWTPayload,
  changePayload?: Record<string, unknown>,
) {
  void AuditService.log({
    action,
    entityType: "IravyaServiceRequest",
    entityId: request.id,
    organizationId: request.organizationId,
    performedByUserId: actor?.sub,
    description: request.requestCode,
    changePayload,
  });
}

function isHttpsEndpoint(value: string | undefined) {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const requestInclude = {
  requester: { select: { id: true, name: true, email: true } },
  approver: { select: { id: true, name: true, email: true } },
  items: {
    orderBy: { sortPosition: "asc" as const },
    include: {
      fulfillmentVendor: { select: { id: true, tradingName: true, status: true } },
      tierOffers: {
        orderBy: { tier: "asc" as const },
        include: {
          sourceSourcing: { select: { vendor: { select: { tradingName: true } } } },
          vendor: { select: { id: true, tradingName: true, status: true } },
        },
      },
    },
  },
  attachments: true,
  offers: { orderBy: { tier: "asc" as const } },
};

async function activeSubscription(organizationId: string) {
  // Subscription rows are provisioned only through the protected platform
  // management path. Buyer feature access must never create an implicit trial.
  const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
  const now = new Date();
  if (!subscription || effectiveSubscriptionStatus(subscription, now) !== "ACTIVE") {
    throw new AppError("Iravya Procurement is not active for this organization", 403);
  }
  return subscription;
}

async function assertCatalogSelection(industry: string, items: Array<{ category: string; itemName: string }>, industries: string[], allowArchived = false) {
  if (!industries.includes(industry)) {
    throw new AppError("This industry catalog is not enabled for your subscription", 400);
  }
  const catalog = await prismaUnscoped.iravyaIndustryCatalog.findFirst({ where: { name: industry, isActive: true }, select: { id: true } });
  if (!catalog) throw new AppError("This industry catalog is not active", 400);
  const [itemNames, categoryNames] = [
    [...new Set(items.map(({ itemName }) => itemName))],
    [...new Set(items.map(({ category }) => category))],
  ];
  const catalogItems = await prismaUnscoped.iravyaProcurementItem.findMany({
    where: {
      name: { in: itemNames },
      ...(allowArchived ? {} : { isActive: true }),
      category: {
        name: { in: categoryNames },
        catalogId: catalog.id,
        ...(allowArchived ? {} : { isActive: true }),
      },
    },
    select: { name: true, category: { select: { name: true } } },
  });
  const available = new Set(catalogItems.map(({ name, category }) => `${category.name}\u0000${name}`));
  const missing = items.find((item) => !available.has(`${item.category}\u0000${item.itemName}`));
  if (missing) throw new AppError(`Item is not in the ${industry} catalog category ${missing.category}: ${missing.itemName}`, 400);
}

function assertAttachmentsOwned(attachments: Array<{ fileUrl: string }>, actor: JWTPayload, existingUrls: string[] = []) {
  const existing = new Set(existingUrls);
  for (const attachment of attachments) {
    if (!existing.has(attachment.fileUrl)) assertUploaderOwnedFile(attachment.fileUrl, actor.sub);
  }
}

async function toRequest(id: string, organizationId: string) {
  const [row, subscription] = await Promise.all([
    prisma.iravyaServiceRequest.findFirst({ where: { id, organizationId }, include: requestInclude }),
    prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId }, select: { tier: true, allowVendorNameVisibility: true } }),
  ]);
  if (!row) throw new AppError("Service request not found", 404);
  const eligibleTiers = new Set(offerTiersForSubscription(subscription?.tier ?? IravyaProcurementTier.TRIAL));
  const files = await prisma.iravyaServiceOfferAttachment.findMany({ where: { requestId: id, publishedAt: { not: null } } });
  return withCustomerPricing(row, eligibleTiers, files, subscription?.allowVendorNameVisibility === true);
}

function withCustomerPricing<T extends {
  items: Array<{ quantity: Prisma.Decimal; supplierDescription: string | null; fulfillmentVendorId?: string | null; vendorPurchaseUnitPrice?: Prisma.Decimal | null; vendorPurchaseGstPercent?: Prisma.Decimal | null; vendorPurchaseCurrency?: string | null; fulfillmentVendor?: { tradingName: string } | null; tierOffers: Array<{
    tier: IravyaOfferTier;
    price: Prisma.Decimal;
    sourceSourcingId?: string | null;
    financialModel?: IravyaOfferFinancialModel;
    vendorId?: string | null;
    vendor?: { id: string; tradingName: string; status: VendorStatus } | null;
    gstInclusive?: boolean | null;
    taxRuleId?: string | null;
    showVendorName: boolean;
    sourceSourcing?: { vendor?: { tradingName: string } } | null;
  }> }>;
  offers: Array<{ tier: IravyaOfferTier; showToCustomer: boolean; privateNote: string | null; serviceDetails: string; followUpDetails: string }>;
}>(
  row: T,
  eligibleTiers: Set<IravyaOfferTier>,
  files: Array<{ id: string; tier: IravyaOfferTier; displayName: string; mimeType: string; fileSizeBytes: number; publishedAt: Date | null }>,
  allowVendorNameVisibility: boolean,
) {
  const hasItemPricing = row.items.some((item) => item.tierOffers.length > 0);
  const visibleTierOffers = row.items.map((item) => item.tierOffers.filter((offer) => eligibleTiers.has(offer.tier)
    && offer.financialModel === IravyaOfferFinancialModel.SHARED_UNIT_PRICE
    && Boolean(offer.vendorId)));
  const quoteTiers = [...eligibleTiers].filter((tier) => row.items.length > 0 && visibleTierOffers.every((offers) => offers.some((offer) => offer.tier === tier)));
  const publicItems = row.items.map((item, index) => {
    const tierOffers = visibleTierOffers[index] ?? [];
    const publicOffers = tierOffers.map(({ sourceSourcingId: _privateSource, sourceSourcing, showVendorName: _showVendorName, vendorId: _vendorId, vendor, taxRuleId: _taxRuleId, ...offer }) => ({
      ...offer,
      lineTotal: new Prisma.Decimal(offer.price.toString()).mul(item.quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
      ...(allowVendorNameVisibility && (vendor?.tradingName || item.fulfillmentVendor?.tradingName || sourceSourcing?.vendor?.tradingName)
        ? { vendorName: vendor?.tradingName ?? item.fulfillmentVendor?.tradingName ?? sourceSourcing?.vendor?.tradingName }
        : {}),
    }));
    const { fulfillmentVendorId: _privateVendorId, vendorPurchaseUnitPrice: _privatePurchasePrice, vendorPurchaseGstPercent: _privatePurchaseGst, vendorPurchaseCurrency: _privatePurchaseCurrency, fulfillmentVendor: _privateVendor, ...publicItem } = item;
    return { ...publicItem, supplierDescription: publicOffers.length ? item.supplierDescription : null, tierOffers: publicOffers };
  });
  const tierTotals = Object.fromEntries(quoteTiers.map((tier) => {
    const total = row.items.reduce((sum, item, index) => {
      const offer = visibleTierOffers[index]?.find((candidate) => candidate.tier === tier);
      if (!offer) return sum;
      return sum.plus(new Prisma.Decimal(offer.price.toString()).mul(item.quantity));
    }, new Prisma.Decimal(0));
    return [tier, total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)];
  }));
  return {
    ...row,
    availableOfferTiers: quoteTiers,
    itemPricing: hasItemPricing,
    quoteTiers,
    tierTotals,
    quoteAttachments: files.filter((file) => quoteTiers.includes(file.tier)).map(({ id, tier, displayName, mimeType, fileSizeBytes }) => ({ id, tier, displayName, mimeType, fileSizeBytes })),
    items: publicItems,
    offers: hasItemPricing ? [] : row.offers.filter((offer) => eligibleTiers.has(offer.tier) && offer.showToCustomer).map(({ privateNote: _privateNote, showToCustomer: _showToCustomer, ...offer }) => ({
      ...offer,
      description: [offer.serviceDetails, offer.followUpDetails].filter(Boolean).join("\n\n"),
      attachments: files.filter((file) => file.tier === offer.tier).map(({ id: attachmentId, displayName, mimeType, fileSizeBytes }) => ({ id: attachmentId, displayName, mimeType, fileSizeBytes })),
    })),
  };
}

async function submitRequestWithQuota(id: string, actor: JWTPayload) {
  const organizationId = actor.organizationId!;
  const request = await toRequest(id, organizationId);
  if (request.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") {
    throw new AppError("Only the requester or a procurement admin can submit this request", 403);
  }
  if (request.status !== IravyaRequestStatus.DRAFT && request.status !== IravyaRequestStatus.CHANGES_REQUESTED) {
    throw new AppError("This request cannot be submitted in its current status", 409);
  }
  const subscription = await activeSubscription(organizationId);
  await assertCatalogSelection(request.industry, request.items, subscription.catalogIndustries, true);
  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const submitted = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-request-quota`}))`;
    if (subscription.monthlyRequestLimit != null) {
      const used = await tx.iravyaServiceRequest.count({
        where: { organizationId, id: { not: id }, submittedAt: { gte: periodStart }, status: { not: IravyaRequestStatus.DRAFT } },
      });
      if (used >= subscription.monthlyRequestLimit) throw new AppError("Monthly Iravya request allowance reached", 403);
    }
    const changed = await tx.iravyaServiceRequest.updateMany({
      where: { id, organizationId, status: request.status },
      data: { status: IravyaRequestStatus.PENDING_APPROVAL, submittedAt: new Date(), reviewNote: null },
    });
    if (changed.count !== 1) throw new AppError("This request changed before it could be submitted", 409);
    return tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });
  });
  recordRequestEvent(AUDIT.IRAVYA_REQUEST_SUBMITTED, submitted, actor);
  return submitted;
}

export const iravyaProcurementService = {
  async getSubscription(organizationId: string) {
    return prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
  },

  async getSubscriptionSummary(organizationId: string) {
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({
      where: { organizationId },
      select: {
        status: true,
        tier: true,
        monthlyRequestLimit: true,
        catalogIndustries: true,
        defaultIndustry: true,
        startsAt: true,
        endsAt: true,
      },
    });
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const requestsUsedThisMonth = await prisma.iravyaServiceRequest.count({
      where: {
        organizationId,
        submittedAt: { gte: periodStart },
        status: { not: IravyaRequestStatus.DRAFT },
      },
    });
    const monthlyRequestLimit = subscription?.monthlyRequestLimit ?? null;

    return {
      status: subscription ? effectiveSubscriptionStatus(subscription, now) : "NOT_CONFIGURED",
      tier: subscription?.tier ?? null,
      monthlyRequestLimit,
      requestsUsedThisMonth,
      requestsRemaining: monthlyRequestLimit == null ? null : Math.max(0, monthlyRequestLimit - requestsUsedThisMonth),
      catalogIndustries: subscription?.catalogIndustries ?? [],
      defaultIndustry: subscription?.defaultIndustry ?? null,
      startsAt: subscription?.startsAt ?? null,
      endsAt: subscription?.endsAt ?? null,
    };
  },

  async getConfig(organizationId: string) {
    // This is a read endpoint: a missing/inactive subscription must not create
    // or renew a trial as a side effect of loading the Buyer portal.
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
    if (!subscription) {
      const periodStart = new Date();
      periodStart.setDate(1);
      periodStart.setHours(0, 0, 0, 0);
      const requestsUsedThisMonth = await prisma.iravyaServiceRequest.count({
        where: { organizationId, submittedAt: { gte: periodStart }, status: { not: IravyaRequestStatus.DRAFT } },
      });
      return {
        tier: null,
        monthlyRequestLimit: null,
        requestsUsedThisMonth,
        requestsRemaining: null,
        defaultIndustry: null,
        catalogIndustries: [],
      };
    }
    const enabled = await prismaUnscoped.iravyaIndustryCatalog.findMany({
      where: { name: { in: subscription.catalogIndustries }, isActive: true },
      select: { name: true, sortOrder: true, categories: { where: { isActive: true }, select: { name: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const periodStart = new Date();
    periodStart.setDate(1);
    periodStart.setHours(0, 0, 0, 0);
    const requestsUsedThisMonth = await prisma.iravyaServiceRequest.count({
      where: { organizationId, submittedAt: { gte: periodStart }, status: { not: IravyaRequestStatus.DRAFT } },
    });
    return {
      tier: subscription.tier,
      monthlyRequestLimit: subscription.monthlyRequestLimit,
      requestsUsedThisMonth,
      requestsRemaining: subscription.monthlyRequestLimit == null ? null : Math.max(0, subscription.monthlyRequestLimit - requestsUsedThisMonth),
      defaultIndustry: subscription.defaultIndustry,
      catalogIndustries: enabled.map(({ name, categories }) => ({ name, categories: categories.map((category) => category.name) })),
    };
  },

  async getCatalog(organizationId: string, industry?: string, category?: string) {
    const subscription = await activeSubscription(organizationId);
    const enabled = await prismaUnscoped.iravyaIndustryCatalog.findMany({
      where: { name: { in: subscription.catalogIndustries }, isActive: true },
      select: { id: true, name: true, sortOrder: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    if (industry && !enabled.some((catalog) => catalog.name === industry)) throw new AppError("Industry catalog is not enabled", 403);
    const selected = enabled.filter((catalog) => !industry || catalog.name === industry);
    const rows = await prismaUnscoped.iravyaProcurementItem.findMany({
      where: { isActive: true, category: { isActive: true, ...(category ? { name: category } : {}), catalogId: { in: selected.map((catalog) => catalog.id) } } },
      select: { name: true, sortOrder: true, category: { select: { name: true, sortOrder: true, catalog: { select: { name: true } } } } },
      orderBy: [{ category: { sortOrder: "asc" } }, { category: { name: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    });
    return rows.map((row) => ({ industry: row.category.catalog.name, category: row.category.name, item: row.name }));
  },

  async list(organizationId: string, status?: IravyaRequestStatus) {
    const subscription = await activeSubscription(organizationId);
    const eligibleTiers = new Set(offerTiersForSubscription(subscription.tier));
    const requests = await prisma.iravyaServiceRequest.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      include: requestInclude,
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return requests.map((request) => withCustomerPricing(request, eligibleTiers, [], subscription.allowVendorNameVisibility));
  },

  async get(id: string, organizationId: string) {
    await activeSubscription(organizationId);
    return toRequest(id, organizationId);
  },

  async create(dto: CreateRequestDtoType, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const subscription = await activeSubscription(organizationId);
    await assertCatalogSelection(dto.industry, dto.items, subscription.catalogIndustries);
    assertAttachmentsOwned(dto.attachments, actor);
    const requestCode = await generateEntityCode("IRV", "IRV", organizationId);
    const row = await prisma.iravyaServiceRequest.create({
      data: {
        requestCode,
        organizationId,
        title: dto.title,
        industry: dto.industry,
        department: "General",
        projectReference: null,
        description: dto.description ?? null,
        deliveryLocation: dto.deliveryLocation,
        requiredBy: dto.requiredBy ?? null,
        urgency: dto.urgency,
        status: IravyaRequestStatus.DRAFT,
        requesterId: actor.sub,
        submittedAt: null,
        items: { create: dto.items.map((item, sortPosition) => ({ ...item, sortPosition })) },
        attachments: { create: dto.attachments },
      },
      include: requestInclude,
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_CREATED, row, actor);
    return dto.submit ? submitRequestWithQuota(row.id, actor) : row;
  },

  async update(id: string, dto: UpdateRequestDtoType, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const current = await toRequest(id, organizationId);
    if (current.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") throw new AppError("Only the requester or a procurement admin can edit this request", 403);
    if (current.status !== IravyaRequestStatus.DRAFT && current.status !== IravyaRequestStatus.CHANGES_REQUESTED) {
      throw new AppError("Only drafts or returned requests can be edited", 409);
    }
    const subscription = await activeSubscription(organizationId);
    if (dto.industry || dto.items) await assertCatalogSelection(dto.industry ?? current.industry, dto.items ?? current.items, subscription.catalogIndustries, true);
    if (dto.attachments) assertAttachmentsOwned(dto.attachments, actor, current.attachments.map((attachment) => attachment.fileUrl));
    await prisma.$transaction(async (tx) => {
      if (dto.items) await tx.iravyaServiceRequestItem.deleteMany({ where: { requestId: id } });
      if (dto.attachments) await tx.iravyaServiceRequestAttachment.deleteMany({ where: { requestId: id } });
      await tx.iravyaServiceRequest.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.industry !== undefined && { industry: dto.industry }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.deliveryLocation !== undefined && { deliveryLocation: dto.deliveryLocation }),
          ...(dto.requiredBy !== undefined && { requiredBy: dto.requiredBy }),
          ...(dto.urgency !== undefined && { urgency: dto.urgency }),
          ...(dto.items && { items: { create: dto.items.map((item, sortPosition) => ({ ...item, sortPosition })) } }),
          ...(dto.attachments && { attachments: { create: dto.attachments } }),
        },
      });
    });
    const updated = await toRequest(id, organizationId);
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_UPDATED, updated, actor);
    return updated;
  },

  async submit(id: string, actor: JWTPayload) {
    return submitRequestWithQuota(id, actor);
  },

  async review(id: string, decision: "APPROVE" | "REQUEST_CHANGES" | "REJECT", note: string | null | undefined, actor: JWTPayload) {
    const request = await toRequest(id, actor.organizationId!);
    if (request.status !== IravyaRequestStatus.PENDING_APPROVAL) throw new AppError("Only requests awaiting approval can be reviewed", 409);
    if (decision !== "APPROVE") {
      const reviewed = await prisma.iravyaServiceRequest.update({
        where: { id },
        data: { status: decision === "REJECT" ? IravyaRequestStatus.REJECTED : IravyaRequestStatus.CHANGES_REQUESTED, approvedById: actor.sub, approvedAt: null, reviewNote: note ?? null },
        include: requestInclude,
      });
      recordRequestEvent(decision === "REJECT" ? AUDIT.IRAVYA_REQUEST_REJECTED : AUDIT.IRAVYA_REQUEST_CHANGES_REQUESTED, reviewed, actor, { note: note ?? null });
      return reviewed;
    }
    await prisma.iravyaServiceRequest.update({
      where: { id },
      data: { status: IravyaRequestStatus.APPROVED, approvedById: actor.sub, approvedAt: new Date(), reviewNote: note ?? null },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_APPROVED, request, actor, { note: note ?? null });
    return toRequest(id, actor.organizationId!);
  },

  async listPlatformRequests(params: { status?: IravyaRequestStatus; page: number; limit: number; search?: string }) {
    const page = params.page ?? 1;
    const limit = Math.min(params.limit ?? 20, 100);
    const search = params.search?.trim();
    const where = {
      status: params.status
        ? { equals: params.status, in: platformVisibleRequestStatuses }
        : { in: platformVisibleRequestStatuses },
      ...(search ? { OR: [
        { requestCode: { contains: search, mode: "insensitive" as const } },
        { title: { contains: search, mode: "insensitive" as const } },
        { industry: { contains: search, mode: "insensitive" as const } },
        { organization: { is: { name: { contains: search, mode: "insensitive" as const } } } },
      ] } : {}),
    };
    const [data, total] = await Promise.all([
      prisma.iravyaServiceRequest.findMany({
        where,
        include: {
          ...requestInclude,
          purchaseOrders: {
            select: { id: true, poCode: true, status: true, netPayableAmount: true, iravyaSelectedTier: true, currency: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
          organization: { select: { id: true, name: true, slug: true } },
        },
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.iravyaServiceRequest.count({ where }),
    ]);
    return { data, page, limit, total };
  },

  async listPlatformSourcingVendors(params: { page: number; limit: number; search?: string; status: "ALL" | "ACTIVE" | "PENDING" | "INACTIVE" | "BLACKLISTED"; categoryId?: string; category?: string; industry?: string }) {
    const term = params.search?.trim();
    const where = {
      isIravyaProcurementOnly: true,
      status: params.status === "ALL" ? { in: [VendorStatus.ACTIVE, VendorStatus.PENDING, VendorStatus.INACTIVE, VendorStatus.BLACKLISTED] } : params.status as VendorStatus,
      organization: { deletedAt: null, isIravyaVendorTenant: true },
      ...((params.categoryId || params.category || params.industry) ? { iravyaCatalogCategories: { some: { category: {
        ...(params.categoryId ? { id: params.categoryId } : {}),
        ...(params.category ? { name: params.category } : {}),
        isActive: true,
        catalog: { ...(params.industry ? { name: params.industry } : {}), isActive: true },
      } } } } : {}),
      ...(term ? { OR: [
        { vendorCode: { startsWith: term, mode: "insensitive" as const } },
        { tradingName: { startsWith: term, mode: "insensitive" as const } },
        { legalName: { startsWith: term, mode: "insensitive" as const } },
        { primaryEmail: { startsWith: term, mode: "insensitive" as const } },
      ] } : {}),
    };
    const [data, total] = await Promise.all([
      prismaUnscoped.vendor.findMany({
        where,
        select: {
          id: true, vendorCode: true, tradingName: true, legalName: true, primaryEmail: true, status: true,
          supplyCategories: true, productCategories: true, servicesOffered: true,
          iravyaCatalogCategories: { select: { category: { select: { id: true, name: true, catalog: { select: { id: true, name: true } } } } } },
        },
        orderBy: [{ tradingName: "asc" }, { vendorCode: "asc" }],
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      prismaUnscoped.vendor.count({ where }),
    ]);
    return { data, total, page: params.page, pageSize: params.limit, totalPages: Math.ceil(total / params.limit) };
  },

  async getPlatformSourcingVendor(vendorId: string) {
    const vendor = await prismaUnscoped.vendor.findFirst({
      where: {
        id: vendorId,
        isIravyaProcurementOnly: true,
        organization: { deletedAt: null, isIravyaVendorTenant: true },
      },
      select: {
        id: true, vendorCode: true, tradingName: true, legalName: true, gstNumber: true, panNumber: true,
        primaryEmail: true, secondaryEmail: true, primaryPhone: true, primaryContactName: true, website: true,
        supplyCategories: true, productCategories: true, servicesOffered: true,
        city: true, addressLine1: true, addressLine2: true, status: true, createdAt: true,
        contacts: { where: { isPrimary: false }, orderBy: { createdAt: "asc" }, select: { name: true, designation: true, email: true, phone: true } },
        iravyaCatalogCategories: { select: { category: { select: { id: true, name: true, isActive: true, catalog: { select: { id: true, name: true, isActive: true } } } } } },
      },
    });
    if (!vendor) throw new AppError("Iravya Vendor not found", 404);
    // Keep the platform UI response stable while selecting fields that exist
    // on the current Vendor Prisma model.
    const { primaryContactName, addressLine1, addressLine2, ...profile } = vendor;
    return {
      ...profile,
      contactPerson: primaryContactName,
      address: [addressLine1, addressLine2].filter(Boolean).join(", ") || null,
    };
  },

  async updatePlatformVendorCatalogCoverage(vendorId: string, categoryIds: string[]) {
    const uniqueIds = [...new Set(categoryIds)];
    if (!uniqueIds.length || uniqueIds.length !== categoryIds.length) throw new AppError("Choose one or more distinct catalog categories", 400);
    const categories = await prismaUnscoped.iravyaProcurementCategory.findMany({
      where: { id: { in: uniqueIds }, isActive: true, catalog: { isActive: true } },
      select: { id: true, name: true },
    });
    if (categories.length !== uniqueIds.length) throw new AppError("One or more selected catalog categories are no longer active", 409);
    const vendor = await prismaUnscoped.vendor.findFirst({ where: { id: vendorId, isIravyaProcurementOnly: true, organization: { isIravyaVendorTenant: true, deletedAt: null } }, select: { id: true } });
    if (!vendor) throw new AppError("Iravya Vendor not found", 404);
    await prismaUnscoped.$transaction(async (tx) => {
      await tx.iravyaVendorCategory.deleteMany({ where: { vendorId } });
      await tx.iravyaVendorCategory.createMany({ data: uniqueIds.map((categoryId) => ({ vendorId, categoryId })) });
      await tx.vendor.update({ where: { id: vendorId }, data: { supplyCategories: [...new Set(categories.map((category) => category.name))] } });
    });
    return this.getPlatformSourcingVendor(vendorId);
  },

  async listPlatformVendorCategories() {
    return prismaUnscoped.iravyaIndustryCatalog.findMany({
      where: { isActive: true },
      select: { id: true, name: true, categories: { where: { isActive: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
  },

  async listPlatformProcurementCatalogs(includeArchived = true) {
    return prismaUnscoped.iravyaIndustryCatalog.findMany({
      where: includeArchived ? {} : { isActive: true },
      include: {
        categories: { where: { isActive: true }, select: { id: true, name: true, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
        _count: { select: { categories: true } },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
  },

  async getPlatformProcurementCatalog(catalogId: string) {
    const catalog = await prismaUnscoped.iravyaIndustryCatalog.findUnique({
      where: { id: catalogId },
      include: { categories: { include: { _count: { select: { items: true } } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
    });
    if (!catalog) throw new AppError("Industry catalog not found", 404);
    return catalog;
  },

  async createPlatformProcurementCatalog(name: string) {
    try {
      return await prismaUnscoped.iravyaIndustryCatalog.create({ data: { name } });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") throw new AppError("An industry catalog with this name already exists", 409);
      throw error;
    }
  },

  async setPlatformProcurementCatalogStatus(catalogId: string, isActive: boolean) {
    const catalog = await prismaUnscoped.iravyaIndustryCatalog.findUnique({ where: { id: catalogId } });
    if (!catalog) throw new AppError("Industry catalog not found", 404);
    if (!isActive) {
      const assigned = await prismaUnscoped.iravyaProcurementSubscription.count({ where: { catalogIndustries: { has: catalog.name }, status: "ACTIVE" } });
      if (assigned) throw new AppError("This catalog is assigned to an active company. Reassign its subscription before archiving it.", 409);
    }
    return prismaUnscoped.iravyaIndustryCatalog.update({ where: { id: catalogId }, data: { isActive } });
  },

  async createPlatformProcurementCategory(catalogId: string, name: string) {
    const catalog = await prismaUnscoped.iravyaIndustryCatalog.findFirst({ where: { id: catalogId, isActive: true } });
    if (!catalog) throw new AppError("Active industry catalog not found", 404);
    try {
      return await prismaUnscoped.iravyaProcurementCategory.create({ data: { catalogId, name } });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") throw new AppError("This category already exists in the industry catalog", 409);
      throw error;
    }
  },

  async setPlatformProcurementCategoryStatus(categoryId: string, isActive: boolean) {
    const category = await prismaUnscoped.iravyaProcurementCategory.findUnique({ where: { id: categoryId } });
    if (!category) throw new AppError("Procurement category not found", 404);
    return prismaUnscoped.iravyaProcurementCategory.update({ where: { id: categoryId }, data: { isActive } });
  },

  async getPlatformProcurementCategory(categoryId: string, params: { page: number; limit: number; search?: string; includeArchived: boolean }) {
    const category = await prismaUnscoped.iravyaProcurementCategory.findUnique({ where: { id: categoryId }, include: { catalog: { select: { id: true, name: true, isActive: true } } } });
    if (!category) throw new AppError("Procurement category not found", 404);
    const where = { categoryId, ...(params.includeArchived ? {} : { isActive: true }), ...(params.search ? { name: { startsWith: params.search, mode: "insensitive" as const } } : {}) };
    const [items, total] = await Promise.all([
      prismaUnscoped.iravyaProcurementItem.findMany({ where, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], skip: (params.page - 1) * params.limit, take: params.limit }),
      prismaUnscoped.iravyaProcurementItem.count({ where }),
    ]);
    return { category, items, total, page: params.page, pageSize: params.limit, totalPages: Math.ceil(total / params.limit) };
  },

  async createPlatformProcurementItem(categoryId: string, name: string) {
    const category = await prismaUnscoped.iravyaProcurementCategory.findFirst({ where: { id: categoryId, isActive: true, catalog: { isActive: true } } });
    if (!category) throw new AppError("Active category not found", 404);
    try {
      return await prismaUnscoped.iravyaProcurementItem.create({ data: { categoryId, name } });
    } catch (error) {
      if ((error as { code?: string })?.code === "P2002") throw new AppError("This item already exists in the category", 409);
      throw error;
    }
  },

  async setPlatformProcurementItemStatus(itemId: string, isActive: boolean) {
    const item = await prismaUnscoped.iravyaProcurementItem.findUnique({ where: { id: itemId } });
    if (!item) throw new AppError("Procurement item not found", 404);
    return prismaUnscoped.iravyaProcurementItem.update({ where: { id: itemId }, data: { isActive } });
  },

  async listVendorSourcing(vendorId: string) {
    const vendor = await prismaUnscoped.vendor.findFirst({
      where: {
        id: vendorId,
        isIravyaProcurementOnly: true,
        status: VendorStatus.ACTIVE,
        organization: { isIravyaVendorTenant: true, deletedAt: null },
      },
      select: { id: true },
    });
    if (!vendor) throw new AppError("This procurement workspace is available to authorized Iravya Vendors only", 403);
    return prisma.iravyaVendorSourcing.findMany({
      where: {
        vendorId,
        vendor: { isIravyaProcurementOnly: true, status: VendorStatus.ACTIVE, organization: { isIravyaVendorTenant: true, deletedAt: null } },
        status: { in: ["INVITED", "SUBMITTED", "DECLINED", "AWARDED", "NOT_SELECTED"] },
      },
      include: {
        quoteRevisions: { orderBy: { revisionNumber: "desc" } },
        requestItem: {
          select: {
            id: true, category: true, itemName: true, quantity: true, unit: true, specification: true,
            request: { select: { id: true, requestCode: true, title: true, industry: true, deliveryLocation: true, requiredBy: true, urgency: true, status: true, organization: { select: { name: true } } } },
          },
        },
      },
      orderBy: { invitedAt: "desc" },
    });
  },

  async getVendorQuoteAttachmentPath(sourcingId: string, revisionId: string, attachmentIndex: number, vendorId?: string) {
    const revision = await prisma.iravyaVendorQuoteRevision.findFirst({
      where: {
        id: revisionId,
        sourcingId,
        sourcing: {
          ...(vendorId ? { vendorId, vendor: { isIravyaProcurementOnly: true, status: VendorStatus.ACTIVE, organization: { isIravyaVendorTenant: true, deletedAt: null } } } : {}),
          requestItem: { request: { status: { in: platformVisibleRequestStatuses } } },
        },
      },
      select: { attachments: true },
    });
    const attachments = Array.isArray(revision?.attachments) ? revision.attachments : [];
    const attachment = attachments[attachmentIndex];
    if (!attachment || typeof attachment !== "object" || Array.isArray(attachment)) throw new AppError("Quote attachment not found", 404);
    const metadata = attachment as { fileUrl?: unknown; displayName?: unknown; mimeType?: unknown };
    if (typeof metadata.fileUrl !== "string" || !metadata.fileUrl.startsWith("/uploads/quotation/")) throw new AppError("Quote attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR);
    const filePath = path.resolve(root, metadata.fileUrl.replace(/^\/uploads\//, ""));
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid attachment path", 400);
    try { await fs.access(filePath); } catch { throw new AppError("Quote attachment not found", 404); }
    return {
      filePath,
      displayName: typeof metadata.displayName === "string" ? metadata.displayName : "quote-attachment",
      mimeType: typeof metadata.mimeType === "string" ? metadata.mimeType : "application/octet-stream",
    };
  },

  async submitVendorSourcingQuote(id: string, actor: JWTPayload, dto: VendorSubmitSourcingQuoteDtoType) {
    const vendorId = actor.vendorId;
    if (!vendorId) throw new AppError("Vendor account is required", 403);
    assertAttachmentsOwned(dto.attachments, actor);
    if (dto.validUntil && dto.validUntil <= new Date()) throw new AppError("Quote validity must end in the future", 400);
    const assignment = await prisma.iravyaVendorSourcing.findFirst({
      where: { id, vendorId, vendor: { isIravyaProcurementOnly: true, status: VendorStatus.ACTIVE, organization: { isIravyaVendorTenant: true, deletedAt: null } } },
      include: { requestItem: { include: { request: { select: { id: true, requestCode: true, organizationId: true, status: true } }, tierOffers: { select: { id: true } } } } },
    });
    if (!assignment) throw new AppError("Sourcing invitation not found", 404);
    if (!["INVITED", "SUBMITTED"].includes(assignment.status)) throw new AppError("This quotation is no longer open for revisions", 409);
    const sourceableStatuses: IravyaRequestStatus[] = [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED];
    if (!sourceableStatuses.includes(assignment.requestItem.request.status)) {
      throw new AppError("This request is no longer accepting vendor quotes", 409);
    }
    if (assignment.requestItem.tierOffers.length > 0) {
      throw new AppError("This quote is already used in a customer offer and is locked. Ask Iravya Procurement to remove it from the offer before you submit a revision", 409);
    }
    const submittedAt = new Date();
    const revisionNumber = assignment.revisionNumber + 1;
    await prisma.$transaction(async (tx) => {
      const changed = await tx.iravyaVendorSourcing.updateMany({
        where: { id, vendorId, revisionNumber: assignment.revisionNumber, status: { in: ["INVITED", "SUBMITTED"] }, requestItem: { request: { status: { in: sourceableStatuses } } } },
        data: { ...dto, gstPercent: 0, attachments: dto.attachments as Prisma.InputJsonValue, status: "SUBMITTED", submittedAt, revisionNumber },
      });
      if (changed.count !== 1) throw new AppError("The invitation changed while your quotation was being saved. Reload and submit the latest version.", 409);
      await tx.iravyaVendorQuoteRevision.create({ data: {
        sourcingId: id, revisionNumber, unitPrice: dto.unitPrice, quantityOffered: dto.quantityOffered,
        discountAmount: dto.discountAmount, shippingAmount: dto.shippingAmount, gstPercent: 0,
        currency: dto.currency, productDetails: dto.productDetails, leadTimeDays: dto.leadTimeDays ?? null,
        deliveryDate: dto.deliveryDate ?? null, validUntil: dto.validUntil ?? null, vendorNote: dto.vendorNote ?? null,
        attachments: dto.attachments as Prisma.InputJsonValue,
        submittedAt,
      } });
    });
    const saved = await prisma.iravyaVendorSourcing.findUniqueOrThrow({
      where: { id },
      select: { id: true, status: true, revisionNumber: true, unitPrice: true, quantityOffered: true, discountAmount: true, shippingAmount: true, gstPercent: true, currency: true, productDetails: true, leadTimeDays: true, deliveryDate: true, validUntil: true, vendorNote: true, submittedAt: true },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_UPDATED, assignment.requestItem.request, actor, { action: "VENDOR_QUOTE_SUBMITTED", sourcingId: id, vendorId, revisionNumber, unitPrice: dto.unitPrice, quantityOffered: dto.quantityOffered, discountAmount: dto.discountAmount, shippingAmount: dto.shippingAmount, currency: dto.currency });
    return saved;
  },

  async declineVendorSourcing(id: string, actor: JWTPayload, declineReason?: string) {
    const vendorId = actor.vendorId;
    if (!vendorId) throw new AppError("Vendor account is required", 403);
    const assignment = await prisma.iravyaVendorSourcing.findFirst({ where: { id, vendorId, vendor: { isIravyaProcurementOnly: true, status: VendorStatus.ACTIVE, organization: { isIravyaVendorTenant: true, deletedAt: null } } }, select: { id: true, status: true, requestItem: { select: { request: { select: { id: true, requestCode: true, organizationId: true, status: true } } } } } });
    if (!assignment) throw new AppError("Sourcing invitation not found", 404);
    if (assignment.status !== "INVITED") throw new AppError("Only a new sourcing invitation can be declined", 409);
    const sourceableStatuses: IravyaRequestStatus[] = [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED];
    if (!sourceableStatuses.includes(assignment.requestItem.request.status)) {
      throw new AppError("This request is no longer accepting vendor quotes", 409);
    }
    const reason = declineReason?.trim().slice(0, 1000) ?? "";
    const declined = await prisma.iravyaVendorSourcing.update({ where: { id }, data: { status: "DECLINED", ...(reason ? { vendorNote: reason } : {}) }, select: { id: true, status: true } });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_UPDATED, assignment.requestItem.request, actor, { action: "VENDOR_QUOTE_DECLINED", sourcingId: id, vendorId, reason: reason || undefined });
    return declined;
  },

  async getPlatformRequest(id: string) {
    const request = await prisma.iravyaServiceRequest.findUnique({
      where: { id, status: { in: platformVisibleRequestStatuses } },
      include: {
        ...requestInclude,
        organization: { select: { id: true, name: true, slug: true } },
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!request) throw new AppError("Service request not found", 404);
    const sourcingByItem = await Promise.all(request.items.map((item) => prisma.iravyaVendorSourcing.findMany({
      where: { requestItemId: item.id },
      include: { vendor: { select: { id: true, vendorCode: true, tradingName: true, primaryEmail: true, status: true } }, quoteRevisions: { orderBy: { revisionNumber: "desc" } } },
      orderBy: { invitedAt: "asc" },
    })));
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({
      where: { organizationId: request.organizationId },
      select: { tier: true, allowVendorNameVisibility: true },
    });
    const files = await prisma.iravyaServiceOfferAttachment.findMany({ where: { requestId: id } });
    const quoteTiers = ["L1", "L2", "L3"].filter((tier) => request.items.length > 0 && request.items.every((item) => item.tierOffers.some((offer) => offer.tier === tier)));
    return {
      ...request,
      items: request.items.map((item, index) => {
        const vendorSourcing = sourcingByItem[index] ?? [];
        const tierOffers = item.tierOffers.map(({ taxRuleId: _taxRuleId, ...offer }) => offer);
        return {
          ...item,
          tierOffers,
          vendorSourcing,
          evaluatedVendorQuotes: calculateVendorQuoteRanks(item.quantity, vendorSourcing.map((quote) => ({
            id: quote.id,
            vendorId: quote.vendor.id,
            vendorName: quote.vendor.tradingName,
            status: quote.status,
            unitPrice: quote.unitPrice,
            quantityOffered: quote.quantityOffered,
            discountAmount: quote.discountAmount,
            shippingAmount: quote.shippingAmount,
            currency: quote.currency,
            validUntil: quote.validUntil,
          }))),
        };
      }),
      availableOfferTiers: offerTiersForSubscription(subscription?.tier ?? IravyaProcurementTier.TRIAL),
      allowVendorNameVisibility: subscription?.allowVendorNameVisibility === true,
      quoteTiers,
      quoteAttachments: files.map(({ id: attachmentId, tier, displayName, mimeType, fileSizeBytes, publishedAt }) => ({ id: attachmentId, tier, displayName, mimeType, fileSizeBytes, publishedAt })),
      offers: request.offers.map((offer) => ({
        ...offer,
        description: [offer.serviceDetails, offer.followUpDetails].filter(Boolean).join("\n\n"),
        attachments: files.filter((file) => file.tier === offer.tier).map(({ id: attachmentId, displayName, mimeType, fileSizeBytes, publishedAt }) => ({ id: attachmentId, displayName, mimeType, fileSizeBytes, publishedAt })),
      })),
    };
  },

  async getPlatformRequestAttachmentPath(requestId: string, attachmentId: string) {
    const attachment = await prisma.iravyaServiceRequestAttachment.findFirst({
      where: { id: attachmentId, requestId, request: { is: { status: { in: platformVisibleRequestStatuses } } } },
      select: { fileUrl: true, displayName: true, mimeType: true },
    });
    if (!attachment || !attachment.fileUrl.startsWith("/uploads/procurement/")) throw new AppError("Request attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR);
    const relative = attachment.fileUrl.replace(/^\/uploads\//, "");
    const filePath = path.resolve(root, relative);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid attachment path", 400);
    return { filePath, displayName: attachment.displayName, mimeType: attachment.mimeType ?? "application/octet-stream" };
  },

  async savePlatformOffers(id: string, payload: PlatformSaveOffersDtoType, actor: JWTPayload) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id }, include: { items: { orderBy: { sortPosition: "asc" } } } });
    if (!request) throw new AppError("Service request not found", 404);
    const offerPreparationStatuses = new Set<IravyaRequestStatus>([IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED]);
    if (!offerPreparationStatuses.has(request.status)) {
      throw new AppError("Offers can only be prepared after company approval", 409);
    }
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId: request.organizationId } });
    if (!subscription || effectiveSubscriptionStatus(subscription, new Date()) !== "ACTIVE") throw new AppError("Customer subscription is inactive", 403);
    const eligible = new Set<IravyaOfferTier>(offerTiersForSubscription(subscription.tier));
    if (payload.items.some((item) => item.offers.some((offer) => !eligible.has(offer.tier as IravyaOfferTier)))) throw new AppError("One or more service tiers are not included in this customer's subscription", 403);
    if (payload.items.some((entry) => !request.items.some((item) => entry.itemId === item.id))) throw new AppError("The offer includes an item outside this request", 400);
    for (const item of payload.items) {
      const requestItem = request.items.find(({ id: itemId }) => itemId === item.itemId)!;
      for (const offer of item.offers) {
        const vendorId = offer.vendorId ?? item.fulfillmentVendorId;
        if (!offer.sourceSourcingId && !vendorId) throw new AppError(`Choose a Vendor for ${offer.tier} on ${requestItem.itemName}`, 400);
        if (vendorId) {
        const vendor = await prismaUnscoped.vendor.findFirst({
          where: {
            id: vendorId,
            status: VendorStatus.ACTIVE,
            isIravyaProcurementOnly: true,
            organization: { deletedAt: null, isIravyaVendorTenant: true },
            iravyaCatalogCategories: { some: { category: { name: requestItem.category, isActive: true, catalog: { name: request.industry, isActive: true } } } },
          },
          select: { id: true },
        });
          if (!vendor) throw new AppError(`Choose an active Iravya Vendor mapped to ${requestItem.category} in ${request.industry}`, 400);
        }
      }
    }
    const sourcePairs = payload.items.flatMap((item) => item.offers
      .filter((offer) => offer.sourceSourcingId)
      .map((offer) => ({ itemId: item.itemId, sourceSourcingId: offer.sourceSourcingId! })));
    const uniqueSourcePairs = [...new Map(sourcePairs.map((pair) => [`${pair.itemId}:${pair.sourceSourcingId}`, pair])).values()];
    if (sourcePairs.length) {
      const validSources = await prisma.iravyaVendorSourcing.findMany({
        where: { OR: uniqueSourcePairs.map((pair) => ({ id: pair.sourceSourcingId, requestItemId: pair.itemId, status: "SUBMITTED", OR: [{ validUntil: null }, { validUntil: { gte: new Date() } }] })) },
        select: {
          id: true,
          requestItemId: true,
          vendorId: true,
          quantityOffered: true,
          unitPrice: true,
          currency: true,
          requestItem: { select: { quantity: true, category: true } },
          vendor: {
            select: {
              status: true,
              isIravyaProcurementOnly: true,
              organization: { select: { deletedAt: true, isIravyaVendorTenant: true } },
              iravyaCatalogCategories: {
                where: { category: { name: { in: [...new Set(request.items.map((entry) => entry.category))] }, isActive: true, catalog: { name: request.industry, isActive: true } } },
                select: { category: { select: { name: true } } },
              },
            },
          },
        },
      });
      if (validSources.length !== uniqueSourcePairs.length || validSources.some((source) => !source.unitPrice || source.quantityOffered.lt(source.requestItem.quantity) || source.vendor.status !== VendorStatus.ACTIVE || !source.vendor.isIravyaProcurementOnly || source.vendor.organization.deletedAt || !source.vendor.organization.isIravyaVendorTenant || !source.vendor.iravyaCatalogCategories.some(({ category }) => category.name === source.requestItem.category))) {
        throw new AppError("Select an active, eligible submitted quote with sufficient quantity for the same item", 400);
      }
      const sourcesById = new Map(validSources.map((source) => [source.id, source]));
      if (payload.items.some((item) => item.offers.some((offer) => offer.sourceSourcingId && sourcesById.get(offer.sourceSourcingId)?.currency !== payload.currency))) {
        throw new AppError("The linked vendor quote currency must match the customer offer currency", 400);
      }
    }
    const updated = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${request.organizationId}:iravya-subscription-sync`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`iravya-offer-request:${id}`}))`;
      const latestSubscription = await tx.iravyaProcurementSubscription.findUnique({ where: { organizationId: request.organizationId } });
      if (!latestSubscription || effectiveSubscriptionStatus(latestSubscription, new Date()) !== "ACTIVE") {
        throw new AppError("Customer subscription is inactive", 403);
      }
      const latestEligible = new Set<IravyaOfferTier>(offerTiersForSubscription(latestSubscription.tier));
      if (payload.items.some((item) => item.offers.some((offer) => !latestEligible.has(offer.tier)))) {
        throw new AppError("One or more service tiers are no longer included in this customer's subscription. Reload the request and update the offer.", 403);
      }
      const currentRequest = await tx.iravyaServiceRequest.findUnique({ where: { id }, select: { status: true, updatedAt: true } });
      if (!currentRequest || !offerPreparationStatuses.has(currentRequest.status)) {
        throw new AppError("Offers can only be prepared while the request is awaiting a customer decision", 409);
      }
      if (currentRequest.updatedAt.getTime() !== payload.expectedUpdatedAt.getTime()) {
        throw new AppError("Offers changed in another Platform Admin session. Reload the latest offer settings before saving again.", 409);
      }
      for (const item of payload.items) {
        await tx.iravyaServiceRequestItem.update({ where: { id: item.itemId }, data: {
          supplierDescription: item.productDetails,
        } });
        for (const offer of item.offers) {
          const vendorId = offer.vendorId ?? item.fulfillmentVendorId;
          const financialModel = vendorId && !offer.sourceSourcingId
            ? IravyaOfferFinancialModel.SHARED_UNIT_PRICE
            : IravyaOfferFinancialModel.LEGACY_SEPARATE_COST;
          await tx.iravyaServiceItemOffer.upsert({
            where: { requestItemId_tier: { requestItemId: item.itemId, tier: offer.tier } },
            create: {
              requestItemId: item.itemId, tier: offer.tier, price: new Prisma.Decimal(offer.unitPrice), currency: payload.currency,
              sourceSourcingId: offer.sourceSourcingId ?? null, vendorId: vendorId ?? null, financialModel,
              gstInclusive: offer.gstInclusive ?? false, showVendorName: true,
            },
            update: {
              price: new Prisma.Decimal(offer.unitPrice), currency: payload.currency, sourceSourcingId: offer.sourceSourcingId ?? null,
              vendorId: vendorId ?? null, financialModel, gstInclusive: offer.gstInclusive ?? false, taxRuleId: null,
              showVendorName: true, receivedAt: new Date(),
            },
          });
        }
      }
      const allOffers = await tx.iravyaServiceItemOffer.findMany({
        where: { requestItemId: { in: request.items.map((item) => item.id) } },
        select: {
          requestItemId: true, tier: true, vendorId: true, financialModel: true,
        },
      });
      const completeTiers = [...latestEligible].filter((tier) => request.items.every((item) => allOffers.some((offer) => offer.requestItemId === item.id && offer.tier === tier && offer.financialModel === IravyaOfferFinancialModel.SHARED_UNIT_PRICE && offer.vendorId)));
      // A new per-item quote replaces the legacy request-wide offer while preserving tier attachments.
      await tx.iravyaServiceOffer.deleteMany({ where: { requestId: id } });
      await tx.iravyaServiceOfferAttachment.updateMany({
        where: { requestId: id, tier: { in: completeTiers } },
        data: { publishedAt: new Date() },
      });
      await tx.iravyaServiceOfferAttachment.updateMany({
        where: { requestId: id, tier: { notIn: completeTiers } },
        data: { publishedAt: null },
      });
      const nextStatus = completeTiers.length ? IravyaRequestStatus.RESPONSE_RECEIVED : currentRequest!.status;
      const changed = await tx.iravyaServiceRequest.updateMany({
        where: { id, status: { in: [...offerPreparationStatuses] } },
        data: { status: nextStatus, responseReceivedAt: completeTiers.length ? new Date() : request.responseReceivedAt, availableOfferTiers: completeTiers },
      });
      if (changed.count !== 1) throw new AppError("This request changed while the offers were being saved. Reload and review the latest status.", 409);
      return { request: await tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id } }), completeTiers };
    });
    recordRequestEvent(AUDIT.IRAVYA_OFFERS_RECEIVED, updated.request, actor, { tiers: updated.completeTiers, itemCount: payload.items.length, itemIds: payload.items.map((item) => item.itemId) });
    return this.getPlatformRequest(updated.request.id);
  },

  async listPlatformMessages(id: string) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id }, select: { id: true } });
    if (!request) throw new AppError("Service request not found", 404);
    return prisma.iravyaServiceMessage.findMany({ where: { requestId: id }, orderBy: { createdAt: "asc" } });
  },

  async sendPlatformMessage(id: string, message: string, senderName: string, actor: JWTPayload) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id, status: { in: [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED, IravyaRequestStatus.OFFER_SELECTED, IravyaRequestStatus.IN_PROGRESS] } }, select: { id: true, status: true, requestCode: true, organizationId: true } });
    if (!request) throw new AppError("Service request not found", 404);
    const allowedStatuses: IravyaRequestStatus[] = [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED, IravyaRequestStatus.OFFER_SELECTED, IravyaRequestStatus.IN_PROGRESS];
    if (!allowedStatuses.includes(request.status)) throw new AppError("Messages are available after company approval", 409);
    const saved = await prisma.iravyaServiceMessage.create({ data: { requestId: id, senderRole: "RIPL", senderName: senderName.slice(0, 160), message } });
    recordRequestEvent(AUDIT.IRAVYA_MESSAGE_SENT, request, actor, { senderRole: "RIPL" });
    return saved;
  },

  async updatePlatformStatus(id: string, status: "IN_PROGRESS" | "COMPLETED", actor: JWTPayload) {
    const updated = await prismaUnscoped.$transaction(async (tx) => {
      const current = await tx.iravyaServiceRequest.findUnique({ where: { id } });
      if (!current) throw new AppError("Service request not found", 404);
      if (status === "IN_PROGRESS" && current.status !== IravyaRequestStatus.OFFER_SELECTED) throw new AppError("A company must select an offer before work starts", 409);
      if (status === "IN_PROGRESS") {
        const linkedOrders = await tx.purchaseOrder.findMany({ where: { iravyaRequestId: id, origin: "IRAVYA" }, select: { status: true } });
        if (linkedOrders.length && linkedOrders.some((order) => !["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(order.status))) {
          throw new AppError("Complete buyer approval and issue every linked vendor purchase order before marking this request in progress", 409);
        }
      }
      if (status === "COMPLETED") {
        if (current.status !== IravyaRequestStatus.IN_PROGRESS) throw new AppError("Only an in-progress request can be completed", 409);
        await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM purchase_orders WHERE "iravyaRequestId"=${id} AND origin='IRAVYA' FOR UPDATE`;
        const linkedOrders = await tx.purchaseOrder.findMany({ where: { iravyaRequestId: id, origin: "IRAVYA" }, select: { status: true } });
        if (linkedOrders.length === 0 || linkedOrders.some((order) => order.status !== "DELIVERED")) {
          throw new AppError("Every linked vendor purchase order must be delivered before this request can be completed", 409);
        }
      }
      const changed = await tx.iravyaServiceRequest.updateMany({ where: { id, status: current.status }, data: { status } });
      if (changed.count !== 1) throw new AppError("This request changed before its status could be updated", 409);
      return tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id } });
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_STATUS_UPDATED, updated, actor, { status });
    return this.getPlatformRequest(id);
  },

  async listMessages(requestId: string, organizationId?: string) {
    const request = organizationId
      ? await toRequest(requestId, organizationId)
      : await prisma.iravyaServiceRequest.findFirst({ where: { id: requestId, status: { in: platformVisibleRequestStatuses } }, select: { id: true, status: true } });
    if (!request) throw new AppError("Service request not found", 404);
    return prisma.iravyaServiceMessage.findMany({ where: { requestId }, orderBy: { createdAt: "asc" } });
  },

  async sendMessage(requestId: string, message: string, senderRole: "BUYER" | "RIPL", senderName: string, organizationId?: string) {
    const request = organizationId
      ? await toRequest(requestId, organizationId)
      : await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId }, select: { id: true, status: true } });
    if (!request) throw new AppError("Service request not found", 404);
    const messageStatuses: IravyaRequestStatus[] = [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED, IravyaRequestStatus.OFFER_SELECTED, IravyaRequestStatus.IN_PROGRESS];
    if (!messageStatuses.includes(request.status)) throw new AppError("Messages are available after company approval", 409);
    return prisma.iravyaServiceMessage.create({ data: { requestId, senderRole, senderName: senderName.slice(0, 160), message } });
  },

  async savePlatformOfferAttachment(requestId: string, tier: IravyaOfferTier, file: Express.Multer.File) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId }, select: { id: true, organizationId: true, status: true, availableOfferTiers: true } });
    if (!request) throw new AppError("Service request not found", 404);
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId: request.organizationId }, select: { tier: true, status: true, startsAt: true, endsAt: true } });
    if (!subscription || effectiveSubscriptionStatus(subscription, new Date()) !== "ACTIVE" || subscription.tier === IravyaProcurementTier.TRIAL) {
      throw new AppError("Customer-ready files are available on active paid Iravya Procurement plans only", 403);
    }
    const eligible = offerTiersForSubscription(subscription.tier);
    if (!eligible.includes(tier)) throw new AppError("This service tier is not included in the customer's subscription", 403);
    const offerStatuses: string[] = [IravyaRequestStatus.APPROVED, IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED];
    if (!offerStatuses.includes(request.status)) throw new AppError("Offer files cannot be changed after a tier is selected", 409);
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedTypes: Record<string, string> = {
      ".pdf": "application/pdf",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
    if (file.size > 10 * 1024 * 1024 || allowedTypes[ext] !== file.mimetype.toLowerCase()) {
      throw new AppError("Upload a valid PDF, image, Word, or Excel file up to 10 MB", 400);
    }
    if (isSecureRuntime && !VIRUS_SCAN_ENABLED) {
      throw new AppError("Secure file scanning is unavailable. Contact your Bidmi administrator.", 503);
    }
    const safeExt = ext.replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const tempRoot = path.resolve(UPLOAD_BASE_DIR, "_tmp");
    const tempPath = path.join(tempRoot, `iravya-offer-${randomUUID()}${safeExt}`);
    await fs.mkdir(tempRoot, { recursive: true });
    await fs.writeFile(tempPath, file.buffer, { flag: "wx" });
    try {
      await assertSafeContent({ filePath: tempPath, originalName: path.basename(file.originalname), mime: file.mimetype });
      await scanForVirus(tempPath);
    } finally {
      await fs.rm(tempPath, { force: true });
    }
    const filename = `${randomUUID()}${ext}`;
    const relativePath = path.join("procurement", "offers", filename);
    const absolutePath = path.resolve(UPLOAD_BASE_DIR, relativePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, file.buffer, { flag: "wx" });
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`iravya-offer-attachments:${requestId}:${tier}`}))`;
        const currentFileCount = await tx.iravyaServiceOfferAttachment.count({ where: { requestId, tier } });
        if (currentFileCount >= 5) throw new AppError("A service offer can include up to 5 files", 400);
        const itemCount = await tx.iravyaServiceRequestItem.count({ where: { requestId } });
        const pricedOffers = await tx.iravyaServiceItemOffer.findMany({
          where: { tier, requestItem: { requestId } },
          select: { requestItemId: true, financialModel: true, vendorId: true },
        });
        const pricedItemCount = pricedOffers.filter((offer) => offer.financialModel === IravyaOfferFinancialModel.SHARED_UNIT_PRICE && offer.vendorId).length;
        const legacyOffer = await tx.iravyaServiceOffer.findUnique({ where: { requestId_tier: { requestId, tier } }, select: { showToCustomer: true } });
        const hasCompleteItemQuote = itemCount > 0 && pricedItemCount === itemCount;
        if (!hasCompleteItemQuote && !legacyOffer) throw new AppError("Customer files remain private until every item in this tier has a Vendor and Unit Price", 409);
        return tx.iravyaServiceOfferAttachment.create({
          data: { requestId, tier, displayName: path.basename(file.originalname).slice(0, 200), storedPath: relativePath, mimeType: file.mimetype, fileSizeBytes: file.size, publishedAt: hasCompleteItemQuote || legacyOffer?.showToCustomer ? new Date() : null },
        });
      });
    } catch (error) {
      await fs.rm(absolutePath, { force: true });
      throw error;
    }
  },

  async getPlatformOfferAttachmentPath(requestId: string, attachmentId: string) {
    const attachment = await prisma.iravyaServiceOfferAttachment.findFirst({
      where: { id: attachmentId, requestId, request: { is: { status: { in: platformVisibleRequestStatuses } } } },
    });
    if (!attachment) throw new AppError("Offer attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR, "procurement", "offers");
    const absolute = path.resolve(UPLOAD_BASE_DIR, attachment.storedPath);
    if (!absolute.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid offer attachment path", 400);
    return { filePath: absolute, displayName: attachment.displayName, mimeType: attachment.mimeType };
  },

  async getBuyerOfferAttachment(requestId: string, tier: IravyaOfferTier, attachmentId: string, organizationId: string) {
    const request = await toRequest(requestId, organizationId);
    const subscription = await activeSubscription(organizationId);
    if (!offerTiersForSubscription(subscription.tier).includes(tier)) throw new AppError("Offer attachment not found", 404);
    const attachment = await prisma.iravyaServiceOfferAttachment.findFirst({ where: { id: attachmentId, requestId, tier, publishedAt: { not: null } } });
    const itemCount = await prisma.iravyaServiceRequestItem.count({ where: { requestId } });
    const pricedOffers = await prisma.iravyaServiceItemOffer.findMany({
      where: { tier, requestItem: { requestId } },
      select: { financialModel: true, vendorId: true },
    });
    const pricedItemCount = pricedOffers.filter((offer) => offer.financialModel === IravyaOfferFinancialModel.SHARED_UNIT_PRICE && offer.vendorId).length;
    const hasCompleteItemQuote = itemCount > 0 && pricedItemCount === itemCount && request.quoteTiers.includes(tier);
    if (!attachment || (!hasCompleteItemQuote && !request.offers.some((offer) => offer.tier === tier && offer.showToCustomer))) throw new AppError("Offer attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR, "procurement", "offers");
    const filePath = path.resolve(UPLOAD_BASE_DIR, attachment.storedPath);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid offer attachment path", 400);
    return { filePath, displayName: attachment.displayName, mimeType: attachment.mimeType };
  },

  async selectOffer(id: string, tier: IravyaOfferTier, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const selection = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-subscription-sync`}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`iravya-offer-request:${id}`}))`;
      const subscription = await tx.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
      const now = new Date();
      if (!subscription || subscription.status !== "ACTIVE" || subscription.startsAt > now || (subscription.endsAt && subscription.endsAt < now)) {
        throw new AppError("Iravya Procurement is not active for this organization", 403);
      }
      if (!offerTiersForSubscription(subscription.tier).includes(tier)) {
        throw new AppError("This service tier is no longer included in the customer's subscription", 403);
      }
      const request = await tx.iravyaServiceRequest.findFirst({ where: { id, organizationId }, include: requestInclude });
      if (!request) throw new AppError("Service request not found", 404);
      if (request.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") throw new AppError("Only the requester or a procurement admin can select an offer", 403);
      const retrying = request.status === IravyaRequestStatus.OFFER_SELECTED && request.selectedTier === tier;
      if (request.status !== IravyaRequestStatus.RESPONSE_RECEIVED && !retrying) throw new AppError("No offer is ready to select", 409);
      const hasAnyItemOffer = request.items.some((item) => item.tierOffers.length > 0);
      const hasCompleteItemTier = hasSelectableBuyerOfferTier(request.items, tier);
      if (hasAnyItemOffer ? !hasCompleteItemTier : !request.offers.some((offer) => offer.tier === tier && offer.showToCustomer)) throw new AppError("Selected offer not found", 404);
      const tierOffers = hasAnyItemOffer
        ? request.items.map((item) => item.tierOffers.find((offer) => offer.tier === tier)!)
        : [];
      const selectedSourceIds = tierOffers.flatMap((offer) => offer.sourceSourcingId ? [offer.sourceSourcingId] : []);
      const selectedSources = selectedSourceIds.length ? await tx.iravyaVendorSourcing.findMany({
        where: { id: { in: selectedSourceIds }, status: "SUBMITTED", OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
        select: { id: true, requestItemId: true, vendorId: true, unitPrice: true, quantityOffered: true, discountAmount: true, shippingAmount: true, currency: true, productDetails: true, leadTimeDays: true, requestItem: { select: { quantity: true } } },
      }) : [];
      const selectedSourceById = new Map(selectedSources.map((source) => [source.id, source]));
      const invalidSelectedSource = tierOffers.some((offer, index) => {
        if (!offer.sourceSourcingId) return false;
        const source = selectedSourceById.get(offer.sourceSourcingId);
        return !source || !source.unitPrice || source.requestItemId !== request.items[index]?.id || source.quantityOffered.lt(request.items[index]!.quantity) || source.currency !== offer.currency;
      });
      if (selectedSources.length !== new Set(selectedSourceIds).size || invalidSelectedSource) {
        throw new AppError("A linked vendor quote is no longer submitted or has expired. Refresh the offers before selection.", 409);
      }
      if (retrying) return { request, newlySelected: false, createdPurchaseOrders: [] as Array<{ id: string; poCode: string }> };
      const hasCompleteFulfillmentMapping = hasAnyItemOffer && request.items.every((item, index) => Boolean(tierOffers[index]?.sourceSourcingId || tierOffers[index]?.vendorId || item.fulfillmentVendorId));
      if (hasAnyItemOffer && !hasCompleteFulfillmentMapping) {
        throw new AppError("Assign an active fulfilment vendor or link an eligible vendor quote for every selected item", 409);
      }
      const changed = await tx.iravyaServiceRequest.updateMany({
        where: { id, organizationId, status: IravyaRequestStatus.RESPONSE_RECEIVED },
        data: { status: IravyaRequestStatus.OFFER_SELECTED, selectedTier: tier, selectedAt: now },
      });
      if (changed.count !== 1) throw new AppError("This request changed before the offer could be selected", 409);
      const selectedRequest = await tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });
      const createdPurchaseOrders: Array<{ id: string; poCode: string }> = [];
      if (hasCompleteFulfillmentMapping) {
        const fulfillmentItems = selectedRequest.items;
        const groups = new Map<string, { vendorId: string; currency: string; items: typeof fulfillmentItems }>();
        for (const item of fulfillmentItems) {
          const selectedOffer = item.tierOffers.find((candidate) => candidate.tier === tier);
          if (!selectedOffer) throw new AppError(`The selected offer for ${item.itemName} is missing`, 409);
          const source = selectedOffer.sourceSourcingId ? selectedSourceById.get(selectedOffer.sourceSourcingId) : undefined;
          const vendorId = source?.vendorId ?? selectedOffer.vendorId ?? item.fulfillmentVendorId;
          if (!vendorId) throw new AppError("A vendor is missing for one or more items", 409);
          const vendor = await prismaUnscoped.vendor.findFirst({
            where: {
              id: vendorId,
              status: VendorStatus.ACTIVE,
              isIravyaProcurementOnly: true,
              organization: { deletedAt: null, isIravyaVendorTenant: true },
              iravyaCatalogCategories: { some: { category: { name: item.category, isActive: true, catalog: { name: selectedRequest.industry, isActive: true } } } },
            },
            select: { id: true },
          });
          if (!vendor) throw new AppError(`The fulfillment vendor for ${item.itemName} is no longer active or eligible`, 409);
          const key = `${vendorId}:${source?.currency ?? selectedOffer.currency}`;
          const group = groups.get(key) ?? { vendorId, currency: source?.currency ?? selectedOffer.currency, items: [] };
          group.items.push(item);
          groups.set(key, group);
        }
        for (const { vendorId, currency, items } of groups.values()) {
          const lines = items.map((item) => {
            const selectedOffer = item.tierOffers.find((candidate) => candidate.tier === tier);
            if (!selectedOffer) throw new AppError(`The selected offer for ${item.itemName} is missing`, 409);
            const quantity = new Prisma.Decimal(item.quantity.toString());
            const source = selectedOffer.sourceSourcingId ? selectedSourceById.get(selectedOffer.sourceSourcingId) : undefined;
            const gstInclusive = selectedOffer.gstInclusive ?? false;
            if (source?.unitPrice) {
              const offeredQuantity = new Prisma.Decimal(source.quantityOffered.toString());
              const goodsSubtotal = new Prisma.Decimal(source.unitPrice.toString()).mul(offeredQuantity);
              const preTaxTotal = goodsSubtotal.sub(source.discountAmount).add(source.shippingAmount);
              if (preTaxTotal.isNegative() || offeredQuantity.lte(0)) throw new AppError("The linked vendor quote has invalid net terms", 409);
              const taxableAmount = preTaxTotal.mul(quantity).div(offeredQuantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              const unitPrice = taxableAmount.div(quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              return { itemName: item.itemName, itemDescription: [item.specification, source.productDetails].filter(Boolean).join("\n\n") || null, quantity, uom: item.unit, unitPrice, gstPercent: new Prisma.Decimal(0), gstInclusive, discountPercent: 0, lineTotal: taxableAmount, taxableAmount };
            }
            const unitPrice = new Prisma.Decimal(selectedOffer.price.toString());
            const lineTotal = unitPrice.mul(quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
            return {
              itemName: item.itemName,
              itemDescription: [item.specification, item.supplierDescription].filter(Boolean).join("\n\n") || null,
              quantity,
              uom: item.unit,
              unitPrice,
              gstPercent: new Prisma.Decimal(0),
              gstInclusive,
              discountPercent: 0,
              lineTotal,
              taxableAmount: lineTotal,
            };
          });
          const subtotalAmount = lines.reduce((sum, line) => sum.plus(line.taxableAmount), new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          const netPayableAmount = lines.reduce((sum, line) => sum.plus(line.lineTotal), new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          const totalGstAmount = netPayableAmount.minus(subtotalAmount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          const poCode = await generatePoCode();
          const createdPo = await tx.purchaseOrder.create({
            data: {
              poCode, organizationId, vendorId, origin: "IRAVYA", iravyaRequestId: id, iravyaSelectedTier: tier,
              subtotalAmount, totalGstAmount, netPayableAmount, currency,
              status: "DRAFT", expectedDeliveryDate: selectedRequest.requiredBy ?? undefined,
              shippingSameAsBilling: false, shippingAddress: selectedRequest.deliveryLocation,
              internalNotes: `Created from ${selectedRequest.requestCode} after customer acceptance of ${tier}. Vendor PO cost is private procurement data.`,
              lineItems: { create: lines.map(({ taxableAmount: _taxableAmount, ...line }) => line) },
            },
            select: { id: true, poCode: true },
          });
          createdPurchaseOrders.push(createdPo);
        }
        const awardedSourceIds = tierOffers.flatMap((offer) => offer.sourceSourcingId ? [offer.sourceSourcingId] : []);
        if (awardedSourceIds.length) {
          await tx.iravyaVendorSourcing.updateMany({ where: { id: { in: awardedSourceIds } }, data: { status: "AWARDED" } });
          await tx.iravyaVendorSourcing.updateMany({ where: { requestItem: { requestId: id }, id: { notIn: awardedSourceIds }, status: "SUBMITTED" }, data: { status: "NOT_SELECTED" } });
        }
      }
      return { request: await tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id }, include: requestInclude }), newlySelected: true, createdPurchaseOrders };
    });
    const request = selection.request;
    if (selection.newlySelected) recordRequestEvent(AUDIT.IRAVYA_OFFER_SELECTED, request, actor, {
      tier,
      draftPurchaseOrders: selection.createdPurchaseOrders.map(({ poCode }) => poCode),
    });
    return { ...await toRequest(id, actor.organizationId!), createdPurchaseOrders: selection.createdPurchaseOrders };
  },

  async configureSubscription(organizationId: string, dto: ConfigureSubscriptionDtoType) {
    const activeCatalogs = await prismaUnscoped.iravyaIndustryCatalog.findMany({ where: { name: { in: dto.catalogIndustries }, isActive: true }, select: { name: true } });
    if (activeCatalogs.length !== new Set(dto.catalogIndustries).size) {
      throw new AppError("One or more industry catalogs are not recognized", 400);
    }
    if (dto.defaultIndustry !== dto.catalogIndustries[0]) {
      throw new AppError("The company's default industry must match its single enabled catalog", 400);
    }
    const tierDefaultRequestLimit = { TRIAL: 5, SILVER: 15, GOLD: 25, PLATINUM: 50, DIAMOND: 50 } as const;
    const monthlyRequestLimit = dto.monthlyRequestLimit === undefined
      ? tierDefaultRequestLimit[dto.tier]
      : dto.monthlyRequestLimit;
    const refreshableStatuses: IravyaRequestStatus[] = [
      IravyaRequestStatus.DRAFT,
      IravyaRequestStatus.PENDING_APPROVAL,
      IravyaRequestStatus.APPROVED,
      IravyaRequestStatus.CHANGES_REQUESTED,
      IravyaRequestStatus.DELIVERY_FAILED,
      IravyaRequestStatus.SENT_TO_RIPL,
      IravyaRequestStatus.RESPONSE_RECEIVED,
    ];
    return prisma.$transaction(async (tx) => {
      // Selection uses the same lock, so a downgrade and an offer award cannot pass
      // each other's subscription check concurrently.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-subscription-sync`}))`;
      const existingSubscription = await tx.iravyaProcurementSubscription.findUnique({
        where: { organizationId },
        select: { allowVendorNameVisibility: true },
      });
      const allowVendorNameVisibility = dto.allowVendorNameVisibility ?? existingSubscription?.allowVendorNameVisibility ?? false;
      if (dto.tier === IravyaProcurementTier.TRIAL && allowVendorNameVisibility) {
        throw new AppError("Vendor name visibility is available on paid subscriptions only", 400);
      }
      const subscription = await tx.iravyaProcurementSubscription.upsert({
        where: { organizationId },
        create: { organizationId, ...dto, monthlyRequestLimit, allowVendorNameVisibility },
        update: { ...dto, monthlyRequestLimit, allowVendorNameVisibility },
      });
      if (!subscription.allowVendorNameVisibility) {
        await tx.iravyaServiceItemOffer.updateMany({
          where: { requestItem: { request: { organizationId } } },
          data: { showVendorName: false },
        });
      }
      const availableOfferTiers = offerTiersForSubscription(subscription.tier);
      await tx.iravyaServiceRequest.updateMany({
        where: { organizationId, status: { in: refreshableStatuses } },
        data: { availableOfferTiers },
      });
      return subscription;
    });
  },
};
