import React, { useCallback, useState } from "react";
import { Card, DatePicker, Input, Space, Typography, Button } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import useDebouncedValue from "@hooks/useDebouncedValue";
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
  const [actionInput, setActionInput] = useState("");
  const action = useDebouncedValue(actionInput);
  const [searchRfqId, setSearchRfqId] = useState("");
  const [dateRange, setDateRange] = useState(null);

  const handleDebouncedRfqSearch = useCallback((value) => {
    setSearchRfqId(value);
    setPage(1);
  }, []);

  const { data, isLoading, isFetching, error, refetch } = useListAuditLogsQuery(
    {
      page,
      limit,
      action: action?.trim() || undefined,
      rfqId: searchRfqId || undefined,
      fromDate: dateRange?.[0]?.format("YYYY-MM-DD"),
      toDate: dateRange?.[1]?.format("YYYY-MM-DD"),
    },
    { skip: skipQuery },
  );

  const exportParams = {
    action: action?.trim() || undefined,
    rfqId: searchRfqId || undefined,
    fromDate: dateRange?.[0]?.format("YYYY-MM-DD"),
    toDate: dateRange?.[1]?.format("YYYY-MM-DD"),
  };

  const { exporting, runExport } = useExcelExport(
    () => downloadAuditLogsExport(exportParams),
    {
      successMessage: "Audit logs exported",
      successDescription: "Excel file includes filtered audit trail entries.",
    },
  );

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
          <Text type="secondary" style={{ fontSize: 12 }}>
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
        title="Audit Logs"
        subtitle="Platform-wide procurement activity trail"
        backPath={BUYER_ROUTES.home}
       
      >
        <Space wrap style={{ marginBottom: 16 }}>
          <DebouncedSearch
            placeholder="Filter by RFQ ID..."
            onDebouncedChange={handleDebouncedRfqSearch}
            style={{ width: 240 }}
          />
          <Input.Search
            placeholder="Filter by action..."
            allowClear
            value={actionInput}
            onChange={(e) => {
              setActionInput(e.target.value);
              setPage(1);
            }}
            onSearch={(value) => {
              setActionInput(value);
              setPage(1);
            }}
            style={{ width: 200 }}
          />
          <RangePicker
            value={dateRange}
            onChange={(values) => {
              setDateRange(values);
              setPage(1);
            }}
          />
          <Button
            icon={<DownloadOutlined />}
            loading={exporting}
            onClick={() => runExport()}
          >
            Export Excel
          </Button>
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
