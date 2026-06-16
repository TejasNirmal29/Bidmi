/**
 * Wires split domain modules with imports, exports, DTOs, routes, and bid composer.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const bidDir = path.join(root, "src/modules/bid");

function write(rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function exportConst(body, name) {
  return body.replace(`const ${name} = {`, `export const ${name} = {`);
}

function wrapService(body, className, exportName, imports) {
  return `${imports}

${body.trim()}

export const ${exportName} = new ${className}();
`;
}

function stripAutoHeader(content) {
  return content.replace(/^\/\/ Auto-split[^\n]*\n/, "");
}

// ── DTO splits from bid/dto.mts ─────────────────────────────────────────────
const dtoFull = read("src/modules/bid/dto.mts");
const primitives = `import { z } from "zod";
import { fileUrlSchemaMessage, isAllowedFileUrl } from "@/utils/fileUrl.mts";

const cuidField = (label: string) => z.cuid(\`Invalid \${label} format\`);
const fileUrlField = () =>
  z.string().min(1).max(1000).refine(isAllowedFileUrl, { message: fileUrlSchemaMessage });
const positiveDecimal = (label: string) =>
  z.number({ message: \`\${label} must be a number\` }).positive(\`\${label} must be greater than 0\`);
const nonNegativeDecimal = (label: string) =>
  z.number({ message: \`\${label} must be a number\` }).nonnegative(\`\${label} cannot be negative\`);
const isoDate = (label: string) =>
  z.coerce.date({ message: \`\${label} must be a valid ISO date\` });
`;

function extractDtoSection(start, end) {
  const s = dtoFull.indexOf(start);
  if (s === -1) return "";
  const e = end ? dtoFull.indexOf(end, s) : dtoFull.length;
  return dtoFull.slice(s, e === -1 ? dtoFull.length : e);
}

write(
  "src/modules/rfq/dto.mts",
  `${primitives}
export {
  IdParamDto,
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("const RfqLineItemInputDto", "// QUOTATION")}
${extractDtoSection("export const RfqListQueryDto", "// RFQ LINE ITEMS")}
${extractDtoSection("export const UpsertRfqLineItemsDto", "// RFQ ATTACHMENT")}
${extractDtoSection("export const AddRfqAttachmentDto", "// QUOTATION")}
`.replace("// QUOTATION", "").replace("export const AddRfqAttachmentDto", "export const AddRfqAttachmentDto").slice(0, -1),
);

// Simpler: copy full dto sections manually via script sections
const rfqDto = `${primitives}
export {
  IdParamDto,
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("const RfqLineItemInputDto =", "// RFQ LINE ITEMS")}
${extractDtoSection("// RFQ LINE ITEMS", "// RFQ ATTACHMENT")}
${extractDtoSection("// RFQ ATTACHMENT", "// QUOTATION")}
`;
write("src/modules/rfq/dto.mts", rfqDto);

write(
  "src/modules/quotation/dto.mts",
  `${primitives}
export {
  IdParamDto,
  RfqIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// QUOTATION", "// NEGOTIATION")}
${extractDtoSection("export const VendorQuotationsQueryDto", "// AUDIT LOG")}
`,
);

write(
  "src/modules/negotiation/dto.mts",
  `${primitives}
export {
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// NEGOTIATION", "// CLARIFICATION")}
`,
);

write(
  "src/modules/clarification/dto.mts",
  `${primitives}
export {
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  RfqIdParamDtoType,
  RfqAndIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// CLARIFICATION", "// PRICE REVISION")}
`,
);

write(
  "src/modules/price-revision/dto.mts",
  `${primitives}
export { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// PRICE REVISION", "// BID RANKING")}
`,
);

write(
  "src/modules/bid-ranking/dto.mts",
  `${primitives}
export { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// BID RANKING", "// PURCHASE ORDER")}
`,
);

write(
  "src/modules/purchase-order/dto.mts",
  `${primitives}
export {
  IdParamDto,
  RfqIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// PURCHASE ORDER", "// VENDOR DASHBOARD QUERIES")}
`,
);

write(
  "src/modules/vendor/dto.mts",
  `${primitives}
export { VendorListQueryDto } from "@/modules/bid/dto.mts";
export type { VendorListQueryDtoType } from "@/modules/bid/dto.mts";
export {
  VendorInvitationsQueryDto,
  VendorQuotationsQueryDto,
} from "@/modules/quotation/dto.mts";
export type {
  VendorInvitationsQueryDtoType,
  VendorQuotationsQueryDtoType,
} from "@/modules/quotation/dto.mts";
`,
);

write(
  "src/modules/audit/dto.mts",
  `${primitives}
export { RfqIdParamDto } from "@/modules/shared/dto/params.dto.mts";
export type { RfqIdParamDtoType } from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// AUDIT LOG", "")}
`,
);

// Fix vendor dto - VendorInvitationsQueryDto should be in vendor dto
write(
  "src/modules/vendor/dto.mts",
  `${primitives}
${extractDtoSection("export const VendorListQueryDto", "// AUDIT LOG").replace("export const VendorQuotationsQueryDto", "// moved to quotation")}
`.replace("// moved to quotation\n", ""),
);

// Add VendorInvitationsQueryDto to vendor dto properly
const vendorDtoContent = `${primitives}
${extractDtoSection("export const VendorListQueryDto", "// AUDIT LOG")}
`;
write("src/modules/vendor/dto.mts", vendorDtoContent);

// Fix quotation dto to include VendorQuotationsQueryDto only
const quotationDtoFixed = `${primitives}
export {
  IdParamDto,
  RfqIdParamDto,
} from "@/modules/shared/dto/params.dto.mts";
export type {
  IdParamDtoType,
  RfqIdParamDtoType,
} from "@/modules/shared/dto/params.dto.mts";

${extractDtoSection("// QUOTATION", "// NEGOTIATION")}
${extractDtoSection("export const VendorQuotationsQueryDto", "// AUDIT LOG")}
`;
write("src/modules/quotation/dto.mts", quotationDtoFixed);

// ── Types splits ──────────────────────────────────────────────────────────────
const ifaceFull = read("src/modules/bid/interface.mts");
function extractIface(start, end) {
  const s = ifaceFull.indexOf(start);
  if (s === -1) return "";
  const e = end ? ifaceFull.indexOf(end, s) : ifaceFull.length;
  return ifaceFull.slice(s, e === -1 ? ifaceFull.length : e);
}

write("src/modules/rfq/types.mts", extractIface("// RFQ", "// QUOTATION"));
write("src/modules/quotation/types.mts", extractIface("// QUOTATION", "// NEGOTIATION"));
write("src/modules/negotiation/types.mts", extractIface("// NEGOTIATION", "// CLARIFICATION"));
write("src/modules/clarification/types.mts", extractIface("// CLARIFICATION", "// PRICE REVISION"));
write("src/modules/price-revision/types.mts", extractIface("// PRICE REVISION", "// PURCHASE ORDER"));
write("src/modules/purchase-order/types.mts", extractIface("// PURCHASE ORDER", ""));

// ── Repositories ──────────────────────────────────────────────────────────────
const rfqRepoBody = exportConst(
  stripAutoHeader(read("src/modules/rfq/repository.mts")).replace(
    "// RFQ REPOSITORY\n// ─────────────────────────────────────────────────────────────────────────────\n\n",
    "",
  ),
  "rfqRepository",
);
write(
  "src/modules/rfq/repository.mts",
  `import { prisma } from "@/lib/prisma.mts";
import { RFQ_DETAIL_SELECT, TIMER_SELECT } from "@/modules/shared/prisma/selects.mts";
import type {
  CreateRfqPayload,
  UpdateRfqPayload,
  AwardRfqPayload,
  ReopenBiddingPayload,
} from "./types.mts";
import type { RfqListQueryDtoType, AddRfqAttachmentDtoType, VendorInvitationsQueryDtoType } from "./dto.mts";

${rfqRepoBody}
`,
);

const quotationRepoBody = exportConst(
  stripAutoHeader(read("src/modules/quotation/repository.mts")).replace(
    /\/\/ QUOTATION REPOSITORY[\s\S]*?\n\n/,
    "",
  ),
  "quotationRepository",
);
write(
  "src/modules/quotation/repository.mts",
  `import { prisma } from "@/lib/prisma.mts";
import {
  QUOTATION_SELECT,
  mapLinesToCreate,
} from "@/modules/shared/prisma/selects.mts";
import type {
  CreateQuotationPayload,
  ReviseQuotationPayload,
} from "./types.mts";
import type {
  VendorQuotationsQueryDtoType,
  AddQuotationDocumentDtoType,
} from "./dto.mts";

${quotationRepoBody}

// Buyer: list all quotations on an RFQ
quotationRepository.findByRfq = async function findByRfq(rfqId: string) {
  return prisma.quotation.findMany({
    where: { rfqId },
    select: QUOTATION_SELECT,
    orderBy: { updatedAt: "desc" },
  });
};
`,
);

// Fix quotation repo - can't assign to const after export. Add findByRfq inside the object instead.
const quotationRepoRaw = stripAutoHeader(read("src/modules/quotation/repository.mts"))
  .replace(/\/\/ QUOTATION REPOSITORY[\s\S]*?\n\n/, "")
  .replace("const quotationRepository", "export const quotationRepository")
  .replace(
    "  async deleteDocument(id: string) {",
    `  async findByRfq(rfqId: string) {
    return prisma.quotation.findMany({
      where: { rfqId },
      select: QUOTATION_SELECT,
      orderBy: { updatedAt: "desc" },
    });
  },

  async deleteDocument(id: string) {`,
  );

write(
  "src/modules/quotation/repository.mts",
  `import { prisma } from "@/lib/prisma.mts";
import {
  QUOTATION_SELECT,
  mapLinesToCreate,
} from "@/modules/shared/prisma/selects.mts";
import type {
  CreateQuotationPayload,
  ReviseQuotationPayload,
} from "./types.mts";
import type {
  VendorQuotationsQueryDtoType,
  AddQuotationDocumentDtoType,
} from "./dto.mts";

${quotationRepoRaw}
`,
);

// Wire remaining repositories similarly
const repoDomains = [
  {
    name: "negotiation",
    imports: `import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { SendNegotiationMessagePayload } from "./types.mts";
import type { OpenNegotiationDtoType, CloseNegotiationDtoType } from "./dto.mts";`,
    constName: "negotiationRepository",
    extraMethod: `  async findByRfq(rfqId: string) {
    return prisma.negotiation.findMany({
      where: { rfqId },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        roundNumber: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        messages: {
          select: {
            id: true,
            authorType: true,
            messageText: true,
            attachmentUrl: true,
            sentAt: true,
            authorUser: { select: { id: true, name: true } },
          },
          orderBy: { sentAt: "asc" },
        },
      },
      orderBy: [{ roundNumber: "asc" }, { createdAt: "asc" }],
    });
  },

  `,
    insertBefore: "  async open(",
  },
  {
    name: "clarification",
    imports: `import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { AnswerClarificationPayload } from "./types.mts";
import type { AskClarificationDtoType } from "./dto.mts";`,
    constName: "clarificationRepository",
  },
  {
    name: "price-revision",
    imports: `import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { RequestPriceRevisionPayload } from "./types.mts";`,
    constName: "priceRevisionRepository",
  },
  {
    name: "bid-ranking",
    imports: `import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { SaveBidRankingsDtoType } from "./dto.mts";`,
    constName: "bidRankingRepository",
  },
  {
    name: "purchase-order",
    imports: `import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { AddPoDocumentDtoType } from "./dto.mts";`,
    constName: "purchaseOrderRepository",
  },
  {
    name: "audit",
    imports: `import { prisma } from "@/lib/prisma.mts";
import type { AuditLogQueryDtoType } from "./dto.mts";`,
    constName: "auditLogRepository",
    useShared: true,
  },
  {
    name: "vendor",
    imports: `// vendor repository lives in shared/repositories/vendor.repository.mts
export { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";`,
    skip: true,
  },
];

for (const d of repoDomains) {
  if (d.skip) {
    write(`src/modules/${d.name}/repository.mts`, d.imports + "\n");
    continue;
  }
  if (d.useShared) {
    write(
      `src/modules/${d.name}/repository.mts`,
      `export { auditLogRepository } from "@/modules/shared/repositories/audit.repository.mts";\n`,
    );
    continue;
  }
  let body = stripAutoHeader(read(`src/modules/${d.name}/repository.mts`));
  body = body.replace(/\/\/ [A-Z ].*REPOSITORY[\s\S]*?\n\n/, "");
  body = exportConst(body, d.constName);
  if (d.extraMethod && d.insertBefore) {
    body = body.replace(d.insertBefore, d.extraMethod + d.insertBefore);
  }
  write(`src/modules/${d.name}/repository.mts`, `${d.imports}\n\n${body}`);
}

// vendor repo re-export
write(
  "src/modules/vendor/repository.mts",
  `export { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
export { rfqRepository } from "@/modules/rfq/repository.mts";
`,
);

console.log("Wiring phase 1 complete");
