import React, { useMemo, useState } from "react";
import { Button, Col, DatePicker, Flex, message, Row, Space, Spin } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/common/EmptyState";
import KpiGrid from "@components/Reports/KpiGrid";
import { rangeToParams } from "@components/Reports/ReportToolbar";
import ExportPopoverButton from "@components/Reports/ExportPopoverButton";
import ReportTable from "@components/Reports/ReportTable";
import {
  BarChartCard,
  LineChartCard,
  PieChartCard,
} from "@components/Reports/ReportCharts";
import { VENDOR_ROUTES } from "@constants/vendor";
import { RFQ_STATUS } from "@constants/buyer";
import { useGetVendorReportQuery } from "@redux/features/reports/reportsApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatCurrency, formatDateTime, getStatusMeta } from "@utils/buyer/format";
import { exportSectionToCsv } from "@utils/reports/export";
import { downloadVendorReportExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";
import {
  buildVendorReportSummaryRows,
  escapeReportHtml,
  formatVendorReportPeriod,
} from "./vendorReportExport.mjs";

function labelStatus(name) {
  return RFQ_STATUS[name]?.label ?? name;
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

function titleCaseStatus(status) {
  if (!status) return "—";
  return String(status)
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function VendorReports() {
  const { skipQuery } = useVendorAuth();
  const [range, setRange] = useState(null);
  const params = useMemo(() => rangeToParams(range), [range]);

  const { data, isLoading, error, refetch, isFetching } = useGetVendorReportQuery(
    params,
    { skip: skipQuery },
  );

  const { exporting, runExport: runExcelExport } = useExcelExport(
    (exportParams = params) => downloadVendorReportExport(exportParams),
    {
      successMessage: "Vendor analytics exported",
      successDescription:
        "Excel workbook includes KPIs, award history, and ranking history.",
    },
  );

  const kpis = data?.executive?.kpis ?? {};
  const charts = data?.executive?.charts ?? {};
  const reportCurrency = kpis.currency || "INR";
  const formatMoney = (value) => formatCurrency(value, reportCurrency);
  const formatCompact = (value) => compactMoney(value, reportCurrency);

  const kpiItems = [
    { label: "RFQs Invited", value: kpis.rfqsInvited ?? 0 },
    { label: "RFQs Participated", value: kpis.rfqsParticipated ?? 0, color: "#2563eb" },
    { label: "RFQs Won", value: kpis.rfqsWon ?? 0, color: "#10b981" },
    { label: "RFQs Lost", value: kpis.rfqsLost ?? 0, color: "#64748b" },
    { label: "Win Rate", value: kpis.winRate ?? 0, suffix: "%" },
    { label: "Response Rate", value: kpis.responseRate ?? 0, suffix: "%" },
    {
      label: "Awarded Value",
      value: formatMoney(kpis.totalAwardedValue),
      hint: kpis.currencyMixed ? "Mixed currencies" : undefined,
    },
    {
      label: "PO Value",
      value: formatMoney(kpis.poValue),
    },
    {
      label: "Avg Ranking",
      value: kpis.averageRanking ?? "—",
    },
  ];

  const widgetItems = [
    { label: "Open Invitations", value: data?.widgets?.openInvitations ?? 0 },
    { label: "Pending Evaluations", value: data?.widgets?.pendingEvaluations ?? 0 },
    { label: "Active Negotiations", value: data?.widgets?.activeNegotiations ?? 0 },
    { label: "Closing Today", value: data?.widgets?.closingToday ?? 0 },
  ];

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
              <PieChartCard
                title="Invitations by Status"
                data={(charts.invitationsByStatus ?? []).map((d) => ({
                  ...d,
                  name: labelStatus(d.name),
                }))}
              />
            </Col>
            <Col xs={24} lg={12}>
              <BarChartCard title="Invitations by Category" data={charts.invitationsByCategory} />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard
                title="Participation Trend"
                data={charts.monthlyParticipation}
                color="#2563eb"
              />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard title="Awards Trend" data={charts.monthlyAwards} color="#10b981" formatValue={formatCompact} />
            </Col>
          </Row>
        </>
      ),
    },
    {
      key: "performance",
      label: "Performance",
      children: (
        <>
          <ReportTable
            title="Award History"
            rowKey="rfqCode"
            dataSource={data?.performance?.awardHistory ?? []}
            exportable
            onExport={() => {
              const history = data?.performance?.awardHistory ?? [];
              if (!history.length) return;
              exportSectionToCsv("vendor-awards", history, [
                { title: "RFQ", dataIndex: "rfqCode" },
                { title: "Title", dataIndex: "title" },
                { title: "Rank", dataIndex: "rank" },
                { title: "Awarded Amount", dataIndex: "awardedAmount" },
              ]);
            }}
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title", ellipsis: true },
              { title: "Category", dataIndex: "category" },
              { title: "Rank", dataIndex: "rankLabel" },
              {
                title: "Awarded",
                dataIndex: "awardedAmount",
                render: (v, record) => formatCurrency(v, record.currency || reportCurrency),
              },
              {
                title: "Awarded At",
                dataIndex: "awardedAt",
                render: (v) => formatDateTime(v),
              },
            ]}
          />
          <ReportTable
            title="Ranking History"
            rowKey={(row) => `${row.rfqCode}-${row.rank}`}
            dataSource={data?.performance?.rankingHistory ?? []}
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title", ellipsis: true },
              { title: "Rank", dataIndex: "rankLabel" },
              { title: "Status", dataIndex: "status", render: (v) => titleCaseStatus(v) },
            ]}
          />
        </>
      ),
    },
    {
      key: "spend",
      label: "Spend & POs",
      children: (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <BarChartCard title="Spend by Category" data={data?.spend?.byCategory} formatValue={formatCompact} />
            </Col>
            <Col xs={24} lg={12}>
              <LineChartCard title="Spend by Month" data={data?.spend?.byMonth} formatValue={formatCompact} />
            </Col>
          </Row>
          <ReportTable
            title="Purchase Orders"
            rowKey="poCode"
            dataSource={data?.spend?.purchaseOrders ?? []}
            columns={[
              { title: "PO", dataIndex: "poCode" },
              { title: "RFQ", dataIndex: "rfqCode" },
              {
                title: "Amount",
                dataIndex: "amount",
                render: (v, record) => formatCurrency(v, record.currency || reportCurrency),
              },
              { title: "Status", dataIndex: "status", render: (v) => getStatusMeta(v).label },
              {
                title: "Issued",
                dataIndex: "issuedAt",
                render: (v) => formatDateTime(v),
              },
            ]}
          />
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
              { label: "Threads", value: data?.negotiation?.totalThreads ?? 0 },
              {
                label: "Success Rate",
                value: data?.negotiation?.successRate ?? 0,
                suffix: "%",
              },
            ]}
          />
          <ReportTable
            title="Negotiation History"
            rowKey="rfqCode"
            dataSource={data?.negotiation?.history ?? []}
            columns={[
              { title: "RFQ", dataIndex: "rfqCode" },
              { title: "Title", dataIndex: "title" },
              { title: "Status", dataIndex: "status", render: (v) => titleCaseStatus(v) },
              { title: "Messages", dataIndex: "messages" },
            ]}
          />
        </>
      ),
    },
  ];

  const summaryRows = buildVendorReportSummaryRows(kpis);
  const exportRows = [
    { metric: "Report Period", value: formatVendorReportPeriod(params) },
    ...summaryRows,
  ];

  const handleExportCsv = () => {
    exportSectionToCsv("vendor-analytics-summary", exportRows, [
      { title: "Metric", dataIndex: "metric" },
      { title: "Value", dataIndex: "value" },
    ]);
  };

  const [activeTab, setActiveTab] = useState(tabItems[0]?.key);
  const currentTab = tabItems.find((item) => item.key === activeTab) ?? tabItems[0];

  const handleExportPdf = () => {
    const printWin = window.open("", "_blank", "width=900,height=700");
    if (!printWin) {
      message.warning("Allow pop-ups to export this report as PDF.");
      return;
    }
    const rowsHtml = exportRows
      .map(
        (r) =>
          `<tr><td style="padding:8px 12px;border:1px solid #e5e7eb;">${escapeReportHtml(r.metric)}</td><td style="padding:8px 12px;border:1px solid #e5e7eb;">${escapeReportHtml(r.value)}</td></tr>`,
      )
      .join("");
    printWin.document.write(`
      <html>
        <head><title>Vendor Analytics Center</title></head>
        <body style="font-family:Arial,sans-serif;padding:24px;color:#111827;">
          <h2 style="margin-bottom:4px;color:#701a40;">Vendor Analytics Center</h2>
          <p style="margin-top:0;color:#6b7280;">${escapeReportHtml(currentTab?.label ?? "Executive Dashboard")} · ${escapeReportHtml(formatVendorReportPeriod(params))}</p>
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
        title="Vendor Analytics Center"
        subtitle="Participation, win rate, awards, and commercial performance"
        backPath={VENDOR_ROUTES.home}
      >
        <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
          <DatePicker.RangePicker
            value={range}
            onChange={(nextRange) => setRange(nextRange)}
            allowClear
            format="DD MMM YYYY"
            presets={[
              { label: "Last 30 days", value: [dayjs().subtract(30, "day"), dayjs()] },
              { label: "Last 90 days", value: [dayjs().subtract(90, "day"), dayjs()] },
              { label: "This year", value: [dayjs().startOf("year"), dayjs()] },
            ]}
            aria-label="Vendor report date range"
          />
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={() => refetch()} loading={isFetching}>
              Refresh
            </Button>
          <ExportPopoverButton
            title="Export vendor report"
            subtitle="Exports use the selected report period."
            showDateRange={false}
            loading={isFetching || exporting}
            onDownload={({ format }) => {
              if (format === "xlsx") {
                runExcelExport(params);
              } else if (format === "csv") {
                handleExportCsv();
              } else if (format === "pdf") {
                handleExportPdf();
              }
            }}
          />
          </Space>
        </Flex>

        {error ? (
          <EmptyState
            description="Failed to load vendor analytics"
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
