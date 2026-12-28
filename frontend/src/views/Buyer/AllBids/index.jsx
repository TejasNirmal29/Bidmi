import React, { useCallback, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  Dropdown,
  Flex,
  Space,
  Tabs,
  Badge,
  Typography,
} from "antd";
import {
  PlusCircleOutlined,
  MessageOutlined,
  DownloadOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  MoreOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import DebouncedSearch from "@components/common/DebouncedSearch";
import SearchableSelect from "@components/common/SearchableSelect";
import BuyerNegotiations from "@components/Buyer/Negotiations";
import SvgIcon from "@components/common/SvgIcon";
import { BUYER_CREATE_BID } from "@components/NavigationConfig";
import {
  BUYER_ROUTES,
  ONGOING_STATUSES,
  PAST_STATUSES,
  RFQ_STATUS,
} from "@constants/buyer";
import {
  useListRfqsQuery,
  useListAllNegotiationsQuery,
  useDeleteRfqMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { RfqCountdowns } from "@components/common/DeadlineCountdown";
import { canDeleteRfq, effectiveRfqStatus } from "@utils/rfq/lifecycle";
import { canEditRfq, hasPlanFeature } from "@utils/auth/roles";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { useNotifier } from "@components/NotificationProvider";
import { downloadAllBidsExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";
import rfqOptionsAPI from "@services/rfqOptionsApi";

const { Text } = Typography;

const STATUS_OPTIONS = Object.entries(RFQ_STATUS)
  .map(([value, meta]) => ({
    value,
    label: meta.label,
  }))
  .filter((option, index, list) => list.findIndex((other) => other.label === option.label) === index);

export default function AllBids() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canCreateRfq, canAdminRfqActions, user } = useBuyerAuth();
  const [tab, setTab] = useState("ongoing");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [categoryFilter, setCategoryFilter] = useState(undefined);
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [deleteRfq, { isLoading: deleting }] = useDeleteRfqMutation();

  useEffect(() => {
    let active = true;
    rfqOptionsAPI.getCategories().then((rows) => {
      if (!active) return;
      setCategoryOptions(rows ?? []);
    }).catch(() => {
      if (active) setCategoryOptions([]);
    });
    return () => {
      active = false;
    };
  }, []);

  const showNegotiations = hasPlanFeature(user, "negotiations");

  useEffect(() => {
    if (tab === "negotiations" && !showNegotiations) {
      setTab("ongoing");
    }
  }, [tab, showNegotiations]);

  const handleDebouncedSearch = useCallback((value) => {
    setSearch(value);
    setPage(1);
  }, []);

  const handleDeleteDraft = useCallback(
    async (record) => {
      const ok = await confirmDeleteSoft({
        title: "Delete this RFQ?",
        content: `${record.rfqCode} will be permanently deleted. This cannot be undone.`,
        okText: "Delete",
      });
      if (!ok) return;
      try {
        await deleteRfq(record.id).unwrap();
        notify("success", { message: "RFQ deleted" });
      } catch (err) {
        notify("error", {
          message: "Delete failed",
          description: Helpers.errorHandler(err?.data ?? err),
        });
      }
    },
    [deleteRfq, notify],
  );

  const { exporting, runExport: runExportAll } = useExcelExport(downloadAllBidsExport, {
    successMessage: "All bids exported",
    successDescription: "Multi-sheet Excel file with RFQ summaries and pricing.",
  });

  const handleExportAll = () => runExportAll();

  const tabStatusIn = useMemo(() => {
    if (statusFilter) return undefined;
    const statuses = tab === "ongoing" ? ONGOING_STATUSES : PAST_STATUSES;
    return statuses.join(",");
  }, [tab, statusFilter]);

  const { data, isLoading, isFetching, error, refetch } = useListRfqsQuery(
    {
      page,
      limit,
      search: search || undefined,
      status: statusFilter,
      statusIn: tabStatusIn,
      category: categoryFilter,
    },
    { skip: skipQuery },
  );

  const apiRfqs = data?.data ?? [];

  const { data: negotiationInbox } = useListAllNegotiationsQuery(
    { scope: "live" },
    { skip: skipQuery || !showNegotiations },
  );

  const rfqs = apiRfqs;

  const meta = {
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };

  const negotiationLiveCount = Array.isArray(negotiationInbox)
    ? negotiationInbox.length
    : (negotiationInbox?.counts?.live ?? negotiationInbox?.items?.length ?? 0);

  const columns = useMemo(
    () => [
      {
        title: "RFQ Code",
        dataIndex: "rfqCode",
        key: "rfqCode",
        render: (value) => (
          <Text style={{ color: "var(--primary)" }}>
            {value}
          </Text>
        ),
      },
      {
        title: "Title",
        dataIndex: "title",
        key: "title",
        width: 320,
        ellipsis: false,
        render: (value, record) => (
          <div className="table-ellipsis-wrap">
            <Text
              ellipsis={{ tooltip: { title: value, placement: "topLeft" } }}
            >
              {value}
            </Text>
            <Text
              type="secondary"
              style={{ display: "block" }}
              ellipsis={{
                tooltip: {
                  title: record.requestingDept,
                  placement: "topLeft",
                },
              }}
            >
              {record.requestingDept}
            </Text>
          </div>
        ),
      },
      {
        title: "Category",
        dataIndex: "category",
        key: "category",
      },
      {
        title: "Deadline",
        dataIndex: "submissionDeadline",
        key: "submissionDeadline",
        render: (_, record) =>
          record.status === "DRAFT" ? (
            <div>
              <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                Not started
              </Text>
              {record.submissionDeadline ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {dayjs(record.submissionDeadline).format("DD MMM YYYY, HH:mm")}
                </Text>
              ) : null}
            </div>
          ) : (
            <RfqCountdowns rfq={record} variant="inline" />
          ),
      },
      {
        title: "Vendors",
        key: "vendors",
        render: (_, record) => record.invitedVendorCount ?? 0,
      },
      {
        title: "Quotes",
        key: "quotes",
        render: (_, record) => record.quotationCount ?? 0,
      },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        render: (_, record) => (
          <StatusBadge status={effectiveRfqStatus(record)} />
        ),
      },
      {
        title: "Actions",
        key: "actions",
        width: 72,
        align: "center",
        render: (_, record) => {
          const items = [
            {
              key: "open",
              icon: <EyeOutlined />,
              label: "Open",
              onClick: ({ domEvent }) => {
                domEvent?.stopPropagation();
                navigate(BUYER_ROUTES.bidDetail(record.id));
              },
            },
            ...(canEditRfq(user, record)
              ? [
                  {
                    key: "edit",
                    icon: <EditOutlined />,
                    label: record.status === "CANCELLED" ? "Restore" : "Edit",
                    onClick: ({ domEvent }) => {
                      domEvent?.stopPropagation();
                      navigate(BUYER_ROUTES.editBid(record.id));
                    },
                  },
                ]
              : []),
            ...(canAdminRfqActions && canDeleteRfq(record.status)
              ? [
                  {
                    key: "delete",
                    icon: <DeleteOutlined />,
                    label: "Delete",
                    danger: true,
                    disabled: deleting,
                    onClick: ({ domEvent }) => {
                      domEvent?.stopPropagation();
                      handleDeleteDraft(record);
                    },
                  },
                ]
              : []),
          ];
          return (
            <span onClick={(e) => e.stopPropagation()}>
              <Dropdown menu={{ items }} trigger={["click"]} placement="bottomRight">
                <Button
                  type="text"
                  size="small"
                  aria-label="Row actions"
                  icon={<MoreOutlined />}
                />
              </Dropdown>
            </span>
          );
        },
      },
    ],
    [canAdminRfqActions, canCreateRfq, deleting, handleDeleteDraft, navigate, user],
  );

  return (
    <AppLayout>
      <PageShell
        title="All Bids"
        subtitle="Manage every bid across its lifecycle"
        backPath={BUYER_ROUTES.home}
      >
        <Flex
          justify="space-between"
          wrap="wrap"
          gap={12}
          style={{ marginBottom: 16 }}
        >
          <Space wrap>
            <DebouncedSearch
              placeholder="Search by RFQ code, title, or number"
              onDebouncedChange={handleDebouncedSearch}
              style={{ width: 280 }}
            />
            <SearchableSelect
              allowClear
              placeholder="Search status"
              style={{ width: 180 }}
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              options={STATUS_OPTIONS}
            />
            <SearchableSelect
              allowClear
              placeholder="Search category"
              style={{ width: 200 }}
              value={categoryFilter}
              onChange={(value) => {
                setCategoryFilter(value);
                setPage(1);
              }}
              options={categoryOptions}
            />
      
          </Space>
          <Space>
            {canCreateRfq && (
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              onClick={handleExportAll}
            >
              Export All Bids
            </Button>
            )}
            {canCreateRfq && (
            <Button
              type="primary"
              icon={BUYER_CREATE_BID?.icon ?? <PlusCircleOutlined />}
              onClick={() => navigate(BUYER_ROUTES.createBid)}
            >
              {BUYER_CREATE_BID?.label ?? "Create Bid"}
            </Button>
            )}
          </Space>
        </Flex>

        <Flex gap={10} align="flex-start" wrap="wrap">
          <Card
            size="small"
            style={{ width: 148, flexShrink: 0, borderRadius: 10 }}
            styles={{ body: { padding: 6 } }}
          >
            <Space direction="vertical" size={4} style={{ width: "100%" }}>
              {[
                { key: "ongoing", label: "Ongoing Bids" },
                { key: "past", label: "Past Bids" },
              ].map((item) => {
                const active = tab === item.key;
                return (
                  <Button
                    key={item.key}
                    type="text"
                    block
                    onClick={() => {
                      setTab(item.key);
                      setStatusFilter(undefined);
                      setPage(1);
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      height: 36,
                      padding: "0 10px",
                      fontSize: 13,
                      borderRadius: 8,
                      background: active ? "var(--primary)" : "transparent",
                      color: active ? "#ffffff" : "inherit",
                      fontWeight: active ? 700 : 500,
                    }}
                  >
                    <span>{item.label}</span>
                    <span style={{ opacity: active ? 1 : 0.45 }}>›</span>
                  </Button>
                );
              })}
            </Space>
          </Card>

          <div style={{ flex: 1, minWidth: 320, overflowX: "auto" }}>
          <Card style={{ borderRadius: 12 }}>
            {error ? (
              <EmptyState
                description="Failed to load RFQs"
                actionLabel="Retry"
                onAction={refetch}
              />
            ) : (
              <DataTable
                rowKey="id"
                columns={columns}
                dataSource={rfqs}
                loading={isLoading || isFetching}
                meta={meta}
                onChange={(nextPage, nextLimit) => {
                  setPage(nextPage);
                  setLimit(nextLimit);
                }}
                locale={{
                  emptyText: (
                    <EmptyState
                      description="No RFQs match your filters"
                      actionLabel={
                        canCreateRfq ? BUYER_CREATE_BID?.label : undefined
                      }
                      actionIcon={
                        canCreateRfq ? BUYER_CREATE_BID?.icon : undefined
                      }
                      onAction={
                        canCreateRfq
                          ? () => navigate(BUYER_ROUTES.createBid)
                          : undefined
                      }
                    />
                  ),
                }}
                onRow={(record) => ({
                  onClick: () => navigate(BUYER_ROUTES.bidDetail(record.id)),
                  style: { cursor: "pointer" },
                })}
              />
            )}
          </Card>
          </div>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
