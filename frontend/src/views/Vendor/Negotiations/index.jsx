import React from "react";
import { useSearchParams } from "react-router-dom";
import { Alert } from "antd";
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

export default function VendorNegotiations() {
  const notify = useNotifier();
  const { skipQuery } = useVendorAuth();
  const [searchParams] = useSearchParams();
  const rfqFilter = searchParams.get("rfqId");

  const { data: threads, isLoading, error, refetch } = useListVendorNegotiationsQuery(
    undefined,
    { skip: skipQuery },
  );

  const [sendMessage, { isLoading: sending }] =
    useSendNegotiationMessageMutation();

  const filteredThreads = rfqFilter
    ? (threads ?? []).filter((t) => t.rfqId === rfqFilter)
    : threads ?? [];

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
        subtitle="Private buyer threads — other vendors cannot see your messages"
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
          <NegotiationThreads
            threads={filteredThreads}
            role="vendor"
            loading={isLoading}
            sending={sending}
            onSendMessage={handleSend}
            emptyDescription="Start a negotiation from Bid Detail while bidding is Open, or wait for the buyer to open a thread"
          />
        )}
      </PageShell>
    </AppLayout>
  );
}
