import React, { useState } from "react";
import { Alert, Button, Card, Col, Descriptions, Empty, Flex, Input, Modal, Row, Spin, Table, Tag, Typography } from "antd";
import { CheckOutlined, CloseOutlined, DownloadOutlined, EditOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useNavigate, useParams } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { useDownloadIravyaOfferAttachmentMutation, useGetIravyaMessagesQuery, useGetIravyaRequestQuery, useReviewIravyaRequestMutation, useSelectIravyaOfferMutation, useSendIravyaMessageMutation } from "@redux/api/iravyaProcurementApi";
import Helpers from "@helpers/common";
import { formatInrAmount } from "@utils/iravyaProcurementPricing.mjs";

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
  const [reviewDecision, setReviewDecision] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const { data: request, isLoading, isError, error } = useGetIravyaRequestQuery(id, { skip: !id });
  const { data: messages = [], isFetching: messagesLoading, isError: messagesError } = useGetIravyaMessagesQuery(id, { skip: !id });
  const [selectOffer, selectState] = useSelectIravyaOfferMutation();
  const [reviewRequest, reviewState] = useReviewIravyaRequestMutation();
  const [sendMessage, sendMessageState] = useSendIravyaMessageMutation();
  const [downloadAttachment, { reset: resetDownloadAttachment }] = useDownloadIravyaOfferAttachmentMutation();

  const chooseOffer = async (tier) => {
    try {
      const result = await selectOffer({ id, tier }).unwrap();
      const createdPurchaseOrders = result?.createdPurchaseOrders ?? [];
      notify("success", {
        message: `${tier} offer selected`,
        description: createdPurchaseOrders.length
          ? `${createdPurchaseOrders.length} draft purchase order${createdPurchaseOrders.length === 1 ? "" : "s"} created. Review and issue them from Purchase Orders to email the vendor.`
          : request.requestCode,
      });
    } catch (selectError) {
      notify("error", { message: "Could not select this offer", description: errorMessage(selectError) });
    }
  };

  const confirmOfferSelection = (tier) => {
    Modal.confirm({
      title: `Accept ${tier} offer?`,
      content: "This accepts the offer for all requested items and creates draft purchase orders. The orders are emailed only after separate approval and issue.",
      okText: "Accept offer",
      cancelText: "Back",
      onOk: () => chooseOffer(tier),
    });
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

  const pageTitle = "Iravya Procurement";
  const isProcurementAdmin = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const canSelectOffer = user?.buyerPermission === "PROCUREMENT_ADMIN" || (
    user?.buyerPermission === "PROCUREMENT_STAFF" && request?.requesterId === (user?.id ?? user?.sub)
  );
  const canMessageProcurement = ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"].includes(user?.buyerPermission);
  const canEdit = request &&
    (isProcurementAdmin || (
      user?.buyerPermission === "PROCUREMENT_STAFF" &&
      request.requesterId === (user?.id ?? user?.sub)
    )) && ["DRAFT", "CHANGES_REQUESTED"].includes(request.status);

  const submitReview = async () => {
    if (!request || !reviewDecision) return;
    try {
      await reviewRequest({
        id,
        decision: reviewDecision,
        ...(reviewDecision !== "APPROVE" && reviewNote.trim() ? { note: reviewNote.trim() } : {}),
      }).unwrap();
      notify("success", {
        message: reviewDecision === "APPROVE" ? "Approved and sent to Iravya Procurement" : reviewDecision === "REJECT" ? "Request rejected" : "Request returned for changes",
        description: request.requestCode,
      });
      setReviewDecision(null);
      setReviewNote("");
    } catch (reviewError) {
      notify("error", { message: "Could not review request", description: errorMessage(reviewError) });
    }
  };
  const pageBody = isLoading
    ? <Flex justify="center" style={{ padding: 40 }}><Spin /></Flex>
    : isError || !request
      ? <Alert type="error" showIcon message="Could not load this service request" description={errorMessage(error)} />
      : (
        <Flex vertical gap={16}>
          <Card>
            <Flex justify="space-between" align="center" gap={12} wrap style={{ marginBottom: 16 }}>
              <div>
                <Flex align="center" gap={8} wrap style={{ marginBottom: 4 }}>
                  <Text strong style={{ color: "var(--primary)" }}>{request.requestCode}</Text>
                  <Tag color={STATUS[request.status]?.[1] ?? "default"}>{STATUS[request.status]?.[0] ?? request.status}</Tag>
                </Flex>
                <Title level={4} style={{ margin: 0 }}>{request.title}</Title>
              </div>
            </Flex>
            {request.reviewNote && <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Procurement review note" description={request.reviewNote} />}
            <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
              <Descriptions.Item label="Industry">{request.industry || "—"}</Descriptions.Item>
              <Descriptions.Item label="Requested by">{request.requester?.name || "—"}</Descriptions.Item>
              <Descriptions.Item label="Submitted">{request.submittedAt ? dayjs(request.submittedAt).format("DD MMM YYYY, h:mm A") : "Not submitted"}</Descriptions.Item>
              <Descriptions.Item label="Delivery date">{request.requiredBy ? dayjs(request.requiredBy).format("DD MMM YYYY") : "Not specified"}</Descriptions.Item>
              <Descriptions.Item label="Urgency">{request.urgency === "URGENT" ? "Urgent" : "Standard"}</Descriptions.Item>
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
                { title: "S. No.", key: "serial", width: 76, align: "center", render: (_, __, index) => <Text type="secondary">{String(index + 1).padStart(2, "0")}</Text> },
                { title: "Category", dataIndex: "category", key: "category" },
                { title: "Item", dataIndex: "itemName", key: "itemName" },
                { title: "Quantity", dataIndex: "quantity", key: "quantity", width: 100 },
                { title: "Unit", dataIndex: "unit", key: "unit", width: 100 },
                { title: "Specifications", dataIndex: "specification", key: "specification", render: (value) => value || "—" },
              ]}
            />
          </Card>

          {request.itemPricing && (request.quoteTiers?.length ?? 0) > 0 ? (
            <Card
              title="Compare offers"
              extra={<Tag color={request.selectedTier ? "green" : "blue"}>{request.quoteTiers.length} complete options</Tag>}
            >
              {request.status === "RESPONSE_RECEIVED" && canSelectOffer ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 18 }}
                  title="Choose one offer for the full request"
                  description="Compare each Vendor’s prices item by item. Totals use the requested quantities; GST treatment is shown on each item, and a separate GST amount is not calculated here. Accepting creates draft purchase orders only."
                />
              ) : request.status === "RESPONSE_RECEIVED" ? (
                <Alert type="info" showIcon style={{ marginBottom: 18 }} title="Offers are ready to review" description="Only the request owner or a Procurement Admin can accept an offer." />
              ) : request.selectedTier ? (
                <Alert type="success" showIcon style={{ marginBottom: 18 }} title={`${request.selectedTier} offer accepted`} description="Your selection is saved. The related purchase orders still require separate approval and issue before they are emailed." />
              ) : null}
              <Row gutter={[16, 16]}>
                {request.quoteTiers.map((tier) => {
                  const selected = request.selectedTier === tier;
                  const total = request.tierTotals?.[tier];
                  return (
                    <Col xs={24} md={12} xl={8} key={tier}>
                      <Card
                        size="small"
                        style={{ height: "100%", borderColor: selected ? "#52c41a" : "#e7ebf1", borderWidth: selected ? 2 : 1 }}
                        styles={{ body: { height: "100%", display: "flex", flexDirection: "column", gap: 14 } }}
                        title={<Flex align="center" justify="space-between" gap={8}><Text strong>{tier} offer</Text>{selected && <Tag color="green" icon={<CheckOutlined />}>Accepted</Tag>}</Flex>}
                      >
                        <div style={{ padding: 14, borderRadius: 10, background: selected ? "#f6ffed" : "#f5f8fc" }}>
                          <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>Offer amount for {request.items.length} items</Text>
                          <Title level={3} style={{ margin: 0 }}>INR {formatInrAmount(total ?? 0)}</Title>
                        </div>
                        <Flex vertical gap={10} style={{ flex: 1 }}>
                          {request.items.map((item, index) => {
                            const offer = item.tierOffers?.find((entry) => entry.tier === tier);
                            return (
                              <div key={item.id} style={{ padding: "12px 0", borderBottom: "1px solid #f0f0f0" }}>
                                <Flex justify="space-between" align="start" gap={10}>
                                  <Flex align="start" gap={10} style={{ minWidth: 0 }}>
                                    <Text strong style={{ flex: "none", width: 32, height: 32, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#eaf2ff", color: "#2457a7", fontSize: 12 }}>{String(index + 1).padStart(2, "0")}</Text>
                                    <div style={{ minWidth: 0 }}>
                                      <Text strong>{item.itemName}</Text>
                                    <Text type="secondary" style={{ display: "block", fontSize: 12 }}>{item.quantity} {item.unit}</Text>
                                    </div>
                                  </Flex>
                                  {offer?.lineTotal != null && <Text strong style={{ whiteSpace: "nowrap" }}>INR {formatInrAmount(offer.lineTotal)}</Text>}
                                </Flex>
                                {offer && <Flex vertical gap={3} style={{ marginTop: 8 }}>
                                  {offer.vendorName
                                    ? <Text type="secondary">Supplied by <Text strong>{offer.vendorName}</Text></Text>
                                    : <Text type="secondary">Vendor name is not included in your plan</Text>}
                                  <Flex justify="space-between" gap={8} wrap>
                                    <Text type="secondary">Unit price: INR {formatInrAmount(offer.price)}</Text>
                                    <Tag color={offer.gstInclusive ? "green" : "default"} style={{ marginInlineEnd: 0 }}>{offer.gstInclusive ? "GST Inclusive" : "GST Exclusive · extra where applicable"}</Tag>
                                  </Flex>
                                  {item.supplierDescription && <Text type="secondary" style={{ whiteSpace: "pre-wrap" }}>{item.supplierDescription}</Text>}
                                </Flex>}
                              </div>
                            );
                          })}
                        </Flex>
                        {request.status === "RESPONSE_RECEIVED" && canSelectOffer && (
                          <Button
                            type={selected ? "default" : "primary"}
                            icon={<CheckOutlined />}
                            block
                            disabled={selectState.isLoading}
                            onClick={() => confirmOfferSelection(tier)}
                          >
                            {selected ? `Accept ${tier} again` : `Accept ${tier} offer`}
                          </Button>
                        )}
                      </Card>
                    </Col>
                  );
                })}
              </Row>
              {(request.quoteAttachments ?? []).length > 0 && (
                <Flex vertical gap={8} style={{ marginTop: 20 }}>
                  <Text strong>Offer documents</Text>
                  <Flex gap={12} wrap>
                    {request.quoteAttachments.map((file) => (
                      <Button key={file.id} type="link" icon={<DownloadOutlined />} style={{ paddingInline: 0 }} onClick={() => downloadFile({ tier: file.tier }, file)}>
                        {file.tier}: {file.displayName}
                      </Button>
                    ))}
                  </Flex>
                </Flex>
              )}
            </Card>
          ) : request.status === "RESPONSE_RECEIVED" && request.itemPricing ? (
            <Alert
              type="info"
              showIcon
              message="Offers are still being prepared"
              description="The procurement team needs to complete Vendor and price details for every requested item before you can compare or accept an offer."
            />
          ) : !!request.offers?.length && (
            <Card
              title={request.status === "RESPONSE_RECEIVED" ? "Compare service offers" : "Service offers"}
              extra={<Tag color={request.status === "RESPONSE_RECEIVED" ? "purple" : "green"}>{request.status === "RESPONSE_RECEIVED" ? `${request.offers.length} ready to review` : "Customer offers"}</Tag>}
            >
              {request.status === "RESPONSE_RECEIVED" && canSelectOffer ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title="Review the offers and choose one"
                  description="Only offers shared with your company are shown here. Select the option that best meets your request."
                />
              ) : request.status === "RESPONSE_RECEIVED" ? (
                <Alert type="info" showIcon style={{ marginBottom: 16 }} title="Offers are ready to review" description="The requester with procurement access or a procurement administrator can select an offer." />
              ) : request.selectedTier ? (
                <Alert
                  type="success"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title={`You selected ${request.offers.find((offer) => offer.tier === request.selectedTier)?.publicName || request.selectedTier}`}
                  description="Your choice is saved. Iravya Procurement will coordinate the next fulfilment steps with you."
                />
              ) : null}
              <Row gutter={[16, 16]}>
                {request.offers.map((offer) => {
                  const selected = request.selectedTier === offer.tier;
                  const displayOfferName = offer.publicName?.trim()
                    && offer.publicName.trim().toLowerCase() !== offer.tier.toLowerCase();
                  const description = offer.description || [offer.serviceDetails, offer.followUpDetails].filter(Boolean).join("\n\n");
                  const canChoose = request.status === "RESPONSE_RECEIVED" && canSelectOffer;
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
                            {selected ? "Selected" : "Choose this offer"}
                          </Button>
                        )}
                      </Card>
                    </Col>
                  );
                })}
              </Row>
            </Card>
          )}

          {["APPROVED", "SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS"].includes(request.status) && (
            <Card title="Clarifications" extra={<Text type="secondary">Messages are shared with the Iravya Procurement team.</Text>}>
              <Flex vertical gap={10} style={{ marginBottom: 14 }}>
                {messagesError ? <Alert type="warning" showIcon message="Clarifications could not be loaded" /> : messagesLoading ? <Spin size="small" /> : messages.length ? messages.map((entry) => (
                  <div key={entry.id} style={{ padding: 12, borderRadius: 8, background: entry.senderRole === "BUYER" ? "#f0f7ff" : "#f6f6f6" }}>
                    <Flex justify="space-between" gap={8} wrap><Text strong>{entry.senderRole === "BUYER" ? "Your team" : "Iravya Procurement"}</Text><Text type="secondary">{dayjs(entry.createdAt).format("DD MMM YYYY, h:mm A")}</Text></Flex>
                    <Text style={{ whiteSpace: "pre-wrap" }}>{entry.message}</Text>
                  </div>
                )) : <Text type="secondary">Ask the Iravya Procurement team a question about this request or offer.</Text>}
              </Flex>
              <Flex gap={8} align="end">
                <Input.TextArea aria-label="Message to Iravya Procurement" value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4000} autoSize={{ minRows: 2, maxRows: 5 }} disabled={!canMessageProcurement} placeholder={canMessageProcurement ? "Type a clarification for Iravya Procurement" : "View-only access — ask a procurement administrator to send a message"} />
                <Button type="primary" icon={<SendOutlined />} loading={sendMessageState.isLoading} disabled={!canMessageProcurement || !message.trim()} onClick={postMessage}>Send</Button>
              </Flex>
            </Card>
          )}
        </Flex>
      );

  return (
    <AppLayout>
      <PageShell
        title={pageTitle}
        subtitle={request?.title || "Review request items, delivery details, and procurement offers."}
        backPath={LIST_PATH}
        extra={request && <Flex gap={8} wrap>
          {canEdit && <Button icon={<EditOutlined />} onClick={() => navigate(`${LIST_PATH}/requests/${request.id}/edit`)}>Edit request</Button>}
          {isProcurementAdmin && request.status === "PENDING_APPROVAL" && <>
            <Button danger icon={<CloseOutlined />} onClick={() => setReviewDecision("REJECT")}>Reject</Button>
            <Button onClick={() => setReviewDecision("REQUEST_CHANGES")}>Return for changes</Button>
            <Button type="primary" icon={<SendOutlined />} onClick={() => setReviewDecision("APPROVE")}>Send to Iravya Procurement</Button>
          </>}
        </Flex>}
      >
        {pageBody}
      </PageShell>
      <Modal
        title={reviewDecision === "APPROVE" ? "Send request to Iravya Procurement" : reviewDecision === "REJECT" ? "Reject service request" : "Return request for changes"}
        open={Boolean(reviewDecision)}
        onCancel={() => { setReviewDecision(null); setReviewNote(""); }}
        onOk={submitReview}
        confirmLoading={reviewState.isLoading}
        okText={reviewDecision === "APPROVE" ? "Approve and send" : reviewDecision === "REJECT" ? "Reject request" : "Return for changes"}
        okButtonProps={reviewDecision === "REJECT" ? { danger: true } : undefined}
        destroyOnHidden
      >
        {reviewDecision === "APPROVE" ? (
          <Text type="secondary">This will approve the request and send it to the Iravya Procurement team.</Text>
        ) : (
          <>
            <Text type="secondary">Add a note for the requester explaining why the request is being rejected or what needs to change.</Text>
            <Input.TextArea rows={4} maxLength={2000} showCount value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder={reviewDecision === "REJECT" ? "Reason for rejection" : "Changes needed"} style={{ marginTop: 12 }} />
          </>
        )}
      </Modal>
    </AppLayout>
  );
}
