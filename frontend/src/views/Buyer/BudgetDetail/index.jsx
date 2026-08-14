import React, { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button, Card, Empty, Flex, Space, Table, Tag, Typography } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency } from "@utils/buyer/format";
import {
  BUDGET_MONTHS,
  findBudgetGroup,
} from "@utils/buyer/budget";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import {
  useDeleteBudgetMutation,
  useListBudgetsQuery,
} from "@redux/features/bid/bidApi";

const { Text } = Typography;

function amountFor(lines, category) {
  const line = (lines ?? []).find(
    (item) => item.category.toLowerCase() === category.toLowerCase(),
  );
  return Number(line?.amount ?? 0);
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
  const [deleteBudget, { isLoading: deleting }] = useDeleteBudgetMutation();
  const group = useMemo(() => findBudgetGroup(budgets, id), [budgets, id]);

  const categories = useMemo(() => {
    const names = new Set();
    for (const line of group?.yearBudget?.lines ?? []) names.add(line.category);
    for (const month of group?.months ?? []) {
      for (const line of month.lines ?? []) names.add(line.category);
    }
    return [...names];
  }, [group]);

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
      return {
        key: month.value,
        month: month.label,
        total: Object.values(values).reduce((sum, value) => sum + Number(value || 0), 0),
        ...values,
      };
    });
  }, [group, categories]);

  const yearRow = useMemo(() => {
    if (!group) return null;
    const values = Object.fromEntries(
      categories.map((category) => [
        category,
        amountFor(group.yearBudget?.lines, category),
      ]),
    );
    return {
      key: "year",
      month: `Year ${group.year}`,
      total: group.totalAmount,
      ...values,
    };
  }, [group, categories]);

  const amountColumns = categories.map((category) => ({
    title: category,
    dataIndex: category,
    render: (value) => formatCurrency(value, group?.currency || "INR"),
  }));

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

  return (
    <AppLayout>
      <PageShell
        title={group ? `${group.department} · ${group.year}` : "Budget"}
        subtitle="Year total and monthly category amounts"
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
                    render: (value) =>
                      formatCurrency(value, group.currency || "INR"),
                  },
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
                    render: (value) =>
                      formatCurrency(value, group.currency || "INR"),
                  },
                ]}
                scroll={{ x: true }}
              />
            ) : (
              <Empty description="No monthly budgets for this year" />
            )}
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
