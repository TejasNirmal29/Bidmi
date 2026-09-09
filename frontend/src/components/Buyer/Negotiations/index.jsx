import React, { useMemo, useState } from "react";
import { Button, Segmented, Space, Typography } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import NegotiationThreads from "@components/common/NegotiationThreads";
import { useNotifier } from "@components/NotificationProvider";
import {
  useCloseNegotiationMutation,
  useListAllNegotiationsQuery,
  useSendNegotiationMessageMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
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

export default function BuyerNegotiations({
  threads: threadsProp,
  onGoHome,
  embedded,
  defaultScope = "live",
}) {
  const notify = useNotifier();
  const { skipQuery, canCreateRfq } = useBuyerAuth();
  const [scope, setScope] = useState(defaultScope);

  const { data: inboxPayload, isLoading, refetch } = useListAllNegotiationsQuery(
    { scope },
    { skip: skipQuery || Boolean(threadsProp) },
  );

  const [sendMessage, { isLoading: sending }] =
    useSendNegotiationMessageMutation();
  const [closeNegotiation, { isLoading: closing }] =
    useCloseNegotiationMutation();

  const inbox = useMemo(
    () => normalizeInbox(inboxPayload),
    [inboxPayload],
  );
  const threads = threadsProp ?? inbox.items;
  const liveCount = inbox.counts.live ?? 0;
  const resolvedCount = inbox.counts.resolved ?? 0;

  const handleSend = async ({ rfqId, negotiationId, messageText }) => {
    try {
      await sendMessage({ rfqId, negotiationId, messageText }).unwrap();
    } catch (err) {
      notify("error", {
        message: "Failed to send message",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleClose = async ({ rfqId, negotiationId, outcome }) => {
    try {
      await closeNegotiation({ rfqId, negotiationId, outcome }).unwrap();
      notify("success", { message: `Thread marked as ${outcome.toLowerCase()}` });
      if (!threadsProp) refetch();
    } catch (err) {
      notify("error", {
        message: "Failed to resolve thread",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const content = (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      {!threadsProp ? (
        <FlexBetween>
          <Segmented
            value={scope}
            onChange={setScope}
            options={[
              { label: `Live (${liveCount})`, value: "live" },
              { label: `Resolved (${resolvedCount})`, value: "resolved" },
            ]}
          />
          <Text type="secondary">
            {scope === "live"
              ? "Open threads on live bids — reply while bidding is open"
              : "Closed or ended threads for reference"}
          </Text>
        </FlexBetween>
      ) : null}
      <NegotiationThreads
        threads={threads}
        role="buyer"
        loading={!threadsProp && isLoading}
        sending={sending}
        closing={closing}
        canCompose={canCreateRfq}
        onSendMessage={handleSend}
        onCloseThread={handleClose}
        emptyDescription={
          scope === "live"
            ? "No live negotiation threads. Open one from Bid Detail while bidding is Open."
            : "No resolved negotiation threads yet."
        }
      />
    </Space>
  );

  if (embedded) return content;

  return (
    <AppLayout>
      <PageShell
        title="Negotiations"
        subtitle="Live vendor threads while bidding is open — vendors cannot see each other's chats"
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {onGoHome && (
            <Button icon={<ArrowLeftOutlined />} onClick={onGoHome}>
              Back
            </Button>
          )}
          {content}
        </Space>
      </PageShell>
    </AppLayout>
  );
}

function FlexBetween({ children }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      {children}
    </div>
  );
}
