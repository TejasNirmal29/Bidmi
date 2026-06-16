/**
 * Phase 2: wire services, controllers, validation, routes, index, bid composer.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

function write(rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function stripAutoHeader(content) {
  return content.replace(/^\/\/ Auto-split[^\n]*\n/, "").trim();
}

const serviceImports = {
  rfq: `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertAdmin,
  assertBuyerCanAward,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import {
  generateRfqCode,
  inviteEmailFire,
} from "@/modules/shared/lib/code-generators.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "./repository.mts";
import type {
  CreateRfqDtoType,
  UpdateRfqDtoType,
  RfqListQueryDtoType,
  ReopenBiddingDtoType,
  AwardRfqDtoType,
  CancelRfqDtoType,
  InviteVendorDtoType,
  AddRfqAttachmentDtoType,
  UpsertRfqLineItemsDtoType,
} from "./dto.mts";`,

  quotation: `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertVendor } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { generateQuotationCode } from "@/modules/shared/lib/code-generators.mts";
import { computeLineTotals } from "@/modules/shared/lib/quotation-math.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { priceRevisionRepository } from "@/modules/price-revision/repository.mts";
import { quotationRepository } from "./repository.mts";
import type {
  SubmitQuotationDtoType,
  WithdrawQuotationDtoType,
  AddQuotationDocumentDtoType,
  VendorQuotationsQueryDtoType,
} from "./dto.mts";`,

  negotiation: `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { negotiationRepository } from "./repository.mts";
import type {
  OpenNegotiationDtoType,
  SendNegotiationMessageDtoType,
  CloseNegotiationDtoType,
} from "./dto.mts";`,

  clarification: `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer, assertVendor } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { clarificationRepository } from "./repository.mts";
import type {
  AskClarificationDtoType,
  AnswerClarificationDtoType,
} from "./dto.mts";`,

  "price-revision": `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { priceRevisionRepository } from "./repository.mts";
import type { RequestPriceRevisionDtoType } from "./dto.mts";`,

  "bid-ranking": `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { bidRankingRepository } from "./repository.mts";
import type { SaveBidRankingsDtoType } from "./dto.mts";`,

  "purchase-order": `import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertBuyerCanAward,
  assertVendor,
} from "@/modules/shared/lib/guards.mts";
import { auditFire, notifyFire, activityFire } from "@/modules/shared/lib/side-effects.mts";
import { generatePoCode } from "@/modules/shared/lib/code-generators.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { quotationRepository } from "@/modules/quotation/repository.mts";
import { purchaseOrderRepository } from "./repository.mts";
import type {
  GeneratePurchaseOrderDtoType,
  AcknowledgePurchaseOrderDtoType,
  MarkDeliveredDtoType,
  AddPoDocumentDtoType,
} from "./dto.mts";`,

  vendor: `import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer, assertVendor } from "@/modules/shared/lib/guards.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import type {
  VendorInvitationsQueryDtoType,
  VendorListQueryDtoType,
} from "./dto.mts";`,

  audit: `import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertAdmin, assertBuyer } from "@/modules/shared/lib/guards.mts";
import { auditLogRepository } from "./repository.mts";
import type { AuditLogQueryDtoType } from "./dto.mts";`,
};

const serviceClasses = {
  rfq: { className: "RfqService", exportName: "rfqService" },
  quotation: { className: "QuotationService", exportName: "quotationService" },
  negotiation: {
    className: "NegotiationService",
    exportName: "negotiationService",
  },
  clarification: {
    className: "ClarificationService",
    exportName: "clarificationService",
  },
  "price-revision": {
    className: "PriceRevisionService",
    exportName: "priceRevisionService",
  },
  "bid-ranking": {
    className: "BidRankingService",
    exportName: "bidRankingService",
  },
  "purchase-order": {
    className: "PurchaseOrderService",
    exportName: "purchaseOrderService",
  },
  vendor: {
    className: "VendorService",
    exportName: "vendorService",
    merge: ["VendorDashboardService", "VendorDirectoryService"],
  },
  audit: { className: "AuditLogService", exportName: "auditLogService" },
};

for (const [name, meta] of Object.entries(serviceClasses)) {
  let body = stripAutoHeader(read(`src/modules/${name}/service.mts`));

  if (name === "vendor") {
    const dash = stripAutoHeader(
      read("src/modules/vendor/service.mts"),
    ).replace("class VendorDashboardService {", "");
    const dirBody = stripAutoHeader(read("src/modules/vendor/service.mts"));
    // vendor service file has VendorDashboardService only from split
    const dashContent = extractClassBody(
      read("src/modules/bid/service.mts"),
      "class VendorDashboardService",
      "class VendorDirectoryService",
    );
    const dirContent = extractClassBody(
      read("src/modules/bid/service.mts"),
      "class VendorDirectoryService",
      "class AuditLogService",
    );
    body = `class VendorService {
${dashContent}
${dirContent}
}`;
  } else if (name === "negotiation") {
    // add listByRfq method
    body = body.replace(
      "  async closeNegotiation(",
      `  async listByRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return negotiationRepository.findByRfq(rfqId);
  }

  async closeNegotiation(`,
    );
  } else if (name === "quotation") {
    body = body.replace(
      "  async listMyQuotations(",
      `  async listByRfq(rfqId: string, actor: JWTPayload) {
    const { assertBuyer } = await import("@/modules/shared/lib/guards.mts");
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return quotationRepository.findByRfq(rfqId);
  }

  async listMyQuotations(`,
    );
    // Fix dynamic import - use static
    body = body.replace(
      `  async listByRfq(rfqId: string, actor: JWTPayload) {
    const { assertBuyer } = await import("@/modules/shared/lib/guards.mts");
    assertBuyer(actor);`,
      `  async listByRfq(rfqId: string, actor: JWTPayload) {
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (actor.actorType !== "BUYER") throw new AppError("Forbidden: buyer access required", 403);`,
    );
    // Add assertBuyer to quotation imports instead
  }

  write(
    `src/modules/${name}/service.mts`,
    `${serviceImports[name]}

${body.trim()}

export const ${meta.exportName} = new ${meta.className}();
`.replace(
      meta.className === "VendorService"
        ? "class VendorDashboardService"
        : "XXXX",
      meta.className,
    ),
  );
}

function extractClassBody(content, startMarker, endMarker) {
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker, start);
  if (start === -1) return "";
  let body = content.slice(start, end === -1 ? content.length : end);
  body = body.replace(/^class \w+ \{\n/, "").replace(/\}\s*$/, "");
  return body.trim();
}

// Re-wire vendor and negotiation/quotation services properly
const vendorDash = extractClassBody(
  read("src/modules/bid/service.mts"),
  "class VendorDashboardService",
  "class VendorDirectoryService",
);
const vendorDir = extractClassBody(
  read("src/modules/bid/service.mts"),
  "class VendorDirectoryService",
  "class AuditLogService",
);

write(
  "src/modules/vendor/service.mts",
  `${serviceImports.vendor}

class VendorService {
${vendorDash}
${vendorDir}
}

export const vendorService = new VendorService();
export const vendorDashboardService = vendorService;
export const vendorDirectoryService = vendorService;
`,
);

const quotationBody = stripAutoHeader(read("src/modules/quotation/service.mts"));
write(
  "src/modules/quotation/service.mts",
  `${serviceImports.quotation.replace(
    'import { assertVendor } from "@/modules/shared/lib/guards.mts";',
    'import { assertVendor, assertBuyer } from "@/modules/shared/lib/guards.mts";',
  )}

${quotationBody.replace(
  "  async listMyQuotations(",
  `  async listByRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return quotationRepository.findByRfq(rfqId);
  }

  async listMyQuotations(`,
)}

export const quotationService = new QuotationService();
`,
);

const negotiationBody = stripAutoHeader(read("src/modules/negotiation/service.mts"));
write(
  "src/modules/negotiation/service.mts",
  `${serviceImports.negotiation}

${negotiationBody.replace(
  "  async closeNegotiation(",
  `  async listByRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    return negotiationRepository.findByRfq(rfqId);
  }

  async closeNegotiation(`,
)}

export const negotiationService = new NegotiationService();
`,
);

// Re-wire other services cleanly
for (const name of [
  "rfq",
  "clarification",
  "price-revision",
  "bid-ranking",
  "purchase-order",
  "audit",
]) {
  const meta = serviceClasses[name];
  const body = stripAutoHeader(read(`src/modules/${name}/service.mts`));
  write(
    `src/modules/${name}/service.mts`,
    `${serviceImports[name]}

${body}

export const ${meta.exportName} = new ${meta.className}();
`,
  );
}

// ── Controllers helper ────────────────────────────────────────────────────────
function makeController(moduleName, serviceImport, serviceName, handlers) {
  return `import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { ${serviceName} } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

${handlers}
`;
}

write(
  "src/modules/rfq/controller.mts",
  makeController(
    "rfq",
    "./service.mts",
    "rfqService",
    `export const rfqController = {
  listRfqs: asyncHandler(async (req, res) => {
    const data = await rfqService.listRfqs((req.parsedQuery ?? req.query) as never, actor(req));
    HttpResponse.ok(res, data, "RFQs fetched successfully");
  }),
  getRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.getRfq(id, actor(req));
    HttpResponse.ok(res, data, "RFQ fetched successfully");
  }),
  createRfq: asyncHandler(async (req, res) => {
    const data = await rfqService.createRfq(req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "RFQ created successfully");
  }),
  updateRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.updateRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ updated successfully");
  }),
  publishRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.publishRfq(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ published successfully");
  }),
  openBidding: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.openBidding(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "Bidding opened successfully");
  }),
  reopenBidding: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.reopenBidding(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Bidding reopened successfully");
  }),
  moveToEvaluation: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.moveToEvaluation(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ moved to evaluation successfully");
  }),
  awardRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.awardRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ awarded successfully");
  }),
  cancelRfq: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.cancelRfq(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "RFQ cancelled successfully");
  }),
  inviteVendor: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.inviteVendor(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Vendor invited successfully");
  }),
  addAttachment: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.addAttachment(id, req.body, actor(req));
    HttpResponse.created(res, data, "Attachment added successfully");
  }),
  deleteAttachment: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as { rfqId: string; id: string };
    await rfqService.deleteAttachment(rfqId, id, actor(req));
    HttpResponse.ok(res, { deleted: true }, "Attachment deleted successfully");
  }),
  upsertLineItems: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.upsertLineItems(id, req.body, actor(req));
    HttpResponse.ok(res, data, "Line items synchronized successfully");
  }),
};`,
  ),
);

write(
  "src/modules/quotation/controller.mts",
  makeController(
    "quotation",
    "./service.mts",
    "quotationService",
    `export const quotationController = {
  submitQuotation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.submitQuotation(rfqId, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Quotation submitted successfully");
  }),
  getQuotation: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await quotationService.getQuotation(id, actor(req));
    HttpResponse.ok(res, data, "Quotation fetched successfully");
  }),
  withdrawQuotation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.withdrawQuotation(rfqId, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Quotation withdrawn successfully");
  }),
  addDocument: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.addDocument(rfqId, req.body, actor(req));
    HttpResponse.created(res, data, "Document added to quotation successfully");
  }),
  listMyQuotations: asyncHandler(async (req, res) => {
    const data = await quotationService.listMyQuotations((req.parsedQuery ?? req.query) as never, actor(req));
    HttpResponse.ok(res, data, "Your quotations fetched successfully");
  }),
  listByRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await quotationService.listByRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "RFQ quotations fetched successfully");
  }),
};`,
  ),
);

write(
  "src/modules/negotiation/controller.mts",
  makeController(
    "negotiation",
    "./service.mts",
    "negotiationService",
    `export const negotiationController = {
  openNegotiation: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await negotiationService.openNegotiation(rfqId, req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Negotiation tracking initiated");
  }),
  sendMessage: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as { rfqId: string; id: string };
    const data = await negotiationService.sendMessage(rfqId, id, req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Negotiation message sent");
  }),
  closeNegotiation: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as { rfqId: string; id: string };
    const data = await negotiationService.closeNegotiation(rfqId, id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Negotiation closed successfully");
  }),
  listByRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await negotiationService.listByRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "Negotiations fetched successfully");
  }),
};`,
  ),
);

write(
  "src/modules/clarification/controller.mts",
  makeController(
    "clarification",
    "./service.mts",
    "clarificationService",
    `export const clarificationController = {
  askClarification: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await clarificationService.askClarification(rfqId, req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Clarification ticket created");
  }),
  answerClarification: asyncHandler(async (req, res) => {
    const { rfqId, id } = (req.parsedParams ?? req.params) as { rfqId: string; id: string };
    const data = await clarificationService.answerClarification(rfqId, id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Clarification answered successfully");
  }),
};`,
  ),
);

write(
  "src/modules/price-revision/controller.mts",
  makeController(
    "price-revision",
    "./service.mts",
    "priceRevisionService",
    `export const priceRevisionController = {
  requestRevision: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await priceRevisionService.requestRevision(rfqId, req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Price revision requested successfully");
  }),
};`,
  ),
);

write(
  "src/modules/bid-ranking/controller.mts",
  makeController(
    "bid-ranking",
    "./service.mts",
    "bidRankingService",
    `export const bidRankingController = {
  saveRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.saveRankings(rfqId, req.body, actor(req));
    HttpResponse.ok(res, data, "Bid rankings saved successfully");
  }),
  getRankings: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await bidRankingService.getRankings(rfqId, actor(req));
    HttpResponse.ok(res, data, "Bid rankings fetched successfully");
  }),
};`,
  ),
);

write(
  "src/modules/purchase-order/controller.mts",
  makeController(
    "purchase-order",
    "./service.mts",
    "purchaseOrderService",
    `export const purchaseOrderController = {
  generatePurchaseOrder: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await purchaseOrderService.generatePurchaseOrder(rfqId, req.body, actor(req), req.ip);
    HttpResponse.created(res, data, "Purchase Order compiled successfully");
  }),
  getPurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.getPurchaseOrder(id, actor(req));
    HttpResponse.ok(res, data, "Purchase Order fetched successfully");
  }),
  issuePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.issuePurchaseOrder(id, actor(req), req.ip);
    HttpResponse.ok(res, data, "Purchase Order issued successfully");
  }),
  acknowledgePurchaseOrder: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.acknowledgePurchaseOrder(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Purchase Order acknowledged successfully");
  }),
  markDelivered: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.markDelivered(id, req.body, actor(req), req.ip);
    HttpResponse.ok(res, data, "Delivery metrics logged successfully");
  }),
  addDocument: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await purchaseOrderService.addDocument(id, req.body, actor(req));
    HttpResponse.created(res, data, "Document pinned to Purchase Order");
  }),
  listMyPurchaseOrders: asyncHandler(async (req, res) => {
    const data = await purchaseOrderService.listMyPurchaseOrders(actor(req));
    HttpResponse.ok(res, data, "Vendor Purchase Orders fetched successfully");
  }),
};`,
  ),
);

write(
  "src/modules/vendor/controller.mts",
  makeController(
    "vendor",
    "./service.mts",
    "vendorService",
    `export const vendorDashboardController = {
  listInvitations: asyncHandler(async (req, res) => {
    const data = await vendorService.listInvitations((req.parsedQuery ?? req.query) as never, actor(req));
    HttpResponse.ok(res, data, "Vendor invitations compiled successfully");
  }),
  getAwardStatus: asyncHandler(async (req, res) => {
    const data = await vendorService.getAwardStatus(actor(req));
    HttpResponse.ok(res, data, "Award metrics compiled successfully");
  }),
};

export const vendorDirectoryController = {
  list: asyncHandler(async (req, res) => {
    const data = await vendorService.list((req.parsedQuery ?? req.query) as never, actor(req));
    HttpResponse.ok(res, data, "Vendors fetched successfully");
  }),
};`,
  ),
);

write(
  "src/modules/audit/controller.mts",
  makeController(
    "audit",
    "./service.mts",
    "auditLogService",
    `export const auditLogController = {
  list: asyncHandler(async (req, res) => {
    const data = await auditLogService.list((req.parsedQuery ?? req.query) as never, actor(req));
    HttpResponse.ok(res, data, "Global system logs fetched successfully");
  }),
  listForRfq: asyncHandler(async (req, res) => {
    const { rfqId } = (req.parsedParams ?? req.params) as { rfqId: string };
    const data = await auditLogService.listForRfq(rfqId, actor(req));
    HttpResponse.ok(res, data, "RFQ operational logs fetched successfully");
  }),
};`,
  ),
);

console.log("Phase 2 services/controllers done");
