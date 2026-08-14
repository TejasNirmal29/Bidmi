import React, { useMemo, useState } from "react";
import { Col, Row, Spin, Tabs } from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/common/EmptyState";
import KpiGrid from "@components/Reports/KpiGrid";
import ReportToolbar, { rangeToParams } from "@components/Reports/ReportToolbar";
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
  const { skipQuery } = useBuyerAuth();
  const [range, setRange] = useState(null);
  const params = useMemo(() => rangeToParams(range), [range]);

  const { data, isLoading, error, refetch, isFetching } = useGetBuyerReportQuery(
    params,
    { skip: skipQuery },
  );

  const { exporting, runExport: runExcelExport } = useExcelExport(
    () => downloadBuyerReportExport(params),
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
            exportable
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
          <ReportTable
            title="Reopened RFQ Report"
            rowKey="rfqId"
            dataSource={data?.rfq?.reopenedReport ?? []}
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title" },
              { title: "Status", dataIndex: "status", render: (v) => labelStatus(v) },
              { title: "Round", dataIndex: "bidRound" },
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
                title="Top Performers by Score"
                items={data?.vendorPerformance?.leaderboard?.topPerformers ?? []}
                valueKey="averageScore"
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
            exportable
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
            exportable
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
            exportable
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
            exportable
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
            exportable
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
            exportable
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
            exportable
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
              { label: "Audit Events", value: data?.compliance?.auditTrailCount ?? 0 },
              { label: "Reopened RFQs", value: data?.compliance?.reopenedCount ?? 0 },
              {
                label: "Pending Decisions",
                value: data?.compliance?.approvalPendingCount ?? 0,
              },
            ]}
          />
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
        </>
      ),
    },
  ];

  const handleExportCsv = () => {
    exportSectionToCsv("procurement-executive-summary", [
      {
        metric: "Total RFQs",
        value: kpis.totalRfqs,
      },
      {
        metric: "Total Spend",
        value: kpis.totalSpend,
      },
      {
        metric: "Savings Achieved",
        value: kpis.savingsAchieved,
      },
    ], [
      { title: "Metric", dataIndex: "metric" },
      { title: "Value", dataIndex: "value" },
    ]);
  };

  return (
    <AppLayout>
      <PageShell
        title="Procurement Reporting & Analytics"
        subtitle="Procurement insights with RFQ, month, and yearly savings and spend"
        backPath={BUYER_ROUTES.home}
      >
        <ReportToolbar
          range={range}
          onRangeChange={setRange}
          onRefresh={refetch}
          loading={isFetching || exporting}
          onExportCsv={handleExportCsv}
          onExportExcel={() => runExcelExport()}
        />

        {error ? (
          <EmptyState
            description="Failed to load procurement analytics"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <Spin spinning={isLoading}>
            <Tabs destroyOnHidden items={tabItems} />
          </Spin>
        )}
      </PageShell>
    </AppLayout>
  );
}
