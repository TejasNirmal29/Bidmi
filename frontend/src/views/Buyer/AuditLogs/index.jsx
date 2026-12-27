import React, { useCallback, useState } from "react";
import { Card, DatePicker, Space, Typography, Button } from "antd";
import ExportPopoverButton from "@components/Reports/ExportPopoverButton";
import { exportSectionToCsv } from "@utils/reports/export";
import DebouncedSearch from "@components/common/DebouncedSearch";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import EmptyState from "@components/common/EmptyState";
import { BUYER_ROUTES } from "@constants/buyer";
import { useListAuditLogsQuery } from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { canAccessAuditLogs } from "@utils/auth/roles";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import { Navigate } from "react-router-dom";
import { formatDateTime } from "@utils/buyer/format";
import { downloadAuditLogsExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

const { Text } = Typography;
const { RangePicker } = DatePicker;

export default function AuditLogs() {
  const { skipQuery } = useBuyerAuth();
  const { data: profile } = useGetMeQuery(undefined, { skip: skipQuery });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [action, setAction] = useState("");
  const [searchRfqId, setSearchRfqId] = useState("");
  const [dateRange, setDateRange] = useState(null);

  const handleDebouncedRfqSearch = useCallback((value) => {
    setSearchRfqId(value);
    setPage(1);
  }, []);

  const handleDebouncedAction = useCallback((value) => {
    setAction(value);
    setPage(1);
  }, []);

  const { data, isLoading, isFetching, error, refetch } = useListAuditLogsQuery(
    {
      page,
      limit,
      action: action?.trim() || undefined,
      ...(searchRfqId
        ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchRfqId.trim())
          ? { rfqId: searchRfqId.trim() }
          : { search: searchRfqId.trim() }
        : {}),
      fromDate: dateRange?.[0]?.format("YYYY-MM-DD"),
      toDate: dateRange?.[1]?.format("YYYY-MM-DD"),
    },
    { skip: skipQuery },
  );

  const exportParams = {
    action: action?.trim() || undefined,
    ...(searchRfqId
      ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchRfqId.trim())
        ? { rfqId: searchRfqId.trim() }
        : { search: searchRfqId.trim() }
      : {}),
    fromDate: dateRange?.[0]?.format("YYYY-MM-DD"),
    toDate: dateRange?.[1]?.format("YYYY-MM-DD"),
  };

  const { exporting, runExport } = useExcelExport(
    (overrideParams = exportParams) => downloadAuditLogsExport(overrideParams),
    {
      successMessage: "Audit logs exported",
      successDescription: "Excel file includes filtered audit trail entries.",
    },
  );

  const handleExportAuditLogs = ({ fromDate, toDate, format }) => {
    const formattedFrom = fromDate ? fromDate.slice(0, 10) : exportParams.fromDate;
    const formattedTo = toDate ? toDate.slice(0, 10) : exportParams.toDate;
    if (format === "xlsx") {
      runExport({ ...exportParams, fromDate: formattedFrom, toDate: formattedTo });
      return;
    }
    const filtered = rows.filter((r) => {
      const ts = r.occurredAt ?? r.createdAt;
      const t = ts ? new Date(ts).getTime() : 0;
      if (fromDate && t < new Date(fromDate).getTime()) return false;
      if (toDate && t > new Date(toDate).getTime()) return false;
      return true;
    });
    if (format === "pdf") {
      const printWin = window.open("", "_blank", "width=960,height=700");
      if (!printWin) return;
      const rowsHtml = filtered
        .map(
          (r) =>
            `<tr>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${formatDateTime(r.occurredAt ?? r.createdAt)}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.action ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.description ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.entityType ?? ""}${r.entityId ? ` (${r.entityId})` : ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.performedBy ?? r.actorName ?? r.actorEmail ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.rfqId ?? ""}</td>
            </tr>`,
        )
        .join("");
      printWin.document.write(`
        <html>
          <head><title>Audit Logs</title></head>
          <body style="font-family:Arial,sans-serif;padding:24px;color:#111827;">
            <h2 style="margin-bottom:4px;color:#701a40;">Audit Logs</h2>
            <table style="border-collapse:collapse;width:100%;margin-top:16px;font-size:12px;">
              <thead>
                <tr style="background:#f9fafb;text-align:left;">
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">When</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Action</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Description</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Entity</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Performed By</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">RFQ</th>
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
      return;
    }
    const exportRows = filtered.map((row) => ({
      ...row,
      occurredAt: row.occurredAt ?? row.createdAt,
      performedBy:
        typeof row.performedBy === "object"
          ? row.performedBy?.name ?? row.performedByUserId
          : row.performedBy ?? row.performedByUserId,
    }));
    exportSectionToCsv("buyer-audit-logs", exportRows, [
      { title: "When", dataIndex: "occurredAt" },
      { title: "Action", dataIndex: "action" },
      { title: "Description", dataIndex: "description" },
      { title: "Entity Type", dataIndex: "entityType" },
      { title: "Entity ID", dataIndex: "entityId" },
      { title: "Performed By", dataIndex: "performedBy" },
      { title: "RFQ ID", dataIndex: "rfqId" },
    ]);
  };

  const rows = data?.data ?? [];
  const meta = {
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };

  const columns = [
    {
      title: "When",
      dataIndex: "occurredAt",
      key: "occurredAt",
      render: (value) => formatDateTime(value),
    },
    {
      title: "Action",
      dataIndex: "action",
      key: "action",
      render: (value) => <Text strong>{value}</Text>,
    },
    {
      title: "Description",
      dataIndex: "description",
      key: "description",
    },
    {
      title: "Entity",
      key: "entity",
      render: (_, record) => (
        <div>
          <Text>{record.entityType}</Text>
          <br />
          <Text type="secondary">
            {record.entityId}
          </Text>
        </div>
      ),
    },
    {
      title: "Performed By",
      key: "performedBy",
      render: (_, record) => record.performedBy?.name ?? record.performedByUserId,
    },
    {
      title: "RFQ",
      dataIndex: "rfqId",
      key: "rfqId",
      render: (value) => value ?? "—",
    },
  ];

  if (!skipQuery && profile && !canAccessAuditLogs(profile)) {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }

  return (
    <AppLayout>
      <PageShell
        title="Audit"
        subtitle="Platform-wide procurement activity trail"
        backPath={BUYER_ROUTES.home}
       
      >
        <Space wrap style={{ marginBottom: 16 }}>
          <DebouncedSearch
            placeholder="Filter by RFQ ID..."
            onDebouncedChange={handleDebouncedRfqSearch}
            style={{ width: 240 }}
          />
          <DebouncedSearch
            placeholder="Filter by action..."
            onDebouncedChange={handleDebouncedAction}
            style={{ width: 200 }}
          />
          <ExportPopoverButton
            title="Export audit logs"
            loading={exporting}
            onDownload={handleExportAuditLogs}
          />
        </Space>

        <Card style={{ borderRadius: 12 }}>
          {error ? (
            <EmptyState
              description="Failed to load audit logs"
              actionLabel="Retry"
              onAction={refetch}
            />
          ) : (
            <DataTable
              rowKey="id"
              columns={columns}
              dataSource={rows}
              loading={isLoading || isFetching}
              meta={meta}
              onChange={(nextPage, nextLimit) => {
                setPage(nextPage);
                setLimit(nextLimit);
              }}
            />
          )}
        </Card>
      </PageShell>
    </AppLayout>
  );
}
