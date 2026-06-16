/**
 * Builds domain modules from the monolithic bid module.
 * Run: node scripts/build-domain-modules.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const bidDir = path.join(root, "src/modules/bid");
const modulesDir = path.join(root, "src/modules");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function write(relPath, content) {
  const full = path.join(root, relPath);
  ensureDir(path.dirname(full));
  fs.writeFileSync(full, content);
}

function extractBetween(content, startMarker, endMarker) {
  const startIdx = content.indexOf(startMarker);
  if (startIdx === -1) return "";
  const endIdx = endMarker
    ? content.indexOf(endMarker, startIdx + startMarker.length)
    : -1;
  if (endIdx === -1) return content.slice(startIdx);
  return content.slice(startIdx, endIdx);
}

function extractRepoConst(section, constName) {
  const match = section.match(
    new RegExp(`const ${constName} = \\{([\\s\\S]*?)\\};\\s*\\n`, "m"),
  );
  if (!match) return section;
  return `export ${section.trim().replace(`const ${constName}`, `export const ${constName}`)}`;
}

const repoContent = fs.readFileSync(path.join(bidDir, "repository.mts"), "utf8");
const serviceContent = fs.readFileSync(path.join(bidDir, "service.mts"), "utf8");
const controllerContent = fs.readFileSync(
  path.join(bidDir, "controller.mts"),
  "utf8",
);
const dtoContent = fs.readFileSync(path.join(bidDir, "dto.mts"), "utf8");
const ifaceContent = fs.readFileSync(path.join(bidDir, "interface.mts"), "utf8");

// ── Shared dto primitives ────────────────────────────────────────────────────
write(
  "src/modules/shared/dto/primitives.dto.mts",
  `import { z } from "zod";
import { fileUrlSchemaMessage, isAllowedFileUrl } from "@/utils/fileUrl.mts";

export const cuidField = (label: string) => z.cuid(\`Invalid \${label} format\`);

export const fileUrlField = () =>
  z
    .string()
    .min(1, "fileUrl is required")
    .max(1000, "fileUrl is too long")
    .refine(isAllowedFileUrl, { message: fileUrlSchemaMessage });

export const positiveDecimal = (label: string) =>
  z
    .number({ message: \`\${label} must be a number\` })
    .positive(\`\${label} must be greater than 0\`);

export const nonNegativeDecimal = (label: string) =>
  z
    .number({ message: \`\${label} must be a number\` })
    .nonnegative(\`\${label} cannot be negative\`);

export const isoDate = (label: string) =>
  z.coerce.date({ message: \`\${label} must be a valid ISO date\` });
`,
);

// ── RFQ ──────────────────────────────────────────────────────────────────────
const rfqRepoSection = extractBetween(
  repoContent,
  "const rfqRepository = {",
  "// QUOTATION REPOSITORY",
).replace("const rfqRepository", "export const rfqRepository");

write(
  "src/modules/rfq/repository.mts",
  `import { prisma } from "@/lib/prisma.mts";
import {
  RFQ_DETAIL_SELECT,
  TIMER_SELECT,
} from "@/modules/shared/prisma/selects.mts";
import type {
  CreateRfqPayload,
  UpdateRfqPayload,
  AwardRfqPayload,
  ReopenBiddingPayload,
} from "./types.mts";
import type {
  RfqListQueryDtoType,
  AddRfqAttachmentDtoType,
  VendorInvitationsQueryDtoType,
} from "./dto.mts";

${rfqRepoSection.trim()}
`,
);

const rfqServiceSection = extractBetween(
  serviceContent,
  "class RfqService {",
  "class QuotationService",
);

write(
  "src/modules/rfq/service.mts",
  `import { AppError } from "@/middlewares/error.middleware.mts";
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
} from "./dto.mts";

class RfqService {
${rfqServiceSection.trim()}
}

export const rfqService = new RfqService();
`,
);

const rfqControllerSection = extractBetween(
  controllerContent,
  "export const rfqController = {",
  "export const quotationController",
);

write(
  "src/modules/rfq/controller.mts",
  `import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { rfqService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const rfqController = {
${rfqControllerSection.trim().replace(/^export const rfqController = \{/, "").replace(/\};?\s*$/, "")}
};

// Wrap handlers with asyncHandler
for (const key of Object.keys(rfqController) as (keyof typeof rfqController)[]) {
  const handler = rfqController[key] as (req: Request, res: Response) => Promise<void>;
  (rfqController as Record<string, unknown>)[key] = asyncHandler(async (req, res) => {
    await handler(req, res, () => undefined);
  });
}
`,
);

// Fix rfq controller - the wrap approach won't work well with existing try/catch. Let me simplify.
write(
  "src/modules/rfq/controller.mts",
  `import type { Request, Response } from "express";
import asyncHandler from "@/lib/asyncHandler.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import HttpResponse from "@/utils/response.mts";
import { rfqService } from "./service.mts";

function actor(req: Request): JWTPayload {
  if (!req.user) throw new AppError("Unauthorized", 401);
  return req.user as JWTPayload;
}

export const rfqController = {
  listRfqs: asyncHandler(async (req, res) => {
    const query = req.parsedQuery ?? req.query;
    const data = await rfqService.listRfqs(query as never, actor(req));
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
    const { rfqId, id } = (req.parsedParams ?? req.params) as {
      rfqId: string;
      id: string;
    };
    await rfqService.deleteAttachment(rfqId, id, actor(req));
    HttpResponse.ok(res, { deleted: true }, "Attachment deleted successfully");
  }),
  upsertLineItems: asyncHandler(async (req, res) => {
    const { id } = (req.parsedParams ?? req.params) as { id: string };
    const data = await rfqService.upsertLineItems(id, req.body, actor(req));
    HttpResponse.ok(res, data, "Line items synchronized successfully");
  }),
};
`,
);

console.log("RFQ module written. Run full script for remaining modules...");
