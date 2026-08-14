import { prisma } from "@/lib/prisma.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { RFQ_DETAIL_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import {
  buildStyledWorkbook,
  type ExportColumn,
  type ExportSheet,
} from "@/utils/excelWorkbook.mts";
import { fmtDate, fmtDateOnly, fmtMoney, fmtNum } from "@/utils/exportFormat.mts";

type RfqExportRow = Awaited<ReturnType<typeof rfqRepository.findById>> & {};

function overviewColumns(): ExportColumn[] {
  return [
    { header: "Field", key: "field", width: 28 },
    { header: "Value", key: "value", width: 52 },
  ];
}

function rfqOverviewRows(rfq: NonNullable<RfqExportRow>) {
  return [
    { field: "RFQ Code", value: rfq.rfqCode },
    { field: "Title", value: rfq.title },
    { field: "Status", value: rfq.status },
    { field: "Category", value: rfq.category },
    { field: "Department", value: rfq.requestingDept },
    { field: "Project Reference", value: rfq.projectReference ?? "—" },
    { field: "Currency", value: rfq.currency },
    {
      field: "RFQ Budget",
      value:
        rfq.budgetAmount == null
          ? "—"
          : fmtMoney(rfq.budgetAmount, rfq.currency),
    },
    { field: "Delivery Location", value: rfq.deliveryLocation ?? "—" },
    { field: "Description", value: rfq.description ?? "—" },
    { field: "RFQ Type", value: rfq.rfqType },
    { field: "Vendor Selection", value: rfq.vendorSelectionMode },
    { field: "Current Round", value: rfq.currentBidRound ?? 1 },
    { field: "Submission Deadline", value: fmtDate(rfq.submissionDeadline) },
    { field: "Expected Delivery", value: fmtDateOnly(rfq.expectedDelivery) },
    { field: "Published At", value: fmtDate(rfq.publishedAt) },
    { field: "Evaluation Completed", value: fmtDate(rfq.evaluationCompletedAt) },
    { field: "Rankings Published", value: fmtDate(rfq.rankingsPublishedAt) },
    {
      field: "Leaderboard",
      value: rfq.leaderboardEnabled === false ? "Not Active" : "Active",
    },
    { field: "Awarded At", value: fmtDate(rfq.awardedAt) },
    {
      field: "Awarded Vendor",
      value: rfq.awardedVendor?.tradingName ?? "—",
    },
    {
      field: "Awarded Amount",
      value: fmtMoney(rfq.awardedAmount, rfq.currency),
    },
    { field: "Award Notes", value: rfq.awardNotes ?? "—" },
    { field: "Technical Weight", value: `${rfq.technicalScoreWeight ?? 40}%` },
    {
      field: "Commercial Weight",
      value: `${rfq.commercialScoreWeight ?? 60}%`,
    },
    { field: "Created By", value: rfq.createdBy?.name ?? "—" },
    { field: "Created At", value: fmtDate(rfq.createdAt) },
  ];
}

function buildSheetsFromRfq(rfq: NonNullable<RfqExportRow>): ExportSheet[] {
  const currency = rfq.currency ?? "INR";

  const lineItemRows = (rfq.lineItems ?? []).map((li) => ({
    rfqCode: rfq.rfqCode,
    lineCode: li.lineCode,
    name: li.name,
    description: li.description ?? "—",
    quantity: fmtNum(li.quantity, 3),
    uom: li.uom,
  }));

  const invitedRows = (rfq.invitedVendors ?? []).map((iv) => ({
    rfqCode: rfq.rfqCode,
    vendorCode: iv.vendor?.vendorCode ?? iv.vendorId ?? "—",
    vendorName: iv.vendor?.tradingName ?? "—",
    category: iv.vendor?.supplyCategory ?? "—",
    email: iv.vendor?.primaryEmail ?? "—",
    invitedAt: fmtDate(iv.invitedAt),
    firstViewedAt: fmtDate(iv.firstViewedAt),
  }));

  const quotationRows = (rfq.quotations ?? []).map((q) => ({
    rfqCode: rfq.rfqCode,
    quotationCode: q.quotationCode,
    vendor: q.vendor?.tradingName ?? "—",
    vendorCode: q.vendor?.vendorCode ?? "—",
    round: q.bidRoundNumber ?? 1,
    version: q.version,
    status: q.status,
    subtotal: fmtMoney(q.subtotalAmount, currency),
    gst: fmtMoney(q.totalGstAmount, currency),
    grandTotal: fmtMoney(q.grandTotal, currency),
    deliveryDays: q.deliveryLeadDays ?? "—",
    paymentTerms: q.paymentTerms ?? "—",
    warrantyMonths: q.warrantyMonths ?? "—",
    supportMonths: q.supportMonths ?? "—",
    submittedAt: fmtDate(q.submittedAt),
    technicalCompliant:
      q.isTechnicallyCompliant == null
        ? "—"
        : q.isTechnicallyCompliant
          ? "Yes"
          : "No",
    remarks: q.commercialRemarks ?? "—",
  }));

  const quotationLineRows: Record<string, unknown>[] = [];
  for (const q of rfq.quotations ?? []) {
    for (const line of q.lines ?? []) {
      quotationLineRows.push({
        rfqCode: rfq.rfqCode,
        quotationCode: q.quotationCode,
        vendor: q.vendor?.tradingName ?? "—",
        lineCode: line.rfqLineItem?.lineCode ?? "—",
        itemName: line.rfqLineItem?.name ?? "—",
        quantity: fmtNum(line.quantity, 3),
        unitPrice: fmtMoney(line.unitPrice, currency),
        gstPercent: fmtNum(line.gstPercent, 2),
        discountPercent: fmtNum(line.discountPercent, 2),
        freight: fmtMoney(line.freightAmount, currency),
        lineTotal: fmtMoney(line.lineTotal, currency),
        warrantyMonths: line.warrantyMonths ?? "—",
        brandOffered: line.brandOffered ?? "—",
        remarks: line.lineRemarks ?? "—",
      });
    }
  }

  const vendorName = (vendorId: string) => {
    const fromQuote = rfq.quotations?.find((q) => q.vendorId === vendorId)
      ?.vendor?.tradingName;
    if (fromQuote) return fromQuote;
    const fromInvite = rfq.invitedVendors?.find((iv) => iv.vendorId === vendorId)
      ?.vendor?.tradingName;
    return fromInvite ?? vendorId;
  };

  const rankingRows = (rfq.bidRankings ?? []).map((r) => ({
    rfqCode: rfq.rfqCode,
    vendor: vendorName(r.vendorId),
    rank: r.rankLabel,
    position: r.rankPosition ?? "—",
    quotedAmount: fmtMoney(r.quotedAmount, currency),
    technicalScore: r.technicalScore ?? "—",
    commercialScore: r.commercialScore ?? "—",
    totalScore: r.totalScore ?? "—",
    status: r.status,
    deliveryDays: r.deliveryDays ?? "—",
    warrantyMonths: r.warrantyMonths ?? "—",
    publishedAt: fmtDate(r.publishedAt),
    remarks: r.buyerRemarks ?? "—",
  }));

  const clarificationRows = (rfq.clarifications ?? []).map((c) => ({
    rfqCode: rfq.rfqCode,
    vendor: c.vendor?.tradingName ?? c.vendorId,
    status: c.status,
    question: c.questionText,
    answer: c.answerText ?? "—",
    visibleToAll: c.isVisibleToAllVendors ? "Yes" : "No",
    askedAt: fmtDate(c.askedAt),
    answeredAt: fmtDate(c.answeredAt),
  }));

  const priceRevisionRows = (rfq.priceRevisions ?? []).map((pr) => ({
    rfqCode: rfq.rfqCode,
    vendor: pr.vendor?.tradingName ?? pr.vendorId,
    status: pr.status,
    reason: pr.reasonText ?? "—",
    respondBy: fmtDate(pr.respondBy),
    requestedAt: fmtDate(pr.requestedAt),
  }));

  const negotiationRows: Record<string, unknown>[] = [];
  for (const n of rfq.negotiations ?? []) {
    for (const msg of n.messages ?? []) {
      negotiationRows.push({
        rfqCode: rfq.rfqCode,
        vendor: n.vendor?.tradingName ?? n.vendorId,
        round: n.roundNumber,
        threadStatus: n.status,
        authorType: msg.authorType,
        author: msg.authorUser?.name ?? "—",
        message: msg.messageText,
        sentAt: fmtDate(msg.sentAt),
      });
    }
    if (!(n.messages ?? []).length) {
      negotiationRows.push({
        rfqCode: rfq.rfqCode,
        vendor: n.vendor?.tradingName ?? n.vendorId,
        round: n.roundNumber,
        threadStatus: n.status,
        authorType: "—",
        author: "—",
        message: "—",
        sentAt: fmtDate(n.createdAt),
      });
    }
  }

  const poRows = (rfq.purchaseOrders ?? []).map((po) => ({
    rfqCode: rfq.rfqCode,
    poCode: po.poCode,
    vendor: po.vendor?.tradingName ?? po.vendorId,
    amount: fmtMoney(po.netPayableAmount, currency),
    status: po.status,
    issuedAt: fmtDate(po.issuedAt),
  }));

  const timelineRows = (rfq.activityFeed ?? []).map((ev) => ({
    rfqCode: rfq.rfqCode,
    event: ev.eventLabel,
    actor: ev.actorName ?? "—",
    detail: ev.eventDetail ?? "—",
    occurredAt: fmtDate(ev.occurredAt),
  }));

  const docReqRows = (rfq.documentRequirements ?? []).map((dr) => ({
    rfqCode: rfq.rfqCode,
    audience: dr.audience,
    documentType: dr.documentType,
    required: dr.isRequired ? "Yes" : "No",
    technical: dr.isTechnical ? "Yes" : "No",
  }));

  return [
    { name: "Overview", columns: overviewColumns(), rows: rfqOverviewRows(rfq) },
    {
      name: "Line Items",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Line Code", key: "lineCode" },
        { header: "Name", key: "name", width: 32 },
        { header: "Description", key: "description", width: 36 },
        { header: "Quantity", key: "quantity" },
        { header: "UOM", key: "uom" },
      ],
      rows: lineItemRows,
    },
    {
      name: "Invited Vendors",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Vendor Code", key: "vendorCode" },
        { header: "Vendor Name", key: "vendorName", width: 28 },
        { header: "Category", key: "category" },
        { header: "Email", key: "email", width: 28 },
        { header: "Invited At", key: "invitedAt" },
        { header: "First Viewed", key: "firstViewedAt" },
      ],
      rows: invitedRows,
    },
    {
      name: "Quotations",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Quotation Code", key: "quotationCode" },
        { header: "Vendor", key: "vendor", width: 24 },
        { header: "Round", key: "round" },
        { header: "Version", key: "version" },
        { header: "Status", key: "status" },
        { header: "Subtotal", key: "subtotal" },
        { header: "GST", key: "gst" },
        { header: "Grand Total", key: "grandTotal" },
        { header: "Delivery (days)", key: "deliveryDays" },
        { header: "Payment Terms", key: "paymentTerms" },
        { header: "Submitted At", key: "submittedAt" },
      ],
      rows: quotationRows,
    },
    {
      name: "Line Pricing",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Quotation", key: "quotationCode" },
        { header: "Vendor", key: "vendor", width: 22 },
        { header: "Line Code", key: "lineCode" },
        { header: "Item", key: "itemName", width: 28 },
        { header: "Qty", key: "quantity" },
        { header: "Unit Price", key: "unitPrice" },
        { header: "GST %", key: "gstPercent" },
        { header: "Discount %", key: "discountPercent" },
        { header: "Freight", key: "freight" },
        { header: "Line Total", key: "lineTotal" },
        { header: "Warranty (mo)", key: "warrantyMonths" },
        { header: "Brand", key: "brandOffered" },
      ],
      rows: quotationLineRows,
    },
    {
      name: "Rankings",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Rank", key: "rank" },
        { header: "Position", key: "position" },
        { header: "Quoted Amount", key: "quotedAmount" },
        { header: "Technical", key: "technicalScore" },
        { header: "Commercial", key: "commercialScore" },
        { header: "Total Score", key: "totalScore" },
        { header: "Status", key: "status" },
        { header: "Published At", key: "publishedAt" },
      ],
      rows: rankingRows,
    },
    {
      name: "Clarifications",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Vendor", key: "vendor" },
        { header: "Status", key: "status" },
        { header: "Question", key: "question", width: 40 },
        { header: "Answer", key: "answer", width: 40 },
        { header: "Asked At", key: "askedAt" },
      ],
      rows: clarificationRows,
    },
    {
      name: "Price Revisions",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Vendor", key: "vendor" },
        { header: "Status", key: "status" },
        { header: "Reason", key: "reason", width: 36 },
        { header: "Respond By", key: "respondBy" },
        { header: "Requested At", key: "requestedAt" },
      ],
      rows: priceRevisionRows,
    },
    {
      name: "Negotiations",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Vendor", key: "vendor" },
        { header: "Round", key: "round" },
        { header: "Thread Status", key: "threadStatus" },
        { header: "Author Type", key: "authorType" },
        { header: "Author", key: "author" },
        { header: "Message", key: "message", width: 48 },
        { header: "Sent At", key: "sentAt" },
      ],
      rows: negotiationRows,
    },
    {
      name: "Purchase Orders",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "PO Code", key: "poCode" },
        { header: "Vendor", key: "vendor" },
        { header: "Amount", key: "amount" },
        { header: "Status", key: "status" },
        { header: "Issued At", key: "issuedAt" },
      ],
      rows: poRows,
    },
    {
      name: "Document Requirements",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Audience", key: "audience" },
        { header: "Document Type", key: "documentType" },
        { header: "Required", key: "required" },
        { header: "Technical", key: "technical" },
      ],
      rows: docReqRows,
    },
    {
      name: "Timeline",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Event", key: "event", width: 28 },
        { header: "Actor", key: "actor" },
        { header: "Detail", key: "detail", width: 40 },
        { header: "Occurred At", key: "occurredAt" },
      ],
      rows: timelineRows,
    },
  ];
}

function mergeSheets(allSheets: ExportSheet[]): ExportSheet[] {
  const byName = new Map<string, ExportSheet>();

  for (const sheet of allSheets) {
    const existing = byName.get(sheet.name);
    if (!existing) {
      byName.set(sheet.name, {
        name: sheet.name,
        columns: sheet.columns,
        rows: [...sheet.rows],
      });
      continue;
    }
    existing.rows.push(...sheet.rows);
  }

  return [...byName.values()];
}

async function fetchAuditSheet(rfqId?: string): Promise<ExportSheet> {
  const logs = await prisma.auditLog.findMany({
    where: rfqId ? { rfqId } : {},
    orderBy: { occurredAt: "desc" },
    take: rfqId ? undefined : 5000,
    select: {
      action: true,
      description: true,
      entityType: true,
      entityId: true,
      rfqId: true,
      vendorId: true,
      ipAddress: true,
      occurredAt: true,
      rfq: { select: { rfqCode: true } },
      performedBy: { select: { name: true, email: true } },
    },
  });

  return {
    name: "Audit Logs",
    columns: [
      { header: "RFQ Code", key: "rfqCode" },
      { header: "Action", key: "action", width: 28 },
      { header: "Description", key: "description", width: 40 },
      { header: "Entity Type", key: "entityType" },
      { header: "Entity ID", key: "entityId", width: 24 },
      { header: "Performed By", key: "performedBy" },
      { header: "Email", key: "email" },
      { header: "IP Address", key: "ipAddress" },
      { header: "Occurred At", key: "occurredAt" },
    ],
    rows: logs.map((log) => ({
      rfqCode: log.rfq?.rfqCode ?? log.rfqId ?? "—",
      action: log.action,
      description: log.description ?? "—",
      entityType: log.entityType,
      entityId: log.entityId,
      performedBy: log.performedBy?.name ?? "—",
      email: log.performedBy?.email ?? "—",
      ipAddress: log.ipAddress ?? "—",
      occurredAt: fmtDate(log.occurredAt),
    })),
  };
}

export async function buildRfqDetailExport(
  rfqId: string,
  actor: JWTPayload,
): Promise<Buffer> {
  assertBuyer(actor);
  const rfq = await rfqRepository.findById(rfqId);
  if (!rfq) throw new AppError("RFQ not found", 404);

  const sheets = [...buildSheetsFromRfq(rfq), await fetchAuditSheet(rfqId)];
  return buildStyledWorkbook(sheets, {
    title: `${rfq.rfqCode} Export`,
    subtitle: rfq.title,
  });
}

export async function buildAllBidsExport(actor: JWTPayload): Promise<Buffer> {
  assertBuyer(actor);

  const rfqs = await prisma.rfq.findMany({
    orderBy: { createdAt: "desc" },
    select: RFQ_DETAIL_SELECT,
  });

  const summaryRows = rfqs.map((rfq) => ({
    rfqCode: rfq.rfqCode,
    title: rfq.title,
    status: rfq.status,
    category: rfq.category,
    department: rfq.requestingDept,
    currency: rfq.currency,
    deadline: fmtDate(rfq.submissionDeadline),
    invitedCount: rfq.invitedVendors?.length ?? 0,
    quotationCount: rfq.quotations?.length ?? 0,
    awardedVendor: rfq.awardedVendor?.tradingName ?? "—",
    awardedAmount: fmtMoney(rfq.awardedAmount, rfq.currency),
    awardedAt: fmtDate(rfq.awardedAt),
    createdBy: rfq.createdBy?.name ?? "—",
    createdAt: fmtDate(rfq.createdAt),
  }));

  const detailSheets = mergeSheets(
    rfqs.flatMap((rfq) => buildSheetsFromRfq(rfq).slice(1)),
  );

  const sheets: ExportSheet[] = [
    {
      name: "RFQ Summary",
      columns: [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Status", key: "status" },
        { header: "Category", key: "category" },
        { header: "Department", key: "department" },
        { header: "Currency", key: "currency" },
        { header: "Deadline", key: "deadline" },
        { header: "Invited", key: "invitedCount" },
        { header: "Quotations", key: "quotationCount" },
        { header: "Awarded Vendor", key: "awardedVendor", width: 24 },
        { header: "Awarded Amount", key: "awardedAmount" },
        { header: "Awarded At", key: "awardedAt" },
        { header: "Created By", key: "createdBy" },
        { header: "Created At", key: "createdAt" },
      ],
      rows: summaryRows,
    },
    ...detailSheets,
    await fetchAuditSheet(),
  ];

  return buildStyledWorkbook(sheets, {
    title: "Bidmi All Bids Export",
    subtitle: `Generated ${fmtDate(new Date())}`,
  });
}
