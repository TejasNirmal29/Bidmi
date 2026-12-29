import { useCallback, useMemo, useState } from "react";
import {
  Card,
  DatePicker,
  Descriptions,
  Flex,
  Modal,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import EmptyState from "@components/common/EmptyState";
import DebouncedSearch from "@components/common/DebouncedSearch";
import Constants from "@constants";
import { useListPlatformAuditQuery } from "@redux/api/platformApi";
import { formatDateTime } from "@utils/buyer/format";
import ExportPopoverButton from "@components/Reports/ExportPopoverButton";
import { exportSectionToCsv } from "@utils/reports/export";

const { Text } = Typography;
const { RangePicker } = DatePicker;

function actionTagColor(action) {
  const value = String(action ?? "").toLowerCase();
  if (
    value.includes("softdeleted") ||
    value.includes("suspended") ||
    value.includes("deactivated") ||
    value.includes("cancelled") ||
    value.includes("blacklisted")
  ) {
    return "red";
  }
  if (
    value.includes("created") ||
    value.includes("activated") ||
    value.includes("restored") ||
    value.includes("assigned")
  ) {
    return "green";
  }
  if (value.includes("updated") || value.includes("changed")) {
    return "blue";
  }
  return "default";
}

function shortenId(id) {
  if (!id) return "—";
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

export default function PlatformAuditTrail() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [dateRange, setDateRange] = useState(null);
  const [selectedAudit, setSelectedAudit] = useState(null);

  const handleDebouncedSearch = useCallback((value) => {
    setSearch(value);
    setPage(1);
  }, []);

  const handleDebouncedAction = useCallback((value) => {
    setAction(value);
    setPage(1);
  }, []);

  const queryParams = useMemo(
    () => ({
      page,
      limit,
      ...(search.trim() && { search: search.trim() }),
      ...(action.trim() && { action: action.trim() }),
      ...(dateRange?.[0] && { fromDate: dateRange[0].format("YYYY-MM-DD") }),
      ...(dateRange?.[1] && { toDate: dateRange[1].format("YYYY-MM-DD") }),
    }),
    [page, limit, search, action, dateRange],
  );

  const { data, isLoading, isFetching, error, refetch } =
    useListPlatformAuditQuery(queryParams);

  const rows = useMemo(() => {
    if (Array.isArray(data?.data)) return data.data;
    if (Array.isArray(data)) return data;
    return [];
  }, [data]);

  const meta = useMemo(
    () => ({
      page: data?.meta?.page ?? page,
      limit: data?.meta?.limit ?? limit,
      total: data?.meta?.total ?? 0,
    }),
    [data?.meta, page, limit],
  );

  const columns = useMemo(
    () => [
      {
        title: "When",
        dataIndex: "occurredAt",
        key: "occurredAt",
        width: 170,
        render: (value) => formatDateTime(value),
      },
      {
        title: "Action",
        dataIndex: "action",
        key: "action",
        width: 220,
        render: (action, record) => (
          <Tag
            color={actionTagColor(action)}
            style={{ whiteSpace: "normal", wordBreak: "break-word", maxWidth: "100%", marginInlineEnd: 0 }}
          >
            {record.actionLabel ?? action ?? "—"}
          </Tag>
        ),
      },
      {
        title: "Description",
        dataIndex: "description",
        key: "description",
        width: 280,
        ellipsis: { showTitle: true },
        render: (value) => value || "—",
      },
      {
        title: "Organization",
        key: "organization",
        width: 200,
        render: (_, record) =>
          record.organization ? (
            <Space direction="vertical" size={0}>
              <Text>{record.organization.name}</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {record.organization.id}
              </Text>
            </Space>
          ) : (
            <Tag>Platform</Tag>
          ),
      },
      {
        title: "Actor",
        key: "actor",
        width: 200,
        render: (_, record) => {
          const actor = record.actor;
          if (!actor) {
            return <Text type="secondary">System</Text>;
          }
          return (
            <Space direction="vertical" size={0}>
              <Text>{actor.name || "—"}</Text>
              {actor.email ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {actor.email}
                </Text>
              ) : null}
            </Space>
          );
        },
      },
      {
        title: "Entity",
        key: "entity",
        width: 180,
        render: (_, record) => (
          <Space direction="vertical" size={0}>
            <Text>{record.entityType || "—"}</Text>
            {record.entityId ? (
              <Tooltip title={record.entityId}>
                <Text type="secondary" style={{ fontSize: 12 }} copyable={{ text: record.entityId }}>
                  {shortenId(record.entityId)}
                </Text>
              </Tooltip>
            ) : (
              <Text type="secondary">—</Text>
            )}
          </Space>
        ),
      },
      {
        title: "IP",
        dataIndex: "ipAddress",
        key: "ipAddress",
        width: 130,
        render: (value) => value || "—",
      },
    ],
    [],
  );

  const handleExportAudit = ({ fromDate, toDate, format }) => {
    const filtered = rows
      .map((r) => ({
        ...r,
        createdAt: r.createdAt ?? r.occurredAt,
        actorEmail: r.actorEmail ?? r.actor?.email,
        actorName: r.actorName ?? r.actor?.name,
        organizationName: r.organizationName ?? r.organization?.name,
      }))
      .filter((r) => {
        const t = r.createdAt ? new Date(r.createdAt).getTime() : 0;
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
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${formatDateTime(r.createdAt)}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.action ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.actorEmail ?? r.actorName ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.organizationName ?? ""}</td>
              <td style="padding:6px 10px;border:1px solid #e5e7eb;">${r.entityType ?? ""}</td>
            </tr>`,
        )
        .join("");
      printWin.document.write(`
        <html>
          <head><title>Audit Trail</title></head>
          <body style="font-family:Arial,sans-serif;padding:24px;color:#111827;">
            <h2 style="margin-bottom:4px;color:#701a40;">Audit Trail</h2>
            <table style="border-collapse:collapse;width:100%;margin-top:16px;font-size:12px;">
              <thead>
                <tr style="background:#f9fafb;text-align:left;">
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">When</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Action</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Actor</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Organization</th>
                  <th style="padding:6px 10px;border:1px solid #e5e7eb;">Entity</th>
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
    exportSectionToCsv("platform-audit-trail", filtered, [
      { title: "When", dataIndex: "createdAt" },
      { title: "Action", dataIndex: "action" },
      { title: "Description", dataIndex: "description" },
      { title: "Actor", dataIndex: "actorEmail" },
      { title: "Organization", dataIndex: "organizationName" },
      { title: "Entity", dataIndex: "entityType" },
      { title: "IP", dataIndex: "ipAddress" },
    ]);
  };

  return (
    <AppLayout>
      <PageShell
        title="Audit Trail"
        subtitle="Platform operator and tenant lifecycle actions"
        backPath={Constants.Paths.PLATFORM_HOME}
      >
        <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
          <Space wrap>
            <DebouncedSearch
              placeholder="Search actor, org, entity, action…"
              onDebouncedChange={handleDebouncedSearch}
              style={{ width: 280 }}
            />
            <DebouncedSearch
              placeholder="Filter by action…"
              onDebouncedChange={handleDebouncedAction}
              style={{ width: 200 }}
            />
            <RangePicker
              value={dateRange}
              onChange={(values) => {
                setDateRange(values);
                setPage(1);
              }}
            />
          </Space>
          <ExportPopoverButton
            title="Export audit trail"
            formats={[
              { value: "csv", label: "CSV" },
              { value: "pdf", label: "PDF" },
            ]}
            onDownload={handleExportAudit}
          />
        </Flex>

        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 12 }}>
          {error ? (
            <div style={{ padding: 24 }}>
              <EmptyState
                description="Failed to load audit trail"
                actionLabel="Retry"
                onAction={refetch}
              />
            </div>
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
              scroll={{ x: 1400 }}
              onRow={(record) => ({
                onClick: () => setSelectedAudit(record),
                style: { cursor: "pointer" },
              })}
              locale={{
                emptyText: (
                  <EmptyState description="No audit events match these filters" />
                ),
              }}
            />
          )}
        </Card>

        <Modal
          title="Audit Event Details"
          open={Boolean(selectedAudit)}
          onCancel={() => setSelectedAudit(null)}
          footer={null}
          width={640}
        >
          {selectedAudit ? (
            <Descriptions size="small" bordered column={1}>
              <Descriptions.Item label="When">{formatDateTime(selectedAudit.occurredAt ?? selectedAudit.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="Action">
                <Tag color={actionTagColor(selectedAudit.action)}>{selectedAudit.actionLabel ?? selectedAudit.action ?? "—"}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Description">{selectedAudit.description || "—"}</Descriptions.Item>
              <Descriptions.Item label="Organization">
                {selectedAudit.organization ? `${selectedAudit.organization.name} (${selectedAudit.organization.id})` : "Platform"}
              </Descriptions.Item>
              <Descriptions.Item label="Actor">
                {selectedAudit.actor ? `${selectedAudit.actor.name || "—"} (${selectedAudit.actor.email || "—"})` : "System"}
              </Descriptions.Item>
              <Descriptions.Item label="Entity">
                {`${selectedAudit.entityType || "—"} ${selectedAudit.entityId ? `· ${selectedAudit.entityId}` : ""}`}
              </Descriptions.Item>
              <Descriptions.Item label="IP Address">{selectedAudit.ipAddress || "—"}</Descriptions.Item>
            </Descriptions>
          ) : null}
        </Modal>
      </PageShell>
    </AppLayout>
  );
}
