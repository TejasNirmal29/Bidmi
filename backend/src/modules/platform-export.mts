import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { authRepository } from "@/modules/auth/repository.mts";
import type { AuditLogQueryDtoType } from "@/modules/audit/dto.mts";
import { auditLogRepository } from "@/modules/audit/repository.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { ReportQueryDtoType } from "@/modules/reports/dto.mts";
import { reportsService } from "@/modules/reports/service.mts";
import { assertBuyer, assertBuyerCanWrite } from "@/modules/shared/lib/guards.mts";
import {
  buildStyledWorkbook,
  type ExportColumn,
  type ExportSheet,
} from "@/utils/excelWorkbook.mts";
import { fmtDate, fmtMoney, fmtNum } from "@/utils/exportFormat.mts";

function permissionLabel(value: string) {
  switch (value) {
    case "PROCUREMENT_ADMIN":
      return "Procurement Admin";
    case "PROCUREMENT_STAFF":
      return "Procurement Staff";
    case "VIEWER":
      return "Viewer";
    default:
      return value;
  }
}

export async function buildAuditLogsExport(
  params: AuditLogQueryDtoType,
  actor: JWTPayload,
): Promise<Buffer> {
  assertBuyer(actor);
  if (actor.buyerPermission !== "PROCUREMENT_ADMIN") {
    throw new AppError("Procurement admin access required", 403);
  }

  const { data } = await auditLogRepository.findMany({
    ...params,
    page: 1,
    limit: 10000,
  });

  const sheet: ExportSheet = {
    name: "Audit Logs",
    columns: [
      { header: "Occurred At", key: "occurredAt", width: 20 },
      { header: "Action", key: "action", width: 28 },
      { header: "Description", key: "description", width: 42 },
      { header: "Entity Type", key: "entityType" },
      { header: "Entity ID", key: "entityId", width: 24 },
      { header: "RFQ ID", key: "rfqId", width: 24 },
      { header: "Vendor ID", key: "vendorId", width: 24 },
      { header: "Performed By", key: "performedBy" },
      { header: "IP Address", key: "ipAddress" },
    ],
    rows: data.map((log) => ({
      occurredAt: fmtDate(log.occurredAt),
      action: log.action,
      description: log.description ?? "—",
      entityType: log.entityType,
      entityId: log.entityId,
      rfqId: log.rfqId ?? "—",
      vendorId: log.vendorId ?? "—",
      performedBy: log.performedBy?.name ?? log.performedByUserId ?? "—",
      ipAddress: log.ipAddress ?? "—",
    })),
  };

  return buildStyledWorkbook([sheet], {
    title: "Bidmi Audit Logs",
    subtitle: `Exported ${fmtDate(new Date())}`,
  });
}

export async function buildVendorsExport(actor: JWTPayload): Promise<Buffer> {
  assertBuyerCanWrite(actor);

  const vendors = await prisma.vendor.findMany({
    where: { status: { in: ["PENDING", "ACTIVE", "INACTIVE"] } },
    orderBy: { tradingName: "asc" },
    select: {
      vendorCode: true,
      tradingName: true,
      legalName: true,
      supplyCategories: true,
      status: true,
      primaryContactName: true,
      primaryEmail: true,
      secondaryEmail: true,
      primaryPhone: true,
      city: true,
      state: true,
      website: true,
      rating: true,
      cumulativePoValue: true,
      totalPoCount: true,
      annualTurnoverBand: true,
      _count: { select: { members: true } },
    },
  });

  const sheet: ExportSheet = {
    name: "Vendors",
    columns: [
      { header: "Vendor Code", key: "vendorCode" },
      { header: "Trading Name", key: "tradingName", width: 28 },
      { header: "Legal Name", key: "legalName", width: 24 },
      { header: "Categories", key: "supplyCategories", width: 28 },
      { header: "Status", key: "status" },
      { header: "Contact", key: "primaryContactName" },
      { header: "Email", key: "primaryEmail", width: 28 },
      { header: "Secondary Email", key: "secondaryEmail", width: 28 },
      { header: "Phone", key: "primaryPhone" },
      { header: "City", key: "city" },
      { header: "State", key: "state" },
      { header: "Website", key: "website", width: 24 },
      { header: "Rating", key: "rating" },
      { header: "PO Value", key: "cumulativePoValue" },
      { header: "PO Count", key: "totalPoCount" },
      { header: "Members", key: "members" },
      { header: "Turnover Band", key: "annualTurnoverBand" },
    ],
    rows: vendors.map((v) => ({
      vendorCode: v.vendorCode,
      tradingName: v.tradingName,
      legalName: v.legalName ?? "—",
      supplyCategories: (v.supplyCategories ?? []).join(", ") || "—",
      status: v.status,
      primaryContactName: v.primaryContactName ?? "—",
      primaryEmail: v.primaryEmail,
      secondaryEmail: v.secondaryEmail ?? "—",
      primaryPhone: v.primaryPhone ?? "—",
      city: v.city ?? "—",
      state: v.state ?? "—",
      website: v.website ?? "—",
      rating: v.rating ?? "—",
      cumulativePoValue: fmtMoney(v.cumulativePoValue),
      totalPoCount: v.totalPoCount ?? 0,
      members: v._count?.members ?? 0,
      annualTurnoverBand: v.annualTurnoverBand ?? "—",
    })),
  };

  return buildStyledWorkbook([sheet], {
    title: "Bidmi Vendor Directory",
    subtitle: `${vendors.length} vendors`,
  });
}

export async function buildBuyerTeamExport(actor: JWTPayload): Promise<Buffer> {
  assertBuyer(actor);
  if (actor.buyerPermission !== "PROCUREMENT_ADMIN") {
    throw new AppError("Procurement admin access required", 403);
  }

  const organizationId = requireOrganizationId(
    actor.organizationId ?? getRequestOrganizationId(),
  );
  const team = await authRepository.listBuyerTeam(organizationId);

  const sheet: ExportSheet = {
    name: "Buyer Team",
    columns: [
      { header: "Name", key: "name", width: 24 },
      { header: "Email", key: "email", width: 28 },
      { header: "Permission", key: "permission", width: 22 },
      { header: "Job Title", key: "jobTitle" },
      { header: "Phone", key: "phone" },
      { header: "Active", key: "isActive" },
      { header: "Last Login", key: "lastLoginAt" },
      { header: "Created At", key: "createdAt" },
    ],
    rows: team.map((member) => ({
      name: member.name,
      email: member.email,
      permission: permissionLabel(member.buyerPermission),
      jobTitle: member.jobTitle ?? "—",
      phone: member.phone ?? "—",
      isActive: member.isActive ? "Yes" : "No",
      lastLoginAt: fmtDate(member.lastLoginAt),
      createdAt: fmtDate(member.createdAt),
    })),
  };

  return buildStyledWorkbook([sheet], {
    title: "Bidmi Buyer Team",
    subtitle: `${team.length} members`,
  });
}

function sheetFromRows(
  name: string,
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
): ExportSheet {
  return { name, columns, rows };
}

export async function buildBuyerReportExport(
  params: ReportQueryDtoType,
  actor: JWTPayload,
): Promise<Buffer> {
  assertBuyerCanWrite(actor);
  const report = await reportsService.getBuyerReport(params, actor);

  const sheets: ExportSheet[] = [
    sheetFromRows(
      "Executive KPIs",
      [
        { header: "Metric", key: "metric", width: 28 },
        { header: "Value", key: "value", width: 24 },
      ],
      Object.entries(report.executive?.kpis ?? {}).map(([metric, value]) => ({
        metric,
        value:
          typeof value === "number" && metric.toLowerCase().includes("spend")
            ? fmtMoney(value)
            : String(value ?? "—"),
      })),
    ),
    sheetFromRows(
      "Vendor Performance",
      [
        { header: "Vendor Code", key: "vendorCode" },
        { header: "Vendor", key: "name", width: 28 },
        { header: "Invited", key: "rfqsInvited" },
        { header: "Participated", key: "rfqsParticipated" },
        { header: "Won", key: "rfqsWon" },
        { header: "Lost", key: "rfqsLost" },
        { header: "Win Rate %", key: "winRate" },
        { header: "Response Rate %", key: "responseRate" },
        { header: "Avg Rank", key: "averageRanking" },
        { header: "Awarded Value", key: "totalAwardedValue" },
      ],
      (report.vendorPerformance?.scorecard ?? []).map((row) => ({
        vendorCode: row.vendorCode,
        name: row.name,
        rfqsInvited: row.rfqsInvited,
        rfqsParticipated: row.rfqsParticipated,
        rfqsWon: row.rfqsWon,
        rfqsLost: row.rfqsLost,
        winRate: row.winRate,
        responseRate: row.responseRate,
        averageRanking: row.averageRanking ?? "—",
        totalAwardedValue: fmtMoney(row.totalAwardedValue),
      })),
    ),
    sheetFromRows(
      "Savings Analysis",
      [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Category", key: "category" },
        { header: "Department", key: "department" },
        { header: "Budget", key: "budgetAmount" },
        { header: "Awarded", key: "awardedAmount" },
        { header: "Budget source", key: "budgetSource" },
        { header: "Savings", key: "savings" },
        { header: "Savings %", key: "savingsPercent" },
      ],
      (report.savings?.items ?? []).map((row) => ({
        rfqCode: row.rfqCode,
        title: row.title,
        category: row.category,
        department: row.department,
        budgetAmount: fmtMoney(row.budgetAmount, row.currency),
        awardedAmount: fmtMoney(row.awardedAmount, row.currency),
        budgetSource: row.budgetSource === "RFQ_BUDGET" ? "RFQ budget" : "Highest quote",
        savings: fmtMoney(row.savings, row.currency),
        savingsPercent: row.savingsPercent != null ? `${row.savingsPercent}%` : "—",
      })),
    ),
    sheetFromRows(
      "Savings by Month",
      [
        { header: "Month", key: "name" },
        { header: "RFQs", key: "rfqCount" },
        { header: "Budget", key: "budgetAmount" },
        { header: "Awarded", key: "awardedAmount" },
        { header: "Savings", key: "value" },
        { header: "Savings %", key: "savingsPercent" },
      ],
      (report.savings?.byMonth ?? []).map((row) => ({
        name: row.name,
        rfqCount: row.rfqCount,
        budgetAmount: fmtMoney(row.budgetAmount),
        awardedAmount: fmtMoney(row.awardedAmount),
        value: fmtMoney(row.value),
        savingsPercent: row.savingsPercent != null ? `${row.savingsPercent}%` : "—",
      })),
    ),
    sheetFromRows(
      "Savings by Year",
      [
        { header: "Year", key: "name" },
        { header: "RFQs", key: "rfqCount" },
        { header: "Budget", key: "budgetAmount" },
        { header: "Awarded", key: "awardedAmount" },
        { header: "Savings", key: "value" },
        { header: "Savings %", key: "savingsPercent" },
      ],
      (report.savings?.byYear ?? []).map((row) => ({
        name: row.name,
        rfqCount: row.rfqCount,
        budgetAmount: fmtMoney(row.budgetAmount),
        awardedAmount: fmtMoney(row.awardedAmount),
        value: fmtMoney(row.value),
        savingsPercent: row.savingsPercent != null ? `${row.savingsPercent}%` : "—",
      })),
    ),
    sheetFromRows(
      "Spend by RFQ",
      [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Vendor", key: "vendor" },
        { header: "Category", key: "category" },
        { header: "Department", key: "department" },
        { header: "Spend", key: "spend" },
      ],
      (report.spend?.byRfq ?? []).map((row) => ({
        rfqCode: row.rfqCode,
        title: row.title,
        vendor: row.vendor,
        category: row.category,
        department: row.department,
        spend: fmtMoney(row.spend, row.currency),
      })),
    ),
    sheetFromRows(
      "Spend by Month",
      [
        { header: "Month", key: "name" },
        { header: "RFQs", key: "rfqCount" },
        { header: "Spend", key: "value" },
      ],
      (report.spend?.byMonth ?? []).map((row) => ({
        name: row.name,
        rfqCount: row.rfqCount,
        value: fmtMoney(row.value),
      })),
    ),
    sheetFromRows(
      "Spend by Year",
      [
        { header: "Year", key: "name" },
        { header: "RFQs", key: "rfqCount" },
        { header: "Spend", key: "value" },
      ],
      (report.spend?.byYear ?? []).map((row) => ({
        name: row.name,
        rfqCount: row.rfqCount,
        value: fmtMoney(row.value),
      })),
    ),
    sheetFromRows(
      "Aging RFQs",
      [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Status", key: "status" },
        { header: "Age (days)", key: "ageDays" },
        { header: "Department", key: "department" },
        { header: "Deadline", key: "deadline" },
        { header: "Overdue", key: "overdue" },
      ],
      (report.rfq?.agingReport ?? []).map((row) => ({
        rfqCode: row.rfqCode,
        title: row.title,
        status: row.status,
        ageDays: row.ageDays,
        department: row.department,
        deadline: fmtDate(row.deadline),
        overdue: row.overdue ? "Yes" : "No",
      })),
    ),
    sheetFromRows(
      "Team Performance",
      [
        { header: "Buyer", key: "name", width: 24 },
        { header: "RFQs Managed", key: "rfqsManaged" },
        { header: "RFQs Awarded", key: "rfqsAwarded" },
        { header: "Savings Generated", key: "savingsGenerated" },
        { header: "Avg Cycle (days)", key: "avgCycleDays" },
      ],
      (report.team?.buyerPerformance ?? []).map((row) => ({
        name: row.name,
        rfqsManaged: row.rfqsManaged,
        rfqsAwarded: row.rfqsAwarded,
        savingsGenerated: fmtMoney(row.savingsGenerated),
        avgCycleDays: row.avgCycleDays ?? "—",
      })),
    ),
  ];

  return buildStyledWorkbook(sheets, {
    title: "Bidmi Buyer Reports",
    subtitle: report.period?.fromDate
      ? `${report.period.fromDate} to ${report.period.toDate ?? "now"}`
      : "All time",
  });
}

export async function buildVendorReportExport(
  params: ReportQueryDtoType,
  actor: JWTPayload,
): Promise<Buffer> {
  if (actor.actorType !== "VENDOR" || !actor.vendorId) {
    throw new AppError("Vendor access required", 403);
  }

  const report = await reportsService.getVendorReport(params, actor);
  const kpis = report.executive?.kpis ?? {};

  const sheets: ExportSheet[] = [
    sheetFromRows(
      "Executive KPIs",
      [
        { header: "Metric", key: "metric", width: 28 },
        { header: "Value", key: "value", width: 24 },
      ],
      Object.entries(kpis).map(([metric, value]) => ({
        metric,
        value:
          metric.toLowerCase().includes("value") ||
          metric.toLowerCase().includes("amount")
            ? fmtMoney(value)
            : String(value ?? "—"),
      })),
    ),
    sheetFromRows(
      "Award History",
      [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Category", key: "category" },
        { header: "Rank", key: "rankLabel" },
        { header: "Awarded At", key: "awardedAt" },
        { header: "Awarded Amount", key: "awardedAmount" },
      ],
      (report.performance?.awardHistory ?? []).map((row) => ({
        rfqCode: row.rfqCode,
        title: row.title,
        category: row.category,
        rankLabel: row.rankLabel ?? row.rank ?? "—",
        awardedAt: fmtDate(row.awardedAt),
        awardedAmount: fmtMoney(row.awardedAmount),
      })),
    ),
    sheetFromRows(
      "Ranking History",
      [
        { header: "RFQ Code", key: "rfqCode" },
        { header: "Title", key: "title", width: 32 },
        { header: "Rank", key: "rankLabel" },
        { header: "Status", key: "status" },
        { header: "Published At", key: "publishedAt" },
      ],
      (report.performance?.rankingHistory ?? []).map((row) => ({
        rfqCode: row.rfqCode,
        title: row.title,
        rankLabel: row.rankLabel ?? row.rank ?? "—",
        status: row.status,
        publishedAt: fmtDate(row.publishedAt),
      })),
    ),
  ];

  return buildStyledWorkbook(sheets, {
    title: "Bidmi Vendor Reports",
    subtitle: report.period?.fromDate
      ? `${report.period.fromDate} to ${report.period.toDate ?? "now"}`
      : "All time",
  });
}
