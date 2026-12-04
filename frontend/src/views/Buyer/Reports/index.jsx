import React, { useMemo, useState } from "react";
import { Alert, Button, Col, Result, Row, Skeleton, Tabs } from "antd";
import {
  BarChartOutlined,
  DashboardOutlined,
  DollarOutlined,
  FileSearchOutlined,
  MessageOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ShoppingCartOutlined,
  ShopOutlined,
  TeamOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import { useSearchParams } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import KpiGrid from "@components/Reports/KpiGrid";
import { rangeToParams } from "@components/Reports/ReportToolbar";
import { isValidIndiaDateRange } from "@components/Reports/reportDateRange.mjs";
import ReportToolbar from "@components/Reports/ReportToolbar";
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
import { formatDate, formatDateTime } from "@utils/buyer/format";
import { exportSectionToCsv } from "@utils/reports/export";
import { downloadBuyerReportExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";
import "./reports.css";

const REPORT_TABS = ["executive", "rfq", "vendor", "savings", "spend", "awards", "negotiation", "team", "compliance", "purchase-orders"];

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
  if (source === "RFQ_BUDGET") return "RFQ budget";
  if (source === "HIGHEST_QUOTE") return "Highest quote";
  return "No baseline";
}

function moneyCol(title, dataIndex, currency) {
  return {
    title,
    dataIndex,
    render: (v, record) => formatReportMoney(v, record.currency || currency),
  };
}

function percentCol(dataIndex = "savingsPercent") {
  return {
    title: "Savings %",
    dataIndex,
    render: (v) => (v == null || !Number.isFinite(Number(v)) ? "—" : `${v}%`),
  };
}

function formatReportMoney(value, currency = "INR") {
  const amount = Number(value);
  if (value == null || !Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return "—";
  }
}

function formatRate(value) {
  return value == null || !Number.isFinite(Number(value)) ? "—" : `${value}%`;
}

function reportPeriodSlug(params) {
  if (!params?.fromDate || !params?.toDate) return "all-periods";
  const indiaDate = (value) => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(value));
  return `${indiaDate(params.fromDate)}-to-${indiaDate(params.toDate)}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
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
      return formatReportMoney(value, currency);
  }
}

export default function BuyerReports() {
  const { skipQuery, canExport } = useBuyerAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab = REPORT_TABS.includes(requestedTab) ? requestedTab : "executive";
  const [range, setRange] = useState(null);
  const rangeIsValid = isValidIndiaDateRange(range);
  const params = useMemo(() => rangeToParams(range), [range]);

  const { currentData: data, isLoading, error, refetch, isFetching } = useGetBuyerReportQuery(
    params,
    { skip: skipQuery || !rangeIsValid },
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
  const formatMoney = (value, currency = reportCurrency) => formatReportMoney(value, currency);
  const formatCompact = (value) => (kpis.currencyMixed || kpis.poSpendCurrencyMixed
    ? new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value) || 0)
    : compactMoney(value, reportCurrency));

  const kpiItems = [
    { key: "total", label: "Total RFQs", value: kpis.totalRfqs ?? 0, icon: <FileSearchOutlined /> },
    { key: "active", label: "Active RFQs", value: kpis.activeRfqs ?? 0, color: "#2563eb", icon: <FileSearchOutlined /> },
    { key: "awarded", label: "Awarded RFQs", value: kpis.awardedRfqs ?? 0, color: "#10b981", icon: <TrophyOutlined /> },
    { key: "cancelled", label: "Cancelled RFQs", value: kpis.cancelledRfqs ?? 0, color: "#64748b", icon: <FileSearchOutlined /> },
    {
      key: "spend",
      label: "Awarded Value",
      value: kpis.currencyMixed ? "Multiple currencies" : formatMoney(kpis.totalAwardedValue ?? kpis.totalSpend),
      hint: moneyHint || "Awarded RFQ value; not a payment total",
      icon: <TrophyOutlined />,
    },
    {
      key: "budgetSpend",
      label: "Budget Spend Recorded",
      value: kpis.poSpendCurrencyMixed ? "Multiple currencies" : formatReportMoney(kpis.poSpend, kpis.poSpendCurrency || "INR"),
      hint: "Budget ledger only; not proof of payment",
      icon: <DollarOutlined />,
    },
    {
      key: "savings",
      label: "Savings Achieved",
      value: kpis.savingsCurrencyMixed ? "Multiple currencies" : formatMoney(kpis.savingsAchieved, data?.savings?.summary?.currency || reportCurrency),
      hint: `${formatRate(kpis.savingsPercent)} vs selected baseline`,
      color: "#059669",
      icon: <BarChartOutlined />,
    },
    { key: "vendors", label: "Vendors invited to RFQs", value: kpis.vendorsInvited ?? kpis.activeVendors ?? 0, icon: <ShopOutlined /> },
    {
      key: "newVendors",
      label: "New Vendors",
      value: kpis.newVendors ?? 0,
      hint: kpis.newVendorsHint,
      icon: <ShopOutlined />,
    },
    {
      key: "cycle",
      label: "Avg RFQ Cycle",
      value: kpis.avgRfqCycleDays ?? null,
      suffix: kpis.avgRfqCycleDays == null ? undefined : "days",
      icon: <FileSearchOutlined />,
    },
    {
      key: "approvals",
      label: "Pending Decisions",
      value: kpis.pendingApprovals ?? 0,
      color: "#f97316",
      icon: <SafetyCertificateOutlined />,
    },
  ];

  const widgetItems = [
    { label: "RFQs Closing Today", value: data?.widgets?.rfqsClosingToday ?? 0, icon: <FileSearchOutlined /> },
    { label: "Pending Evaluations", value: data?.widgets?.pendingEvaluations ?? 0, icon: <SafetyCertificateOutlined /> },
    { label: "Pending Awards", value: data?.widgets?.pendingAwards ?? 0, icon: <TrophyOutlined /> },
    {
      label: "Awaiting Vendor Responses",
      value: data?.widgets?.awaitingVendorResponses ?? 0,
      icon: <ShopOutlined />,
    },
    { label: "Overdue RFQs", value: data?.widgets?.overdueRfqs ?? 0, icon: <FileSearchOutlined /> },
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
      label: <span><DashboardOutlined aria-hidden="true" /> Executive Dashboard</span>,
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
      label: <span><FileSearchOutlined aria-hidden="true" /> RFQ Reports</span>,
      children: (
        <>
          <KpiGrid
            items={[
              {
                label: "Avg RFQ Duration",
                value: data?.rfq?.metrics?.avgRfqDurationDays ?? null,
                suffix: data?.rfq?.metrics?.avgRfqDurationDays == null ? undefined : "days",
              },
              {
                label: "Avg Evaluation Time",
                value: data?.rfq?.metrics?.avgEvaluationDays ?? null,
                suffix: data?.rfq?.metrics?.avgEvaluationDays == null ? undefined : "days",
              },
              {
                label: "Avg Award Time",
                value: data?.rfq?.metrics?.avgAwardDays ?? null,
                suffix: data?.rfq?.metrics?.avgAwardDays == null ? undefined : "days",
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
            onExport={(filteredRows) =>
              exportSectionToCsv("rfq-aging", filteredRows, [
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
      label: <span><ShopOutlined aria-hidden="true" /> Vendor Performance</span>,
      children: (
        <>
          <KpiGrid items={[
            { label: "Vendors invited", value: data?.vendorPerformance?.scorecard?.length ?? 0, icon: <ShopOutlined /> },
            { label: "Awards in period", value: data?.vendorPerformance?.metrics?.totalAwards ?? 0, icon: <TrophyOutlined /> },
            { label: "Average response rate", value: data?.vendorPerformance?.metrics?.responseRate == null ? null : `${data.vendorPerformance.metrics.responseRate}%`, icon: <BarChartOutlined /> },
          ]} />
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
            onExport={(filteredRows) =>
              exportSectionToCsv("vendor-scorecard", filteredRows, [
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
                render: (value, record) => record.awardedValueByCurrency?.length > 1 ? record.awardedValueByCurrency.map((item) => formatReportMoney(item.amount, item.currency)).join(" · ") : formatReportMoney(value, record.awardedValueByCurrency?.[0]?.currency || reportCurrency),
              },
            ]}
          />
        </>
      ),
    },
    {
      key: "savings",
      label: <span><BarChartOutlined aria-hidden="true" /> Savings Analytics</span>,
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
                value: savingsSummary.currencyMixed ? "Multiple currencies" : formatMoney(savingsSummary.totalSavings, savingsSummary.currency || reportCurrency),
                color: "#059669",
              },
              {
                label: "Savings %",
                value: savingsSummary.currencyMixed ? "Multiple currencies" : formatRate(savingsSummary.savingsPercent),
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
            onExport={(filteredRows) =>
              exportSectionToCsv("savings-rfq-wise", filteredRows, [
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
            onExport={(filteredRows) =>
              exportSectionToCsv("savings-month-wise", filteredRows, [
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
            onExport={(filteredRows) =>
              exportSectionToCsv("savings-yearly", filteredRows, [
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
      label: <span><DollarOutlined aria-hidden="true" /> Spend Analytics</span>,
      children: (
        <>
          <KpiGrid items={[
            { label: "Budget spend recorded", value: data?.executive?.kpis?.poSpendCurrencyMixed ? "Multiple currencies" : formatReportMoney(data?.executive?.kpis?.poSpend, data?.executive?.kpis?.poSpendCurrency || "INR"), hint: "Budget ledger only; not proof of payment", icon: <DollarOutlined /> },
            { label: "Awarded value", value: data?.executive?.kpis?.currencyMixed ? "Multiple currencies" : formatMoney(data?.executive?.kpis?.totalAwardedValue ?? data?.executive?.kpis?.totalSpend), hint: "Awarded RFQ values", icon: <TrophyOutlined /> },
          ]} />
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
            onExport={(filteredRows) =>
              exportSectionToCsv("spend-rfq-wise", filteredRows, [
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
            onExport={(filteredRows) =>
              exportSectionToCsv("spend-month-wise", filteredRows, [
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
            onExport={(filteredRows) =>
              exportSectionToCsv("spend-yearly", filteredRows, [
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
      label: <span><TrophyOutlined aria-hidden="true" /> Award Reports</span>,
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
                value: formatRate(data?.awards?.summary?.awardSuccessRate),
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
      label: <span><MessageOutlined aria-hidden="true" /> Negotiation</span>,
      children: (
        <>
          <KpiGrid
            items={[
              { label: "Negotiation Threads", value: data?.negotiation?.totalThreads ?? 0 },
              {
                label: "Success Rate",
                value: formatRate(data?.negotiation?.successRate),
              },
              { label: "Avg Messages", value: data?.negotiation?.avgMessages ?? null },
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
      label: <span><TeamOutlined aria-hidden="true" /> Team Performance</span>,
      children: (
        <>
          <KpiGrid items={[
            { label: "Team members reporting", value: data?.team?.buyerPerformance?.length ?? 0, icon: <TeamOutlined /> },
            { label: "RFQs managed", value: data?.team?.buyerPerformance?.reduce((sum, row) => sum + (row.rfqsManaged ?? 0), 0) ?? 0, icon: <FileSearchOutlined /> },
            { label: "RFQs awarded", value: data?.team?.buyerPerformance?.reduce((sum, row) => sum + (row.rfqsAwarded ?? 0), 0) ?? 0, icon: <TrophyOutlined /> },
          ]} />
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
              render: (value, record) => record.savingsByCurrency?.length > 1 ? record.savingsByCurrency.map((item) => formatReportMoney(item.amount, item.currency)).join(" · ") : formatReportMoney(value, record.savingsByCurrency?.[0]?.currency || reportCurrency),
            },
            ]}
          />
        </>
      ),
    },
    {
      key: "compliance",
      label: <span><SafetyCertificateOutlined aria-hidden="true" /> Compliance</span>,
      children: (
        <>
          <KpiGrid
            items={[
              { label: "Audit Events", value: data?.compliance?.auditTrailCount ?? 0 },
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
    {
      key: "purchase-orders",
      label: <span><ShoppingCartOutlined aria-hidden="true" /> Purchase Orders</span>,
      children: (
        <>
          <Alert
            type="info"
            showIcon
            message="PO values show recorded order amounts, not paid expenditure"
            description="Payment records are not inferred from approval, issue, acknowledgement or delivery status."
            style={{ marginBottom: 16 }}
          />
          <KpiGrid items={[
            { label: "Purchase orders", value: data?.purchaseOrders?.total ?? 0, icon: <ShoppingCartOutlined /> },
            { label: "Pending approval", value: data?.purchaseOrders?.pendingApproval ?? 0, icon: <SafetyCertificateOutlined /> },
            { label: "Open PO commitment", value: (data?.purchaseOrders?.openCommitmentByCurrency ?? []).length ? data.purchaseOrders.openCommitmentByCurrency.map((item) => formatReportMoney(item.amount, item.currency)).join(" · ") : formatMoney(0), hint: "Approved, issued or acknowledged; not paid spend", icon: <DollarOutlined /> },
            { label: "Approved / fulfilled PO value", value: (data?.purchaseOrders?.approvedValueByCurrency ?? []).length ? data.purchaseOrders.approvedValueByCurrency.map((item) => formatReportMoney(item.amount, item.currency)).join(" · ") : formatMoney(0), hint: "Approved, issued, acknowledged or delivered", icon: <DollarOutlined /> },
            { label: "Average approval time", value: data?.purchaseOrders?.averageApprovalDays ?? null, suffix: data?.purchaseOrders?.averageApprovalDays == null ? undefined : "days", icon: <SafetyCertificateOutlined /> },
          ]} />
          <ReportTable
            title="Purchase Order Register"
            rowKey="id"
            dataSource={data?.purchaseOrders?.records ?? []}
            exportable={canExport}
            onExport={(filteredRows) => exportSectionToCsv("purchase-order-register", filteredRows, [
              { title: "PO", dataIndex: "poCode" }, { title: "Source", dataIndex: "origin" },
              { title: "RFQ", dataIndex: "rfqCode" }, { title: "Vendor", dataIndex: "vendor" },
              { title: "Status", dataIndex: "status" }, { title: "PO value", dataIndex: "amount" },
              { title: "Currency", dataIndex: "currency" }, { title: "Created", dataIndex: "createdAt" },
              { title: "Issued", dataIndex: "issuedAt" }, { title: "Approval time (days)", dataIndex: "approvalDays" },
            ])}
            columns={[
              { title: "PO", dataIndex: "poCode" }, { title: "Source", dataIndex: "origin" },
              { title: "RFQ", dataIndex: "rfqCode" }, { title: "Vendor", dataIndex: "vendor" },
              { title: "Status", dataIndex: "status" }, moneyCol("PO value", "amount", reportCurrency),
              { title: "Created", dataIndex: "createdAt", render: (value) => formatDate(value) },
              { title: "Issued", dataIndex: "issuedAt", render: (value) => formatDate(value) },
              { title: "Approval time (days)", dataIndex: "approvalDays" },
            ]}
          />
        </>
      ),
    },
  ];

  const executiveRows = [
    { metric: "Total RFQs", value: kpis.totalRfqs ?? 0 },
    { metric: "Active RFQs", value: kpis.activeRfqs ?? 0 },
    { metric: "Awarded RFQs", value: kpis.awardedRfqs ?? 0 },
    { metric: "Cancelled RFQs", value: kpis.cancelledRfqs ?? 0 },
    { metric: "Awarded Value", value: kpis.currencyMixed ? "Multiple currencies" : formatMoney(kpis.totalAwardedValue ?? kpis.totalSpend) },
    { metric: "Budget Spend Recorded", value: kpis.poSpendCurrencyMixed ? "Multiple currencies" : formatReportMoney(kpis.poSpend, kpis.poSpendCurrency || "INR") },
    { metric: "Savings Achieved", value: kpis.savingsCurrencyMixed ? "Multiple currencies" : (kpis.savingsAchieved ?? 0) },
    { metric: "Vendors invited to RFQs", value: kpis.vendorsInvited ?? kpis.activeVendors ?? 0 },
    { metric: "New Vendors", value: kpis.newVendors ?? 0 },
    { metric: "Avg RFQ Cycle (days)", value: kpis.avgRfqCycleDays ?? "—" },
    { metric: "Pending Decisions", value: kpis.pendingDecisions ?? 0 },
  ];

  const exportByTab = {
    executive: { title: "Executive Dashboard", filename: "procurement-executive-summary", rows: executiveRows, columns: [{ title: "Metric", dataIndex: "metric" }, { title: "Value", dataIndex: "value" }] },
    rfq: { title: "RFQ Reports", filename: "rfq-aging-report", rows: data?.rfq?.agingReport ?? [], columns: [{ title: "RFQ", dataIndex: "rfqCode" }, { title: "Title", dataIndex: "title" }, { title: "Status", dataIndex: "status" }, { title: "Age (days)", dataIndex: "ageDays" }, { title: "Department", dataIndex: "department" }] },
    vendor: { title: "Vendor Performance", filename: "vendor-performance", rows: data?.vendorPerformance?.scorecard ?? [], columns: [{ title: "Vendor", dataIndex: "name" }, { title: "Invited", dataIndex: "rfqsInvited" }, { title: "Participated", dataIndex: "rfqsParticipated" }, { title: "Won", dataIndex: "rfqsWon" }, { title: "Win rate %", dataIndex: "winRate" }, { title: "Response rate %", dataIndex: "responseRate" }, { title: "Awarded value", dataIndex: "totalAwardedValue" }] },
    savings: { title: "Savings Analytics", filename: "rfq-savings", rows: savingsItems, columns: [{ title: "RFQ", dataIndex: "rfqCode" }, { title: "Title", dataIndex: "title" }, { title: "Category", dataIndex: "category" }, { title: "Department", dataIndex: "department" }, { title: "Baseline", dataIndex: "budgetAmount" }, { title: "Awarded", dataIndex: "awardedAmount" }, { title: "Savings", dataIndex: "savings" }, { title: "Savings %", dataIndex: "savingsPercent" }, { title: "Baseline source", dataIndex: "budgetSource" }] },
    spend: { title: "Spend Analytics", filename: "recorded-budget-spend", rows: spendItems, columns: [{ title: "RFQ", dataIndex: "rfqCode" }, { title: "Title", dataIndex: "title" }, { title: "Vendor", dataIndex: "vendor" }, { title: "Category", dataIndex: "category" }, { title: "Department", dataIndex: "department" }, { title: "Budget spend recorded", dataIndex: "spend" }, { title: "Recorded on", dataIndex: "date" }] },
    awards: { title: "Award Reports", filename: "awards-by-vendor", rows: data?.awards?.byVendor ?? [], columns: [{ title: "Vendor", dataIndex: "name" }, { title: "Award value", dataIndex: "value" }] },
    negotiation: { title: "Negotiation", filename: "negotiation-history", rows: data?.negotiation?.history ?? [], columns: [{ title: "RFQ", dataIndex: "rfqCode" }, { title: "Vendor", dataIndex: "vendor" }, { title: "Status", dataIndex: "status" }, { title: "Messages", dataIndex: "messages" }, { title: "Started", dataIndex: "createdAt" }] },
    team: { title: "Team Performance", filename: "buyer-performance", rows: data?.team?.buyerPerformance ?? [], columns: [{ title: "Buyer", dataIndex: "name" }, { title: "RFQs managed", dataIndex: "rfqsManaged" }, { title: "RFQs awarded", dataIndex: "rfqsAwarded" }, { title: "Average cycle (days)", dataIndex: "avgCycleDays" }, { title: "Savings generated", dataIndex: "savingsGenerated" }] },
    compliance: { title: "Compliance", filename: "recent-audit-trail", rows: data?.compliance?.recentAudit ?? [], columns: [{ title: "Action", dataIndex: "action" }, { title: "Entity", dataIndex: "entityType" }, { title: "Description", dataIndex: "description" }, { title: "By", dataIndex: "performedBy" }, { title: "When", dataIndex: "occurredAt" }] },
    "purchase-orders": { title: "Purchase Orders", filename: "purchase-order-register", rows: data?.purchaseOrders?.records ?? [], columns: [{ title: "PO", dataIndex: "poCode" }, { title: "Source", dataIndex: "origin" }, { title: "RFQ", dataIndex: "rfqCode" }, { title: "Vendor", dataIndex: "vendor" }, { title: "Status", dataIndex: "status" }, { title: "PO value", dataIndex: "amount" }, { title: "Currency", dataIndex: "currency" }, { title: "Created", dataIndex: "createdAt" }, { title: "Issued", dataIndex: "issuedAt" }, { title: "Approval time (days)", dataIndex: "approvalDays" }] },
  };
  const activeExport = exportByTab[activeTab] ?? exportByTab.executive;
  const handleExportCsv = () => exportSectionToCsv(`${activeExport.filename}-${reportPeriodSlug(params)}`, activeExport.rows, activeExport.columns);

  const handleTabChange = (key) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (key === "executive") next.delete("tab");
      else next.set("tab", key);
      return next;
    }, { replace: true });
  };

  const handleExportPdf = () => {
    const rows = activeExport.rows.map((record) => activeExport.columns.map((column) => record[column.dataIndex]));
    const printWin = window.open("", "_blank", "width=900,height=700");
    if (!printWin) return;
    const rowsHtml = rows
      .map((record) => `<tr>${record.map((value) => `<td style="padding:8px 12px;border:1px solid #e5e7eb;">${escapeHtml(value ?? "—")}</td>`).join("")}</tr>`)
      .join("");
    printWin.document.write(`
      <html>
        <head><title>Procurement Reporting & Analytics</title></head>
        <body style="font-family:Arial,sans-serif;padding:24px;color:#111827;">
          <h2 style="margin-bottom:4px;color:#5C1333;">Reports & Analytics</h2>
          <p style="margin-top:0;color:#6b7280;">${escapeHtml(activeExport.title)} · ${escapeHtml(data?.period?.fromDate ? `${formatDate(data.period.fromDate)} – ${formatDate(data.period.toDate)}` : "All available dates")}</p>
          <table style="border-collapse:collapse;width:100%;margin-top:16px;">
            <thead><tr style="background:#f9fafb;text-align:left;">${activeExport.columns.map((column) => `<th style="padding:8px 12px;border:1px solid #e5e7eb;">${escapeHtml(column.title)}</th>`).join("")}</tr></thead>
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
        title="Reports & Analytics"
        subtitle="Monitor procurement performance, spending, supplier activity and operational efficiency."
        backPath={BUYER_ROUTES.home}
      >
        <ReportToolbar
          range={range}
          onRangeChange={setRange}
          onClear={() => setRange(null)}
          onRefresh={refetch}
          refreshedAt={data?.widgets?.generatedAt}
          loading={isFetching || exporting}
          onExportExcel={canExport ? () => runExcelExport(params) : undefined}
          onExportCsv={canExport ? handleExportCsv : undefined}
          onExportPdf={canExport ? handleExportPdf : undefined}
        />
        {!rangeIsValid ? <Alert type="error" showIcon message="Invalid date range" description="Choose a start date on or before the end date." style={{ marginBottom: 16 }} /> : null}
        {data?.dataQuality?.partial ? (
          <Alert
            type="warning"
            showIcon
            message="Large report is showing a bounded detail sample"
            description={data.dataQuality.truncatedSources.map((source) => `${source.name}: ${source.loaded} of ${source.total} records are loaded`).join("; ")}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        {error && data ? (
          <Alert
            type="warning"
            showIcon
            message="Showing the last loaded report data"
            description="The latest refresh failed. Retry to load current results."
            action={<Button size="small" onClick={refetch}>Retry</Button>}
            style={{ marginBottom: 16 }}
          />
        ) : null}
        {error && !data ? (
          <Result
            status="error"
            title="Reports could not be loaded"
            subTitle="Check your connection and try again. No report values are being shown as zeros."
            extra={<Button type="primary" icon={<ReloadOutlined />} onClick={refetch}>Retry</Button>}
          />
        ) : (isLoading || isFetching) && !data ? (
          <Skeleton active paragraph={{ rows: 8 }} />
        ) : data ? (
          <Tabs
            activeKey={activeTab}
            onChange={handleTabChange}
            items={tabItems}
            className="buyer-reports-tabs"
            destroyOnHidden={false}
          />
        ) : null}
      </PageShell>
    </AppLayout>
  );
}
