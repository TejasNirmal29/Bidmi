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
    () => downloadVendorReportExport(params),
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
    {
      label: "Avg Score",
      value: kpis.averageScore ?? "—",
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
            onExport={() =>
              exportSectionToCsv("vendor-awards", data?.performance?.awardHistory, [
                { title: "RFQ", dataIndex: "rfqCode" },
                { title: "Title", dataIndex: "title" },
                { title: "Rank", dataIndex: "rank" },
                { title: "Awarded Amount", dataIndex: "awardedAmount" },
              ])
            }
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
              { title: "Score", dataIndex: "totalScore" },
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

  const handleExportCsv = () => {
    exportSectionToCsv("vendor-analytics-summary", [
      { metric: "RFQs Invited", value: kpis.rfqsInvited },
      { metric: "Win Rate %", value: kpis.winRate },
      { metric: "Awarded Value", value: kpis.totalAwardedValue },
    ], [
      { title: "Metric", dataIndex: "metric" },
      { title: "Value", dataIndex: "value" },
    ]);
  };

  return (
    <AppLayout>
      <PageShell
        title="Vendor Analytics Center"
        subtitle="Participation, win rate, awards, and commercial performance"
        backPath={VENDOR_ROUTES.home}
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
            description="Failed to load vendor analytics"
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
