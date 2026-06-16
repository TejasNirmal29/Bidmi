import React, { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, Flex, Space, Tabs, Tag } from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import DebouncedSearch from "@components/common/DebouncedSearch";
import { VENDOR_ROUTES, VENDOR_PAST_STATUSES } from "@constants/vendor";
import { useListVendorInvitationsQuery } from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatDate, formatCurrency } from "@utils/buyer/format";
import {
  EvaluationStatusTag,
  RankMedalTag,
  formatScore,
} from "@utils/evaluation/display";

export default function VendorInvitations() {
  const navigate = useNavigate();
  const { skipQuery } = useVendorAuth();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState("");

  const handleDebouncedSearch = useCallback((value) => {
    setSearch(value);
    setPage(1);
  }, []);

  const { data, isLoading, isFetching, error, refetch } =
    useListVendorInvitationsQuery(
      {
        page,
        limit,
        search: search || undefined,
        filter: tab,
      },
      { skip: skipQuery },
    );

  const rows = data?.data ?? [];
  const meta = {
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };

  const columns = useMemo(
    () => [
      { title: "Code", dataIndex: "rfqCode", key: "rfqCode" },
      { title: "Title", dataIndex: "title", key: "title" },
      { title: "Category", dataIndex: "category", key: "category" },
      {
        title: "Deadline",
        dataIndex: "submissionDeadline",
        key: "submissionDeadline",
        render: (value) => formatDate(value),
      },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        render: (status) => <StatusBadge status={status} />,
      },
      {
        title: "Round",
        dataIndex: "currentBidRound",
        key: "currentBidRound",
        width: 72,
        render: (round) => (round != null ? `R${round}` : "R1"),
      },
      {
        title: "Rank",
        key: "rank",
        width: 120,
        render: (_, record) => {
          if (record.evaluationRank != null) {
            return (
              <RankMedalTag
                rankPosition={record.evaluationRank}
                rankLabel={record.evaluationRankLabel}
              />
            );
          }
          if (record.vendorOutcome) {
            return (
              <Tag color={record.vendorOutcome === "Awarded" ? "success" : "default"}>
                {record.vendorOutcome}
              </Tag>
            );
          }
          if (
            record.rankingsPublished &&
            record.evaluationStatus &&
            !VENDOR_PAST_STATUSES.includes(record.status)
          ) {
            return <EvaluationStatusTag status={record.evaluationStatus} />;
          }
          return "—";
        },
      },
      {
        title: "Score",
        key: "score",
        width: 80,
        render: (_, record) =>
          record.evaluationTotalScore != null
            ? formatScore(record.evaluationTotalScore)
            : "—",
      },
      {
        title: "Your Quote",
        key: "quote",
        render: (_, record) => {
          if (record.quotationStatus === "REVISED") {
            return record.quotationGrandTotal != null
              ? `Revised · ${formatCurrency(record.quotationGrandTotal, record.currency ?? "INR")}`
              : "Revised";
          }
          if (record.quotationStatus === "DRAFT") {
            const revisionInProgress = [
              "EVALUATION",
              "NEGOTIATION",
              "FINAL_EVALUATION",
            ].includes(record.status);
            return (
              <Tag color={revisionInProgress ? "orange" : "gold"}>
                {revisionInProgress ? "Revision in progress" : "Draft saved"}
              </Tag>
            );
          }
          if (record.hasSubmitted) {
            return record.quotationGrandTotal != null
              ? `Submitted · ${formatCurrency(record.quotationGrandTotal, record.currency ?? "INR")}`
              : "Submitted";
          }
          if (record.vendorOutcome) return record.vendorOutcome;
          return "Awaiting quote";
        },
      },
    ],
    [],
  );

  return (
    <AppLayout>
      <PageShell
        title="Invited RFQs"
        subtitle="Open invitations, quotes in progress, and completed RFQs"
        backPath={VENDOR_ROUTES.home}
      >
        <Flex justify="space-between" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
          <DebouncedSearch
            placeholder="Search RFQs..."
            onDebouncedChange={handleDebouncedSearch}
            style={{ width: 280 }}
          />
        </Flex>

        <Tabs
          activeKey={tab}
          onChange={(key) => {
            setTab(key);
            setPage(1);
          }}
          items={[
            { key: "all", label: "All" },
            { key: "open", label: "Open" },
            { key: "pending", label: "Awaiting Quote" },
            { key: "quoted", label: "Quoted" },
            { key: "past", label: "Past" },
          ]}
        />

        <Card style={{ borderRadius: 12 }}>
          {error ? (
            <EmptyState
              description="Failed to load invitations"
              actionLabel="Retry"
              onAction={refetch}
            />
          ) : (
            <DataTable
              rowKey="rfqId"
              columns={columns}
              dataSource={rows}
              loading={isLoading || isFetching}
              meta={meta}
              onChange={(nextPage, nextLimit) => {
                setPage(nextPage);
                setLimit(nextLimit);
              }}
              locale={{
                emptyText: (
                  <EmptyState description="No RFQ invitations match your filters" />
                ),
              }}
              onRow={(record) => ({
                onClick: () =>
                  navigate(
                    record.evaluationRank != null || record.rankingsPublished
                      ? `${VENDOR_ROUTES.bidDetail(record.rfqId)}?tab=results`
                      : VENDOR_ROUTES.bidDetail(record.rfqId),
                  ),
                style: { cursor: "pointer" },
              })}
            />
          )}
        </Card>
      </PageShell>
    </AppLayout>
  );
}
