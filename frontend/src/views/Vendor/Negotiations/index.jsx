import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert, Segmented, Space, Typography } from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import NegotiationThreads from "@components/common/NegotiationThreads";
import EmptyState from "@components/common/EmptyState";
import { useNotifier } from "@components/NotificationProvider";
import { VENDOR_ROUTES } from "@constants/vendor";
import {
  useListVendorNegotiationsQuery,
  useSendNegotiationMessageMutation,
} from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import Helpers from "@helpers/common";

const { Text } = Typography;

function normalizeInbox(payload) {
  if (Array.isArray(payload)) {
    return {
      items: payload,
      counts: { live: payload.length, resolved: 0 },
    };
  }
  return {
    items: payload?.items ?? [],
    counts: payload?.counts ?? { live: 0, resolved: 0 },
  };
}

export default function VendorNegotiations() {
  const notify = useNotifier();
  const { skipQuery } = useVendorAuth();
  const [searchParams] = useSearchParams();
  const rfqFilter = searchParams.get("rfqId");
  const [scope, setScope] = useState("live");
  const effectiveScope = rfqFilter ? "all" : scope;

  const { data: inboxPayload, isLoading, error, refetch } =
    useListVendorNegotiationsQuery(
      { scope: effectiveScope },
      { skip: skipQuery },
    );

  const [sendMessage, { isLoading: sending }] =
    useSendNegotiationMessageMutation();

  const inbox = useMemo(() => normalizeInbox(inboxPayload), [inboxPayload]);
  const filteredThreads = rfqFilter
    ? inbox.items.filter((t) => t.rfqId === rfqFilter)
    : inbox.items;

  const handleSend = async ({ rfqId, negotiationId, messageText }) => {
    try {
      await sendMessage({ rfqId, negotiationId, messageText }).unwrap();
      refetch();
    } catch (err) {
      notify("error", {
        message: "Failed to send message",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  return (
    <AppLayout>
      <PageShell
        title="Negotiations"
        subtitle="Live private buyer threads while bidding is open"
        backPath={VENDOR_ROUTES.home}
      >
        {rfqFilter && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Filtered by RFQ"
            description="Showing negotiation threads for the RFQ from your notification."
          />
        )}
        {error ? (
          <EmptyState
            description="Failed to load negotiations"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            {!rfqFilter ? (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <Segmented
                  value={scope}
                  onChange={setScope}
                  options={[
                    {
                      label: `Live (${inbox.counts.live ?? 0})`,
                      value: "live",
                    },
                    {
                      label: `Resolved (${inbox.counts.resolved ?? 0})`,
                      value: "resolved",
                    },
                  ]}
                />
                <Text type="secondary">
                  {scope === "live"
                    ? "Open threads on live bids"
                    : "Closed or ended threads"}
                </Text>
              </div>
            ) : null}
            <NegotiationThreads
              threads={filteredThreads}
              role="vendor"
              loading={isLoading}
              sending={sending}
              canCompose
              onSendMessage={handleSend}
              emptyDescription={
                scope === "live"
                  ? "No live threads. Start one from Bid Detail while bidding is Open, or wait for the buyer."
                  : "No resolved negotiation threads yet."
              }
            />
          </Space>
        )}
      </PageShell>
    </AppLayout>
  );
}
