import React from "react";
import { Button, Space } from "antd";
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

export default function BuyerNegotiations({
  threads: threadsProp,
  onGoHome,
  embedded,
}) {
  const notify = useNotifier();
  const { skipQuery } = useBuyerAuth();

  const { data: apiThreads, isLoading, refetch } = useListAllNegotiationsQuery(
    undefined,
    { skip: skipQuery || Boolean(threadsProp) },
  );

  const [sendMessage, { isLoading: sending }] =
    useSendNegotiationMessageMutation();
  const [closeNegotiation, { isLoading: closing }] =
    useCloseNegotiationMutation();

  const threads = threadsProp ?? apiThreads ?? [];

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
    <NegotiationThreads
      threads={threads}
      role="buyer"
      loading={!threadsProp && isLoading}
      sending={sending}
      closing={closing}
      onSendMessage={handleSend}
      onCloseThread={handleClose}
      emptyDescription="Open negotiations from an RFQ in Evaluation to start vendor threads"
    />
  );

  if (embedded) return content;

  return (
    <AppLayout>
      <PageShell
        title="Negotiations"
        subtitle="Per-vendor threads — vendors cannot see each other's negotiations"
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
