import React, { useState } from "react";
import { Alert, Button, Card, Col, Descriptions, Empty, Flex, Input, Row, Spin, Table, Tag, Typography } from "antd";
import { CheckOutlined, DownloadOutlined, EditOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useNavigate, useParams } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import AuthenticatedFileButton from "@components/common/AuthenticatedFileButton";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { useDownloadIravyaOfferAttachmentMutation, useGetIravyaMessagesQuery, useGetIravyaRequestQuery, useSelectIravyaOfferMutation, useSendIravyaMessageMutation } from "@redux/api/iravyaProcurementApi";
import Helpers from "@helpers/common";

const { Text, Title } = Typography;
const LIST_PATH = "/buyer/iravya-procurement";

const STATUS = {
  DRAFT: ["Draft", "default"],
  PENDING_APPROVAL: ["Pending approval", "gold"],
  CHANGES_REQUESTED: ["Changes requested", "orange"],
  REJECTED: ["Rejected", "red"],
  APPROVED: ["Approved", "blue"],
  DELIVERY_FAILED: ["Delivery failed", "red"],
  SENT_TO_RIPL: ["Sent to procurement", "cyan"],
  RESPONSE_RECEIVED: ["Offers ready", "purple"],
  OFFER_SELECTED: ["Offer selected", "geekblue"],
  IN_PROGRESS: ["In progress", "processing"],
  COMPLETED: ["Completed", "green"],
};

function errorMessage(error) {
  return Helpers.errorHandler(error?.data ?? error);
}

export default function ViewRequest() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [message, setMessage] = useState("");
  const { data: request, isLoading, isError, error } = useGetIravyaRequestQuery(id, { skip: !id });
  const { data: messages = [], isFetching: messagesLoading } = useGetIravyaMessagesQuery(id, { skip: !id });
  const [selectOffer, selectState] = useSelectIravyaOfferMutation();
  const [sendMessage, sendMessageState] = useSendIravyaMessageMutation();
  const [downloadAttachment, { reset: resetDownloadAttachment }] = useDownloadIravyaOfferAttachmentMutation();

  const chooseOffer = async (tier) => {
    try {
      await selectOffer({ id, tier }).unwrap();
      notify("success", { message: `${tier} offer selected`, description: request.requestCode });
    } catch (selectError) {
      notify("error", { message: "Could not select this offer", description: errorMessage(selectError) });
    }
  };

  const postMessage = async () => {
    const clean = message.trim();
    if (!clean) return;
    try {
      await sendMessage({ id, message: clean }).unwrap();
      setMessage("");
      notify("success", { message: "Clarification sent" });
    } catch (sendError) {
      notify("error", { message: "Could not send message", description: errorMessage(sendError) });
    }
  };

  const downloadFile = async (offer, file) => {
    try {
      const blob = await downloadAttachment({ id, tier: offer.tier, attachmentId: file.id }).unwrap();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.displayName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      notify("error", { message: "Could not download offer file", description: errorMessage(downloadError) });
    } finally {
      resetDownloadAttachment();
    }
  };

  const pageTitle = request ? `Request ${request.requestCode}` : "Service request details";
  const canEdit = request &&
    (user?.buyerPermission === "PROCUREMENT_ADMIN" || (
      user?.buyerPermission === "PROCUREMENT_STAFF" &&
      request.requesterId === (user?.id ?? user?.sub)
    )) && ["DRAFT", "CHANGES_REQUESTED"].includes(request.status);
  const pageBody = isLoading
    ? <Flex justify="center" style={{ padding: 40 }}><Spin /></Flex>
    : isError || !request
      ? <Alert type="error" showIcon message="Could not load this service request" description={errorMessage(error)} />
      : (
        <Flex vertical gap={16}>
          <Card>
            <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 16 }}>
              <div>
                <Title level={4} style={{ margin: 0 }}>{request.title}</Title>
                <Text type="secondary">{request.requestCode}</Text>
              </div>
              <Tag color={STATUS[request.status]?.[1] ?? "default"}>{STATUS[request.status]?.[0] ?? request.status}</Tag>
            </Flex>
            {request.lastDeliveryError && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                title={request.status === "OFFER_SELECTED" ? "Your selection is saved; RIPL confirmation is pending" : "RIPL delivery issue"}
                description={request.status === "OFFER_SELECTED"
                  ? "Bidmi saved your selected offer, but the update to RIPL did not complete. Use the retry button on your selected offer."
                  : "RIPL delivery failed. Contact your Bidmi administrator."}
              />
            )}
            {request.reviewNote && <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Procurement review note" description={request.reviewNote} />}
            <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
              <Descriptions.Item label="Industry">{request.industry || "—"}</Descriptions.Item>
              <Descriptions.Item label="Requested by">{request.requester?.name || "—"}</Descriptions.Item>
              <Descriptions.Item label="Submitted">{request.submittedAt ? dayjs(request.submittedAt).format("DD MMM YYYY, h:mm A") : "Not submitted"}</Descriptions.Item>
              <Descriptions.Item label="Required by">{request.requiredBy ? dayjs(request.requiredBy).format("DD MMM YYYY") : "Not specified"}</Descriptions.Item>
              <Descriptions.Item label="Urgency">{request.urgency === "URGENT" ? "Urgent" : "Standard"}</Descriptions.Item>
              <Descriptions.Item label="RIPL reference">{request.riplRequestId || "Awaiting delivery"}</Descriptions.Item>
              <Descriptions.Item label="Delivery address" span={2}>
                <Text style={{ whiteSpace: "pre-line" }}>{request.deliveryLocation || "—"}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="Request details" span={2}>{request.description || "—"}</Descriptions.Item>
            </Descriptions>
          </Card>

          <Card title="Requested items" styles={{ body: { padding: 0 } }}>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={request.items ?? []}
              locale={{ emptyText: <Empty description="No items on this request" /> }}
              scroll={{ x: 700 }}
              columns={[
                { title: "Category", dataIndex: "category", key: "category" },
                { title: "Item", dataIndex: "itemName", key: "itemName" },
                { title: "Quantity", dataIndex: "quantity", key: "quantity", width: 100 },
                { title: "Unit", dataIndex: "unit", key: "unit", width: 100 },
                { title: "Specifications", dataIndex: "specification", key: "specification", render: (value) => value || "—" },
              ]}
            />
          </Card>

          <Card title="Supporting files">
            {request.attachments?.length ? (
              <Flex vertical gap={8}>
                {request.attachments.map((file) => (
                  <AuthenticatedFileButton
                    key={file.id}
                    fileUrl={file.fileUrl}
                    fileName={file.displayName}
                    download
                  >
                    {file.displayName}
                  </AuthenticatedFileButton>
                ))}
              </Flex>
            ) : <Text type="secondary">No files attached.</Text>}
          </Card>

          {!!request.offers?.length && (
            <Card
              title={request.status === "RESPONSE_RECEIVED" ? "Compare RIPL offers" : "RIPL offers"}
              extra={<Tag color={request.status === "RESPONSE_RECEIVED" ? "purple" : "green"}>{request.status === "RESPONSE_RECEIVED" ? `${request.offers.length} ready to review` : "Customer offers"}</Tag>}
            >
              {request.status === "RESPONSE_RECEIVED" ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title="Review the offers and choose one"
                  description="Only customer-visible offers are shown here. Your selection is sent to the procurement team so they can begin the agreed service."
                />
              ) : request.selectedTier ? (
                <Alert
                  type="success"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title={`You selected ${request.offers.find((offer) => offer.tier === request.selectedTier)?.publicName || request.selectedTier}`}
                  description="Your choice is saved. RIPL has been notified and can update the delivery progress."
                />
              ) : null}
              <Row gutter={[16, 16]}>
                {request.offers.map((offer) => {
                  const selected = request.selectedTier === offer.tier;
                  const displayOfferName = offer.publicName?.trim()
                    && offer.publicName.trim().toLowerCase() !== offer.tier.toLowerCase();
                  const description = offer.description || [offer.serviceDetails, offer.followUpDetails].filter(Boolean).join("\n\n");
                  const canChoose = request.status === "RESPONSE_RECEIVED" || (request.status === "OFFER_SELECTED" && selected && request.lastDeliveryError);
                  return (
                    <Col xs={24} md={12} xl={8} key={offer.id}>
                      <Card
                        size="small"
                        style={{ height: "100%", display: "flex", flexDirection: "column", borderColor: selected ? "#52c41a" : undefined, borderWidth: selected ? 2 : undefined }}
                        styles={{ body: { flex: 1, display: "flex", flexDirection: "column" } }}
                        title={<Flex align="center" gap={8}><Tag color={selected ? "green" : "blue"}>{offer.tier}</Tag>{displayOfferName && <Text strong>{offer.publicName}</Text>}</Flex>}
                      >
                        <Title level={3} style={{ margin: "4px 0 12px" }}>
                          {offer.currency} {Number(offer.price).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Title>
                        {description && <Text style={{ whiteSpace: "pre-wrap", display: "block" }}>{description}</Text>}
                        {offer.validUntil && <Text type="secondary" style={{ display: "block", marginTop: 12 }}>Valid until {dayjs(offer.validUntil).format("DD MMM YYYY")}</Text>}
                        {!!offer.attachments?.length && (
                          <Flex vertical gap={4} style={{ marginTop: 12 }}>
                            <Text strong>Included files</Text>
                            {offer.attachments.map((file) => (
                              <Button key={file.id} type="link" icon={<DownloadOutlined />} style={{ paddingInline: 0, alignSelf: "flex-start", height: "auto" }} onClick={() => downloadFile(offer, file)}>
                                {file.displayName}
                              </Button>
                            ))}
                          </Flex>
                        )}
                        {selected && !canChoose && <Tag color="green" icon={<CheckOutlined />} style={{ marginTop: "auto", alignSelf: "flex-start" }}>Selected</Tag>}
                        {canChoose && (
                          <Button
                            type={selected ? "default" : "primary"}
                            icon={<CheckOutlined />}
                            block
                            style={{ marginTop: "auto" }}
                            loading={selectState.isLoading}
                            onClick={() => chooseOffer(offer.tier)}
                          >
                            {selected && request.lastDeliveryError ? "Retry RIPL update" : selected ? "Selected" : "Choose this offer"}
                          </Button>
                        )}
                      </Card>
                    </Col>
                  );
                })}
              </Row>
            </Card>
          )}

          {["SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS"].includes(request.status) && (
            <Card title="Clarifications with RIPL" extra={<Text type="secondary">Messages here are shared with the RIPL procurement team.</Text>}>
              <Flex vertical gap={10} style={{ marginBottom: 14 }}>
                {messagesLoading ? <Spin size="small" /> : messages.length ? messages.map((entry) => (
                  <div key={entry.id} style={{ padding: 12, borderRadius: 8, background: entry.senderRole === "BUYER" ? "#f0f7ff" : "#f6f6f6" }}>
                    <Flex justify="space-between" gap={8} wrap><Text strong>{entry.senderRole === "BUYER" ? "Your team" : "RIPL Procurement"}</Text><Text type="secondary">{dayjs(entry.createdAt).format("DD MMM YYYY, h:mm A")}</Text></Flex>
                    <Text style={{ whiteSpace: "pre-wrap" }}>{entry.message}</Text>
                  </div>
                )) : <Text type="secondary">Ask RIPL a question about this request or offer.</Text>}
              </Flex>
              <Flex gap={8} align="end">
                <Input.TextArea aria-label="Message to RIPL" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4000} autoSize={{ minRows: 2, maxRows: 5 }} placeholder="Type a clarification for RIPL" />
                <Button type="primary" icon={<SendOutlined />} loading={sendMessageState.isLoading} disabled={!message.trim()} onClick={postMessage}>Send</Button>
              </Flex>
            </Card>
          )}
        </Flex>
      );

  return (
    <AppLayout>
      <PageShell
        title={pageTitle}
        subtitle={request?.title || "Review request items, delivery details, and RIPL offers."}
        backPath={LIST_PATH}
        extra={canEdit ? (
          <Button
            icon={<EditOutlined />}
            onClick={() => navigate(LIST_PATH, { state: { editRequestId: request.id } })}
          >
            Edit request
          </Button>
        ) : null}
      >
        {pageBody}
      </PageShell>
    </AppLayout>
  );
}
