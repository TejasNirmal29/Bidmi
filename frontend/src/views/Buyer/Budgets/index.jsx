import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Card, Empty, Flex, Select, Space, Tag } from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency } from "@utils/buyer/format";
import {
  budgetYearOptions,
  groupBudgetsByDepartmentYear,
} from "@utils/buyer/budget";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import {
  useDeleteBudgetMutation,
  useListBudgetsQuery,
} from "@redux/features/bid/bidApi";

export default function BuyerBudgets() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canCreateRfq, canAdminRfqActions } = useBuyerAuth();
  const [yearFilter, setYearFilter] = useState(undefined);
  const { data: budgets = [], isLoading, refetch } = useListBudgetsQuery(
    yearFilter ? { year: yearFilter } : {},
    { skip: skipQuery },
  );
  const [deleteBudget, { isLoading: deleting }] = useDeleteBudgetMutation();
  const rows = useMemo(
    () => groupBudgetsByDepartmentYear(budgets),
    [budgets],
  );

  const openView = (record) => {
    if (!record?.id) return;
    navigate(BUYER_ROUTES.viewBudget(record.id));
  };

  const handleDelete = async (record) => {
    if (!record?.id) return;
    const ok = await confirmDeleteSoft({
      title: "Remove this year budget?",
      content: `${record.department} · ${record.year} and all monthly budgets for that year will be deleted.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deleteBudget(record.id).unwrap();
      notify("success", { message: "Budget removed" });
      refetch();
    } catch (error) {
      notify("error", {
        message: "Failed to remove budget",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Department",
        dataIndex: "department",
        key: "department",
      },
      {
        title: "Year",
        dataIndex: "year",
        key: "year",
        width: 100,
      },
      {
        title: "Period",
        key: "period",
        render: (_, record) =>
          record.hasMonths ? (
            <Tag color="blue">Year + 12 months</Tag>
          ) : (
            <Tag>Year only</Tag>
          ),
      },
      {
        title: "Currency",
        dataIndex: "currency",
        key: "currency",
        width: 110,
        render: (value) => value || "INR",
      },
      {
        title: "Total",
        dataIndex: "totalAmount",
        key: "totalAmount",
        render: (value, record) => formatCurrency(value, record.currency || "INR"),
      },
      {
        title: "Actions",
        key: "actions",
        width: 220,
        render: (_, record) => (
          <Space size={4} wrap={false}>
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              onClick={(event) => {
                event.stopPropagation();
                openView(record);
              }}
            >
              View
            </Button>
            {canCreateRfq ? (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(BUYER_ROUTES.editBudget(record.id));
                }}
              >
                Edit
              </Button>
            ) : null}
            {canAdminRfqActions ? (
              <Button
                type="link"
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={deleting}
                onClick={(event) => {
                  event.stopPropagation();
                  handleDelete(record);
                }}
              >
                Remove
              </Button>
            ) : null}
          </Space>
        ),
      },
    ],
    [canCreateRfq, canAdminRfqActions, deleting, navigate],
  );

  return (
    <AppLayout>
      <PageShell
        title="Budgetary"
        subtitle="One row per department year. Open a row to view monthly and category amounts."
        backPath={BUYER_ROUTES.home}
      >
        <Flex vertical gap={16}>
          <Flex justify="space-between" wrap="wrap" gap={12}>
            <Select
              allowClear
              placeholder="All years"
              value={yearFilter}
              onChange={setYearFilter}
              options={budgetYearOptions()}
              style={{ width: 140 }}
            />
            {canCreateRfq ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => navigate(BUYER_ROUTES.createBudget)}
              >
                Add budget
              </Button>
            ) : null}
          </Flex>

          <Card style={{ borderRadius: 16 }}>
            <DataTable
              rowKey="id"
              columns={columns}
              dataSource={rows}
              loading={isLoading}
              onRow={(record) => ({
                onClick: () => openView(record),
                style: { cursor: "pointer" },
              })}
              meta={{
                page: 1,
                limit: rows.length || 10,
                total: rows.length,
              }}
              locale={{
                emptyText: <Empty description="No budgets yet" />,
              }}
            />
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
