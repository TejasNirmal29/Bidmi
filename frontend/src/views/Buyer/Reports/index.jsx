import React, { useMemo, useState } from "react";
import { Col, Flex, Row, Spin } from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/common/EmptyState";
import KpiGrid from "@components/Reports/KpiGrid";
import { rangeToParams } from "@components/Reports/ReportToolbar";
import ExportPopoverButton from "@components/Reports/ExportPopoverButton";
import ReportTable from "@components/Reports/ReportTable";
import {
  BarChartCard,
  LeaderboardList,
  LineChartCard,
  PieChartCard,
} from "@components/Reports/ReportCharts";
import { BUYER_ROUTES, RFQ_STATUS } from "@constants/buyer";
import { useGetBuyerReportQuery } from "@redux/features/reports/reportsApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { formatCurrency, formatDate, formatDateTime } from "@utils/buyer/format";
import { exportSectionToCsv } from "@utils/reports/export";
import { downloadBuyerReportExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

function labelStatus(name) {
  return RFQ_STATUS[name]?.label ?? name;
}

function labelNegotiation(status) {
  if (!status) return "—";
  return status
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function budgetSourceLabel(source) {
  return source === "RFQ_BUDGET" ? "RFQ budget" : "Highest quote";
}

function moneyCol(title, dataIndex, currency) {
  return {
    title,
    dataIndex,
    render: (v, record) => formatCurrency(v, record.currency || currency),
  };
}

function percentCol(dataIndex = "savingsPercent") {
  return {
    title: "Savings %",
    dataIndex,
    render: (v) => `${v ?? 0}%`,
  };
}

function compactMoney(value, currency = "INR") {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(Number(value) || 0);
  } catch {
    return formatCurrency(value, currency);
  }
}

export default function BuyerReports() {
  const { skipQuery, canExport, user } = useBuyerAuth();
  const isProcurementAdmin = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const [range, setRange] = useState(null);
  const params = useMemo(() => rangeToParams(range), [range]);

  const { data, isLoading, error, refetch, isFetching } = useGetBuyerReportQuery(
    params,
    { skip: skipQuery },
  );

  const { exporting, runExport: runExcelExport } = useExcelExport(
    (exportParams = params) => downloadBuyerReportExport(exportParams),
    {
      successMessage: "Procurement report exported",
      successDescription:
        "Multi-sheet Excel workbook with KPIs, vendor scorecard, savings, aging, and team metrics.",
    },
  );

  const executive = data?.executive;
  const kpis = executive?.kpis ?? {};
  const charts = executive?.charts ?? {};
  const reportCurrency = kpis.currency || "INR";
  const moneyHint = kpis.currencyMixed
    ? "Mixed currencies — row amounts use each RFQ currency"
    : undefined;
  const formatMoney = (value) => formatCurrency(value, reportCurrency);
  const formatCompact = (value) => compactMoney(value, reportCurrency);

  const kpiItems = [
    { key: "total", label: "Total RFQs", value: kpis.totalRfqs ?? 0 },
    { key: "active", label: "Active RFQs", value: kpis.activeRfqs ?? 0, color: "#2563eb" },
    { key: "awarded", label: "Awarded RFQs", value: kpis.awardedRfqs ?? 0, color: "#10b981" },
    { key: "cancelled", label: "Cancelled RFQs", value: kpis.cancelledRfqs ?? 0, color: "#64748b" },
    {
      key: "spend",
      label: "Total Spend",
      value: formatMoney(kpis.totalSpend),
      hint: moneyHint || "Awarded value",
    },
    {
      key: "savings",
      label: "Savings Achieved",
      value: formatMoney(kpis.savingsAchieved),
      hint: `${kpis.savingsPercent ?? 0}% vs budget`,
      color: "#059669",
    },
    { key: "vendors", label: "Active Vendors", value: kpis.activeVendors ?? 0 },
    {
      key: "newVendors",
      label: "New Vendors",
      value: kpis.newVendors ?? 0,
      hint: kpis.newVendorsHint,
    },
    {
      key: "cycle",
      label: "Avg RFQ Cycle",
      value: kpis.avgRfqCycleDays ?? 0,
      suffix: "days",
    },
    {
      key: "approvals",
      label: "Pending Decisions",
      value: kpis.pendingApprovals ?? 0,
      color: "#f97316",
    },
  ];

  const widgetItems = [
    { label: "RFQs Closing Today", value: data?.widgets?.rfqsClosingToday ?? 0 },
    { label: "Pending Evaluations", value: data?.widgets?.pendingEvaluations ?? 0 },
    { label: "Pending Awards", value: data?.widgets?.pendingAwards ?? 0 },
    {
      label: "Awaiting Vendor Responses",
      value: data?.widgets?.awaitingVendorResponses ?? 0,
    },
    { label: "Pending Decisions", value: data?.widgets?.pendingApprovals ?? 0 },
    { label: "Overdue RFQs", value: data?.widgets?.overdueRfqs ?? 0 },
  ];

  const savingsSummary = data?.savings?.summary ?? {};
  const savingsItems = data?.savings?.byRfq ?? data?.savings?.items ?? [];
  const savingsByMonth = data?.savings?.byMonth ?? [];
  const savingsByYear = data?.savings?.byYear ?? [];
  const spendItems = data?.spend?.byRfq ?? [];
  const spendByMonth = data?.spend?.byMonth ?? [];
  const spendByYear = data?.spend?.byYear ?? [];

  const tabItems = [
    {
      key: "executive",
      label: "Executive Dashboard",
      children: (
        <>
          <KpiGrid items={kpiItems} />
          <KpiGrid items={widgetItems} />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <LineChartCard title="Monthly Spend Trend" data={charts.monthlySpend} formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard title="RFQ Volume Trend" data={charts.rfqVolume} color="#2563eb" />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard
                title="Vendor Participation Trend"
                data={charts.vendorParticipation}
                color="#10b981"
              />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard title="Savings Trend" data={charts.savingsTrend} color="#059669" formatValue={formatCompact} />
            </Col>
            <Col span={24}>
              <BarChartCard title="Category Spend Breakdown" data={charts.categorySpend} formatValue={formatCompact} />
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: "rfq",
      label: "RFQ Reports",
      children: (
        <>
          <KpiGrid
            items={[
              {
                label: "Avg RFQ Duration",
                value: data?.rfq?.metrics?.avgRfqDurationDays ?? 0,
                suffix: "days",
              },
              {
                label: "Avg Evaluation Time",
                value: data?.rfq?.metrics?.avgEvaluationDays ?? 0,
                suffix: "days",
              },
              {
                label: "Avg Award Time",
                value: data?.rfq?.metrics?.avgAwardDays ?? 0,
                suffix: "days",
              },
            ]}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <PieChartCard
                title="RFQ Status Report"
                data={(data?.rfq?.statusReport ?? []).map((d) => ({
                  ...d,
                  name: labelStatus(d.name),
                }))}
              />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="RFQs by Department" data={data?.rfq?.byDepartment} />
            </Col>
          </Row>
          <ReportTable
            title="RFQ Aging Report"
            rowKey="rfqId"
            dataSource={data?.rfq?.agingReport ?? []}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("rfq-aging", data?.rfq?.agingReport, [
                { title: "RFQ", dataIndex: "rfqCode" },
                { title: "Title", dataIndex: "title" },
                { title: "Status", dataIndex: "status", render: (v) => labelStatus(v) },
                { title: "Age (days)", dataIndex: "ageDays" },
                { title: "Department", dataIndex: "department" },
              ])
            }
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title", ellipsis: true },
              { title: "Status", dataIndex: "status", render: (v) => labelStatus(v) },
              { title: "Age (days)", dataIndex: "ageDays" },
              { title: "Department", dataIndex: "department" },
            ]}
          />
        </>
      ),
    },
    {
      key: "vendor",
      label: "Vendor Performance",
      children: (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} lg={8}>
              <LeaderboardList
                title="Top Vendors by Award Value"
                items={data?.vendorPerformance?.leaderboard?.topVendors ?? []}
                formatValue={formatMoney}
              />
            </Col>
            <Col xs={24} lg={8}>
              <LeaderboardList
                title="Top Performers by Rank"
                items={data?.vendorPerformance?.leaderboard?.topPerformers ?? []}
                valueKey="averageRanking"
              />
            </Col>
            <Col xs={24} lg={8}>
              <LeaderboardList
                title="Most Responsive Vendors"
                items={data?.vendorPerformance?.leaderboard?.mostResponsive ?? []}
                valueKey="averageResponseHours"
                formatValue={(v) => `${v}h`}
              />
            </Col>
          </Row>
          <ReportTable
            title="Vendor Performance Scorecard"
            rowKey="vendorId"
            dataSource={data?.vendorPerformance?.scorecard ?? []}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("vendor-scorecard", data?.vendorPerformance?.scorecard, [
                { title: "Vendor", dataIndex: "name" },
                { title: "Invited", dataIndex: "rfqsInvited" },
                { title: "Participated", dataIndex: "rfqsParticipated" },
                { title: "Won", dataIndex: "rfqsWon" },
                { title: "Win Rate %", dataIndex: "winRate" },
                { title: "Response %", dataIndex: "responseRate" },
              ])
            }
            columns={[
              { title: "Vendor", dataIndex: "name" },
              { title: "Invited", dataIndex: "rfqsInvited" },
              { title: "Participated", dataIndex: "rfqsParticipated" },
              { title: "Won", dataIndex: "rfqsWon" },
              { title: "Win Rate %", dataIndex: "winRate" },
              { title: "Response %", dataIndex: "responseRate" },
              {
                title: "Awarded Value",
                dataIndex: "totalAwardedValue",
                render: (v) => formatMoney(v),
              },
            ]}
          />
        </>
      ),
    },
    {
      key: "savings",
      label: "Savings Analytics",
      children: (
        <>
          <KpiGrid
            items={[
              {
                label: "Budget Reference",
                value: formatMoney(savingsSummary.totalBudget),
                hint: "RFQ budget when set, otherwise highest submitted quote",
              },
              {
                label: "Awarded Amount",
                value: formatMoney(savingsSummary.totalAwarded),
              },
              {
                label: "Total Savings",
                value: formatMoney(savingsSummary.totalSavings),
                color: "#059669",
              },
              {
                label: "Savings %",
                value: savingsSummary.savingsPercent ?? 0,
                suffix: "%",
                color: "#059669",
              },
            ]}
          />
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} lg={12}>
              <BarChartCard
                title="Category Savings"
                data={data?.savings?.byCategory}
                color="#059669"
                formatValue={formatCompact}
              />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard
                title="Department Savings"
                data={data?.savings?.byDepartment}
                color="#059669"
                formatValue={formatCompact}
              />
            </Col>
          </Row>
          <ReportTable
            title="RFQ-wise Savings"
            rowKey="rfqId"
            dataSource={savingsItems}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("savings-rfq-wise", savingsItems, [
                { title: "RFQ", dataIndex: "rfqCode" },
                { title: "Title", dataIndex: "title" },
                { title: "Category", dataIndex: "category" },
                { title: "Department", dataIndex: "department" },
                { title: "Budget", dataIndex: "budgetAmount" },
                { title: "Awarded", dataIndex: "awardedAmount" },
                { title: "Savings", dataIndex: "savings" },
                { title: "Savings %", dataIndex: "savingsPercent" },
              ])
            }
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title", ellipsis: true },
              { title: "Category", dataIndex: "category" },
              { title: "Department", dataIndex: "department" },
              moneyCol("Budget", "budgetAmount", reportCurrency),
              moneyCol("Awarded", "awardedAmount", reportCurrency),
              moneyCol("Savings", "savings", reportCurrency),
              percentCol(),
              {
                title: "Budget source",
                dataIndex: "budgetSource",
                render: budgetSourceLabel,
              },
              {
                title: "Awarded on",
                dataIndex: "awardedAt",
                render: (v) => formatDate(v),
              },
            ]}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <LineChartCard
                title="Month-wise Savings"
                data={savingsByMonth}
                color="#059669"
                formatValue={formatCompact}
              />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard
                title="Yearly Savings"
                data={savingsByYear}
                color="#059669"
                formatValue={formatCompact}
              />
            </Col>
          </Row>
          <ReportTable
            title="Month-wise Savings"
            rowKey="key"
            dataSource={savingsByMonth}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("savings-month-wise", savingsByMonth, [
                { title: "Month", dataIndex: "name" },
                { title: "RFQs", dataIndex: "rfqCount" },
                { title: "Budget", dataIndex: "budgetAmount" },
                { title: "Awarded", dataIndex: "awardedAmount" },
                { title: "Savings", dataIndex: "value" },
                { title: "Savings %", dataIndex: "savingsPercent" },
              ])
            }
            columns={[
              { title: "Month", dataIndex: "name" },
              { title: "RFQs", dataIndex: "rfqCount" },
              moneyCol("Budget", "budgetAmount", reportCurrency),
              moneyCol("Awarded", "awardedAmount", reportCurrency),
              moneyCol("Savings", "value", reportCurrency),
              percentCol(),
            ]}
          />
          <ReportTable
            title="Yearly Savings"
            rowKey="key"
            dataSource={savingsByYear}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("savings-yearly", savingsByYear, [
                { title: "Year", dataIndex: "name" },
                { title: "RFQs", dataIndex: "rfqCount" },
                { title: "Budget", dataIndex: "budgetAmount" },
                { title: "Awarded", dataIndex: "awardedAmount" },
                { title: "Savings", dataIndex: "value" },
                { title: "Savings %", dataIndex: "savingsPercent" },
              ])
            }
            columns={[
              { title: "Year", dataIndex: "name" },
              { title: "RFQs", dataIndex: "rfqCount" },
              moneyCol("Budget", "budgetAmount", reportCurrency),
              moneyCol("Awarded", "awardedAmount", reportCurrency),
              moneyCol("Savings", "value", reportCurrency),
              percentCol(),
            ]}
          />
        </>
      ),
    },
    {
      key: "spend",
      label: "Spend Analytics",
      children: (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} lg={12}>
              <BarChartCard title="Spend by Vendor" data={data?.spend?.byVendor} formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="Spend by Category" data={data?.spend?.byCategory} color="#2563eb" formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="Spend by Department" data={data?.spend?.byDepartment} color="#7c3aed" formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="Top Categories" data={data?.spend?.topCategories} color="#0f766e" formatValue={formatCompact} />
            </Col>
          </Row>
          <ReportTable
            title="RFQ-wise Spend"
            rowKey="rfqId"
            dataSource={spendItems}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("spend-rfq-wise", spendItems, [
                { title: "RFQ", dataIndex: "rfqCode" },
                { title: "Title", dataIndex: "title" },
                { title: "Vendor", dataIndex: "vendor" },
                { title: "Category", dataIndex: "category" },
                { title: "Department", dataIndex: "department" },
                { title: "Spend", dataIndex: "spend" },
              ])
            }
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title", ellipsis: true },
              { title: "Vendor", dataIndex: "vendor" },
              { title: "Category", dataIndex: "category" },
              { title: "Department", dataIndex: "department" },
              moneyCol("Spend", "spend", reportCurrency),
              {
                title: "Awarded on",
                dataIndex: "awardedAt",
                render: (v) => formatDate(v),
              },
            ]}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <LineChartCard title="Month-wise Spend" data={spendByMonth} formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="Yearly Spend" data={spendByYear} formatValue={formatCompact} />
            </Col>
          </Row>
          <ReportTable
            title="Month-wise Spend"
            rowKey="key"
            dataSource={spendByMonth}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("spend-month-wise", spendByMonth, [
                { title: "Month", dataIndex: "name" },
                { title: "RFQs", dataIndex: "rfqCount" },
                { title: "Spend", dataIndex: "value" },
              ])
            }
            columns={[
              { title: "Month", dataIndex: "name" },
              { title: "RFQs", dataIndex: "rfqCount" },
              moneyCol("Spend", "value", reportCurrency),
            ]}
          />
          <ReportTable
            title="Yearly Spend"
            rowKey="key"
            dataSource={spendByYear}
            exportable={canExport}
            onExport={() =>
              exportSectionToCsv("spend-yearly", spendByYear, [
                { title: "Year", dataIndex: "name" },
                { title: "RFQs", dataIndex: "rfqCount" },
                { title: "Spend", dataIndex: "value" },
              ])
            }
            columns={[
              { title: "Year", dataIndex: "name" },
              { title: "RFQs", dataIndex: "rfqCount" },
              moneyCol("Spend", "value", reportCurrency),
            ]}
          />
        </>
      ),
    },
    {
      key: "awards",
      label: "Award Reports",
      children: (
        <>
          <KpiGrid
            items={[
              { label: "Total Awards", value: data?.awards?.summary?.totalAwards ?? 0 },
              {
                label: "Award Value",
                value: formatMoney(data?.awards?.summary?.awardValue),
              },
              {
                label: "Award Success Rate",
                value: data?.awards?.summary?.awardSuccessRate ?? 0,
                suffix: "%",
              },
            ]}
          />
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <BarChartCard title="Awards by Vendor" data={data?.awards?.byVendor} formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard title="Award Trends" data={data?.awards?.trends} color="#10b981" formatValue={formatCompact} />
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: "negotiation",
      label: "Negotiation",
      children: (
        <>
          <KpiGrid
            items={[
              { label: "Negotiation Threads", value: data?.negotiation?.totalThreads ?? 0 },
              {
                label: "Success Rate",
                value: data?.negotiation?.successRate ?? 0,
                suffix: "%",
              },
              { label: "Avg Messages", value: data?.negotiation?.avgMessages ?? 0 },
            ]}
          />
          <ReportTable
            title="Negotiation History"
            rowKey="id"
            dataSource={data?.negotiation?.history ?? []}
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Vendor", dataIndex: "vendor" },
              { title: "Status", dataIndex: "status", render: (v) => labelNegotiation(v) },
              { title: "Messages", dataIndex: "messages" },
              {
                title: "Started",
                dataIndex: "createdAt",
                render: (v) => formatDateTime(v),
              },
            ]}
          />
        </>
      ),
    },
    {
      key: "team",
      label: "Team Performance",
      children: (
        <ReportTable
          title="Buyer Performance"
          rowKey="buyerId"
          dataSource={data?.team?.buyerPerformance ?? []}
          columns={[
            { title: "Buyer", dataIndex: "name" },
            { title: "RFQs Managed", dataIndex: "rfqsManaged" },
            { title: "RFQs Awarded", dataIndex: "rfqsAwarded" },
            {
              title: "Avg Cycle (days)",
              dataIndex: "avgCycleDays",
            },
            {
              title: "Savings Generated",
              dataIndex: "savingsGenerated",
              render: (v) => formatMoney(v),
            },
          ]}
        />
      ),
    },
    {
      key: "compliance",
      label: "Compliance",
      children: (
        <>
          <KpiGrid
            items={[
              ...(isProcurementAdmin
                ? [{ label: "Audit Events", value: data?.compliance?.auditTrailCount ?? 0 }]
                : []),
              {
                label: "Pending Decisions",
                value: data?.compliance?.approvalPendingCount ?? 0,
              },
            ]}
          />
          {isProcurementAdmin ? (
            <ReportTable
              title="Recent Audit Trail"
              rowKey="id"
              dataSource={data?.compliance?.recentAudit ?? []}
              columns={[
                { title: "Action", dataIndex: "action" },
                { title: "Entity", dataIndex: "entityType" },
                { title: "Description", dataIndex: "description", ellipsis: true },
                { title: "By", dataIndex: "performedBy" },
                {
                  title: "When",
                  dataIndex: "occurredAt",
                  render: (v) => formatDateTime(v),
                },
              ]}
            />
          ) : null}
        </>
      ),
    },
  ];

  const executiveRows = [
    { metric: "Total RFQs", value: kpis.totalRfqs ?? 0 },
    { metric: "Active RFQs", value: kpis.activeRfqs ?? 0 },
    { metric: "Awarded RFQs", value: kpis.awardedRfqs ?? 0 },
    { metric: "Cancelled RFQs", value: kpis.cancelledRfqs ?? 0 },
    { metric: "Total Spend", value: kpis.totalSpend ?? 0 },
    { metric: "Savings Achieved", value: kpis.savingsAchieved ?? 0 },
    { metric: "Active Vendors", value: kpis.activeVendors ?? 0 },
    { metric: "New Vendors", value: kpis.newVendors ?? 0 },
    { metric: "Avg RFQ Cycle (days)", value: kpis.avgRfqCycleDays ?? 0 },
    { metric: "Pending Decisions", value: kpis.pendingDecisions ?? 0 },
  ];

  const handleExportCsv = () => {
    exportSectionToCsv("procurement-executive-summary", executiveRows, [
      { title: "Metric", dataIndex: "metric" },
      { title: "Value", dataIndex: "value" },
    ]);
  };

  const [activeTab, setActiveTab] = useState(tabItems[0]?.key);
  const currentTab = tabItems.find((item) => item.key === activeTab) ?? tabItems[0];

  const handleExportPdf = () => {
    const rows = executiveRows.map((r) => [r.metric, r.value]);
    const printWin = window.open("", "_blank", "width=900,height=700");
    if (!printWin) return;
    const rowsHtml = rows
      .map(
        ([metric, value]) =>
          `<tr><td style="padding:8px 12px;border:1px solid #e5e7eb;">${metric}</td><td style="padding:8px 12px;border:1px solid #e5e7eb;">${value ?? 0}</td></tr>`,
      )
      .join("");
    printWin.document.write(`
      <html>
        <head><title>Procurement Reporting & Analytics</title></head>
        <body style="font-family:Arial,sans-serif;padding:24px;color:#111827;">
          <h2 style="margin-bottom:4px;color:#701a40;">Procurement Reporting & Analytics</h2>
          <p style="margin-top:0;color:#6b7280;">${currentTab?.label ?? "Executive Summary"}</p>
          <table style="border-collapse:collapse;width:100%;margin-top:16px;">
            <thead>
              <tr style="background:#f9fafb;text-align:left;">
                <th style="padding:8px 12px;border:1px solid #e5e7eb;">Metric</th>
                <th style="padding:8px 12px;border:1px solid #e5e7eb;">Value</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
      </html>
    `);
    printWin.document.close();
    printWin.focus();
    printWin.print();
  };

  return (
    <AppLayout>
      <PageShell
        title="Procurement Reporting & Analytics"
        subtitle="Procurement insights with RFQ, month, and yearly savings and spend"
        backPath={BUYER_ROUTES.home}
      >
        {canExport ? (
          <Flex justify="flex-end" style={{ marginBottom: 16 }}>
            <ExportPopoverButton
              title="Export procurement report"
              loading={isFetching || exporting}
              onDownload={({ fromDate, toDate, format }) => {
                if (format === "xlsx") {
                  runExcelExport({ fromDate, toDate });
                } else if (format === "csv") {
                  handleExportCsv();
                } else if (format === "pdf") {
                  handleExportPdf();
                }
              }}
            />
          </Flex>
        ) : null}

        {error ? (
          <EmptyState
            description="Failed to load procurement analytics"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <Spin spinning={isLoading}>
            <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
              <div
                role="tablist"
                aria-orientation="vertical"
                style={{
                  width: 240,
                  flexShrink: 0,
                  background: "#ffffff",
                  border: "1px solid #eceef2",
                  borderRadius: 16,
                  padding: 10,
                  boxShadow: "0 2px 10px rgba(0,0,0,0.03)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {tabItems.map((item) => {
                  const isActive = item.key === currentTab?.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(item.key)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        width: "100%",
                        padding: "11px 14px",
                        border: "none",
                        borderRadius: 10,
                        cursor: "pointer",
                        textAlign: "left",
                        fontSize: 14,
                        fontWeight: isActive ? 600 : 500,
                        background: isActive ? "#701a40" : "transparent",
                        color: isActive ? "#ffffff" : "#262626",
                        transition: "all 0.15s ease",
                      }}
                    >
                      <span>{item.label}</span>
                      <span style={{ opacity: isActive ? 0.9 : 0.45, fontSize: 12 }}>›</span>
                    </button>
                  );
                })}
              </div>
              <div
                style={{
                  flex: 1,
                  minWidth: 300,
                  background: "#ffffff",
                  border: "1px solid #eceef2",
                  borderRadius: 16,
                  padding: 24,
                  boxShadow: "0 2px 10px rgba(0,0,0,0.03)",
                }}
              >
                {currentTab?.children}
              </div>
            </div>
          </Spin>
        )}
      </PageShell>
    </AppLayout>
  );
}
