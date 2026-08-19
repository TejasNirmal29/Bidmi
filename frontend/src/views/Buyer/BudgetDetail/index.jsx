import React, { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Progress,
  Row,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import {
  DeleteOutlined,
  DollarOutlined,
  EditOutlined,
  LockOutlined,
  SafetyOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency, formatDateTime } from "@utils/buyer/format";
import {
  BUDGET_MONTHS,
  budgetTransactionLabel,
  findBudgetGroup,
  utilizationColor,
} from "@utils/buyer/budget";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import {
  useDeleteBudgetMutation,
  useGetBudgetSummaryQuery,
  useListBudgetsQuery,
} from "@redux/features/bid/bidApi";

const { Text } = Typography;

function amountFor(lines, category) {
  const line = (lines ?? []).find(
    (item) => item.category.toLowerCase() === category.toLowerCase(),
  );
  return Number(line?.amount ?? 0);
}

function remainingFor(summaryLines, category) {
  const line = (summaryLines ?? []).find(
    (item) => item.category.toLowerCase() === category.toLowerCase(),
  );
  if (!line) return null;
  return Number(line.available ?? 0);
}

export default function BudgetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canCreateRfq, canAdminRfqActions } = useBuyerAuth();
  const { data: budgets = [], isLoading } = useListBudgetsQuery(
    {},
    { skip: skipQuery },
  );
  const group = useMemo(() => findBudgetGroup(budgets, id), [budgets, id]);
  const {
    data: summary,
    isLoading: loadingSummary,
  } = useGetBudgetSummaryQuery(group?.id, {
    skip: skipQuery || !group?.id,
  });
  const [deleteBudget, { isLoading: deleting }] = useDeleteBudgetMutation();

  const categories = useMemo(() => {
    const names = new Set();
    for (const line of group?.yearBudget?.lines ?? []) names.add(line.category);
    for (const month of group?.months ?? []) {
      for (const line of month.lines ?? []) names.add(line.category);
    }
    for (const line of summary?.lines ?? []) names.add(line.category);
    return [...names];
  }, [group, summary?.lines]);

  const handleDelete = async () => {
    if (!group?.id) return;
    const ok = await confirmDeleteSoft({
      title: "Remove this year budget?",
      content: `${group.department} · ${group.year} and all monthly budgets for that year will be deleted.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deleteBudget(group.id).unwrap();
      notify("success", { message: "Budget removed" });
      navigate(BUYER_ROUTES.budgets);
    } catch (error) {
      notify("error", {
        message: "Failed to remove budget",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const monthRows = useMemo(() => {
    if (!group) return [];
    return BUDGET_MONTHS.map((month) => {
      const row = group.months.find((item) => item.month === month.value);
      const values = Object.fromEntries(
        categories.map((category) => [category, amountFor(row?.lines, category)]),
      );
      const remaining = Object.fromEntries(
        categories.map((category) => [
          `${category}__remaining`,
          remainingFor(summary?.lines, category),
        ]),
      );
      const plannedTotal = Object.values(values).reduce(
        (sum, value) => sum + Number(value || 0),
        0,
      );
      return {
        key: month.value,
        month: month.label,
        total: plannedTotal,
        ...values,
        ...remaining,
      };
    });
  }, [group, categories, summary?.lines]);

  const yearRow = useMemo(() => {
    if (!group) return null;
    const values = Object.fromEntries(
      categories.map((category) => [
        category,
        amountFor(group.yearBudget?.lines, category),
      ]),
    );
    const remaining = Object.fromEntries(
      categories.map((category) => [
        `${category}__remaining`,
        remainingFor(summary?.lines, category),
      ]),
    );
    return {
      key: "year",
      month: `Year ${group.year}`,
      total: group.totalAmount,
      ...values,
      ...remaining,
    };
  }, [group, categories, summary?.lines]);

  const amountColumns = categories.map((category) => ({
    title: category,
    dataIndex: category,
    render: (value) => formatCurrency(value, group?.currency || "INR"),
  }));

  const remainingColumns = categories.map((category) => ({
    title: `${category} left`,
    dataIndex: `${category}__remaining`,
    render: (value) =>
      value == null
        ? "—"
        : formatCurrency(value, group?.currency || "INR"),
  }));

  const txTagColor = { COMMIT: "processing", SPEND: "success", RELEASE: "warning" };
  const ledgerColumns = [
    {
      title: "Date",
      dataIndex: "occurredAt",
      width: 160,
      render: (value) => <Text style={{ fontSize: 13 }}>{formatDateTime(value)}</Text>,
    },
    {
      title: "Type",
      dataIndex: "type",
      width: 110,
      render: (value) => (
        <Tag color={txTagColor[value] || "default"} style={{ margin: 0 }}>
          {budgetTransactionLabel(value)}
        </Tag>
      ),
    },
    {
      title: "PO",
      dataIndex: "poCode",
      width: 130,
      render: (value) => value ? <Text code>{value}</Text> : <Text type="secondary">—</Text>,
    },
    {
      title: "RFQ",
      dataIndex: "rfqCode",
      render: (value, record) =>
        value ? (
          <span>
            <Text code>{value}</Text>
            {record.rfqTitle ? <Text type="secondary"> · {record.rfqTitle}</Text> : ""}
          </span>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: "Category",
      dataIndex: "category",
      width: 140,
    },
    {
      title: "Amount",
      dataIndex: "amount",
      width: 140,
      align: "right",
      render: (value, record) => (
        <Text strong style={{ color: record.type === "RELEASE" ? "#389e0d" : undefined }}>
          {record.type === "RELEASE" ? "+" : ""}{formatCurrency(value, summary?.currency || group?.currency || "INR")}
        </Text>
      ),
    },
    {
      title: "By",
      dataIndex: "performedBy",
      width: 120,
      render: (value) => value ?? <Text type="secondary">—</Text>,
    },
    {
      title: "Note",
      dataIndex: "note",
      ellipsis: true,
      render: (value) => value ?? <Text type="secondary">—</Text>,
    },
  ];

  if (!isLoading && !group) {
    return (
      <AppLayout>
        <PageShell title="Budget" backPath={BUYER_ROUTES.budgets}>
          <Card style={{ borderRadius: 16 }}>
            <Empty description="Budget not found" />
          </Card>
        </PageShell>
      </AppLayout>
    );
  }

  const currency = summary?.currency || group?.currency || "INR";

  return (
    <AppLayout>
      <PageShell
        title={group ? `${group.department} · ${group.year}` : "Budget"}
        subtitle="Planned amounts, utilization, and spend ledger"
        backPath={BUYER_ROUTES.budgets}
        breadcrumbs={[
          { label: "Budgetary", path: BUYER_ROUTES.budgets },
          { label: group ? `${group.department} ${group.year}` : "View" },
        ]}
      >
        <Flex vertical gap={16}>
          <Flex justify="space-between" wrap="wrap" gap={8}>
            <Space>
              {group?.hasMonths ? (
                <Tag color="blue">Year + 12 months</Tag>
              ) : (
                <Tag>Year only</Tag>
              )}
              {group?.currency ? <Tag>{group.currency}</Tag> : null}
              <Text strong>
                {group
                  ? formatCurrency(group.totalAmount, group.currency || "INR")
                  : null}
              </Text>
            </Space>
            <Space>
              {canCreateRfq && group?.id ? (
                <Button
                  icon={<EditOutlined />}
                  onClick={() => navigate(BUYER_ROUTES.editBudget(group.id))}
                >
                  Edit
                </Button>
              ) : null}
              {canAdminRfqActions && group?.id ? (
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  loading={deleting}
                  onClick={handleDelete}
                >
                  Remove
                </Button>
              ) : null}
            </Space>
          </Flex>

          <Card loading={loadingSummary} style={{ borderRadius: 16 }}>
            {(() => {
              const planned = Number(summary?.planned ?? group?.totalAmount ?? 0);
              const committed = Number(summary?.committed ?? 0);
              const spent = Number(summary?.spent ?? 0);
              const avail = Number(summary?.available ?? 0);
              const usedPct = planned > 0 ? Math.min(100, Math.round(((committed + spent) / planned) * 100)) : 0;
              const cards = [
                { icon: <DollarOutlined />, label: "Planned", value: planned, bg: "#f0f5ff", border: "#d6e4ff", color: "#1677ff" },
                { icon: <LockOutlined />, label: "Committed", value: committed, bg: "#fff7e6", border: "#ffe58f", color: "#d48806" },
                { icon: <SafetyOutlined />, label: "Spent", value: spent, bg: "#f6ffed", border: "#b7eb8f", color: "#389e0d" },
                { icon: <WalletOutlined />, label: "Available", value: avail, bg: avail < 0 ? "#fff2f0" : "#f6ffed", border: avail < 0 ? "#ffccc7" : "#b7eb8f", color: avail < 0 ? "#cf1322" : "#389e0d" },
              ];
              return (
                <Flex vertical gap={16}>
                  <Row gutter={[12, 12]}>
                    {cards.map((c) => (
                      <Col xs={12} md={6} key={c.label}>
                        <div style={{ padding: "16px 14px", borderRadius: 12, background: c.bg, border: `1px solid ${c.border}`, textAlign: "center" }}>
                          <span style={{ fontSize: 22, color: c.color }}>{c.icon}</span>
                          <Text type="secondary" style={{ display: "block", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 6 }}>{c.label}</Text>
                          <Text strong style={{ display: "block", fontSize: 18, color: c.color, marginTop: 2 }}>{formatCurrency(c.value, currency)}</Text>
                        </div>
                      </Col>
                    ))}
                  </Row>
                  <div style={{ padding: "0 4px" }}>
                    <Flex justify="space-between" style={{ marginBottom: 4 }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>Overall utilization</Text>
                      <Text style={{ fontSize: 12, fontWeight: 600, color: utilizationColor(usedPct) }}>{usedPct}%</Text>
                    </Flex>
                    <Progress
                      percent={usedPct}
                      showInfo={false}
                      size={["100%", 10]}
                      strokeColor={
                        usedPct > 100
                          ? { from: "#ff4d4f", to: "#cf1322" }
                          : usedPct > 80
                            ? { from: "#faad14", to: "#d48806" }
                            : { from: "#52c41a", to: "#389e0d" }
                      }
                      trailColor="#e8e8e8"
                    />
                  </div>
                </Flex>
              );
            })()}
          </Card>

          <Card title="Year total" loading={isLoading} style={{ borderRadius: 16 }}>
            {yearRow && categories.length ? (
              <Table
                size="small"
                pagination={false}
                rowKey="key"
                dataSource={[yearRow]}
                columns={[
                  { title: "Period", dataIndex: "month", width: 140 },
                  ...amountColumns,
                  {
                    title: "Total",
                    dataIndex: "total",
                    render: (value) => formatCurrency(value, currency),
                  },
                  ...remainingColumns,
                ]}
                scroll={{ x: true }}
              />
            ) : (
              <Empty description="No year total saved" />
            )}
          </Card>

          <Card title="Monthly budgets" loading={isLoading} style={{ borderRadius: 16 }}>
            {group?.hasMonths ? (
              <Table
                size="small"
                pagination={false}
                rowKey="key"
                dataSource={monthRows}
                columns={[
                  { title: "Month", dataIndex: "month", width: 140, fixed: "left" },
                  ...amountColumns,
                  {
                    title: "Total",
                    dataIndex: "total",
                    render: (value) => formatCurrency(value, currency),
                  },
                  ...remainingColumns,
                ]}
                scroll={{ x: true }}
              />
            ) : (
              <Empty description="No monthly budgets for this year" />
            )}
          </Card>

          <Card
            title="Spend ledger"
            loading={loadingSummary}
            style={{ borderRadius: 16 }}
            extra={
              summary?.transactions?.length ? (
                <Text type="secondary">Recent {summary.transactions.length} entries</Text>
              ) : null
            }
          >
            {summary?.transactions?.length ? (
              <Table
                size="small"
                rowKey="id"
                pagination={false}
                dataSource={summary.transactions}
                columns={ledgerColumns}
                scroll={{ x: true }}
              />
            ) : (
              <Empty description="No budget transactions yet" />
            )}
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
