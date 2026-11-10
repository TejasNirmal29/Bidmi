import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Card, Col, Descriptions, Divider, Flex, Form, Input, InputNumber, Radio, Row, Select, Space, Spin, Table, Tag, Typography } from "antd";
import { ArrowLeftOutlined, DollarOutlined, EyeOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import { useGetPlatformIravyaRequestQuery, useGetPlatformIravyaMessagesQuery, useListPlatformIravyaFulfillmentVendorsQuery, useSavePlatformIravyaOffersMutation, useSendPlatformIravyaMessageMutation, useUpdatePlatformIravyaStatusMutation } from "@redux/api/platformApi";
import Helpers from "@helpers/common";
import { calculateInrLineTotal, formatInrAmount, formatInrPaise } from "@utils/iravyaProcurementPricing.mjs";

const { Text } = Typography;
const OFFER_STATUSES = ["APPROVED", "SENT_TO_RIPL", "RESPONSE_RECEIVED"];

function formatMoney(value) {
  return formatInrAmount(value ?? "0");
}

function ProcurementOfferItemCard({ item, index, tiers, industry, onSave, saving, disabled }) {
  const form = Form.useFormInstance();
  const { data: vendorResult } = useListPlatformIravyaFulfillmentVendorsQuery({
    status: "ALL", industry, category: item.category, page: 1, limit: 100,
  }, { skip: !industry || !item.category });
  const vendorOptions = (vendorResult?.data ?? []).map((vendor) => ({
    value: vendor.id,
    label: vendor.status === "ACTIVE" ? (vendor.tradingName ?? vendor.vendorCode) : `${vendor.tradingName ?? vendor.vendorCode} · ${vendor.status.toLowerCase()}`,
    disabled: vendor.status !== "ACTIVE",
  }));
  return <Card size="small" style={{ marginBottom: 16, borderRadius: 12, borderColor: "#e7ebf1" }} styles={{ body: { padding: 20 } }}>
    <Flex align="start" gap={14} wrap style={{ marginBottom: 20 }}>
      <Text strong style={{ flex: "none", width: 38, height: 38, borderRadius: 10, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#eaf2ff", color: "#2457a7" }}>{String(index + 1).padStart(2, "0")}</Text>
      <div style={{ minWidth: 180, flex: 1 }}>
        <Text strong style={{ display: "block", fontSize: 16, lineHeight: "24px" }}>{item.itemName}</Text>
        <Flex gap={8} wrap align="center" style={{ marginTop: 3 }}>
          <Tag style={{ marginInlineEnd: 0 }}>{item.category}</Tag>
          <Text type="secondary">{item.quantity} {item.unit}</Text>
        </Flex>
      </div>
          <Tag style={{ marginInlineEnd: 0 }}>{item.quantity} {item.unit} requested</Tag>
    </Flex>

    {item.specification && <div style={{ padding: "12px 14px", background: "#f7f9fc", border: "1px solid #edf0f5", borderRadius: 8, marginBottom: 20 }}><Text type="secondary" style={{ display: "block", fontSize: 12, marginBottom: 4 }}>REQUESTED SPECIFICATION</Text><Text style={{ whiteSpace: "pre-wrap" }}>{item.specification}</Text></div>}

    <Form.Item name={["items", item.id, "productDetails"]} label="Customer-visible item details" style={{ marginBottom: 8 }}>
      <Input.TextArea rows={2} maxLength={10000} showCount placeholder="Add the product or fulfilment details the customer should see" />
    </Form.Item>
    <Row gutter={[12, 12]} align="stretch">
      {tiers.map((tier) => {
        return <Col xs={24} sm={tiers.length === 1 ? 24 : 12} xl={tiers.length === 3 ? 8 : 12} key={tier}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, border: "1px solid #e7ebf1", borderRadius: 8, padding: 14, minHeight: 270, background: "#fff" }}>
            <Flex justify="space-between" align="center" style={{ minHeight: 26 }}><Text strong>{tier}</Text><Text type="secondary" style={{ fontSize: 12 }}>For {item.quantity} {item.unit}</Text></Flex>
            <Form.Item name={["items", item.id, "offers", tier, "vendorId"]} label="Vendor" style={{ marginTop: 12, marginBottom: 10 }}>
              <Select allowClear showSearch optionFilterProp="label" options={vendorOptions} placeholder={`Choose an active ${item.category} vendor`} />
            </Form.Item>
            <Form.Item name={["items", item.id, "offers", tier, "unitPrice"]} label="Unit Price (INR)" style={{ marginBottom: 10 }}>
              <InputNumber stringMode aria-label={`${tier} Unit Price (INR)`} min="0.01" precision={2} prefix="₹" style={{ width: "100%" }} placeholder="0.00" />
            </Form.Item>
            <Form.Item name={["items", item.id, "offers", tier, "gstInclusive"]} label={`${tier} GST treatment`} style={{ marginBottom: 4 }}>
              <Radio.Group options={[{ label: "GST Inclusive", value: true }, { label: "GST Exclusive", value: false }]} optionType="button" />
            </Form.Item>
            <Text type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>GST is extra where applicable for an exclusive price. No tax amount is calculated here.</Text>
            <div style={{ marginTop: "auto", paddingTop: 10, borderTop: "1px solid #f0f2f5" }}>
              <Form.Item noStyle shouldUpdate={(previous, current) => previous.items?.[item.id]?.offers?.[tier]?.unitPrice !== current.items?.[item.id]?.offers?.[tier]?.unitPrice}>
                {({ getFieldValue }) => {
                  const unitPrice = getFieldValue(["items", item.id, "offers", tier, "unitPrice"]);
                  const lineTotal = unitPrice ? calculateInrLineTotal(unitPrice, item.quantity) : 0n;
                  return <Flex justify="space-between"><Text strong>Line Total</Text><Text strong>INR {lineTotal === null ? "—" : formatInrPaise(lineTotal)}</Text></Flex>;
                }}
              </Form.Item>
            </div>
          </div>
        </Col>;
      })}
    </Row>
    {!disabled && <Flex justify="end" style={{ marginTop: 18 }}><Button type="primary" onClick={onSave} loading={saving}>Save Item Offer</Button></Flex>}
  </Card>;
}

export default function PlatformIravyaProcurementDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const notify = useNotifier();
  const [form] = Form.useForm();
  const initializedRequestId = useRef(null);
  const requestVersion = useRef(null);
  const [message, setMessage] = useState("");
  const [offerConflict, setOfferConflict] = useState(false);
  const { data: request, isLoading, isError, error } = useGetPlatformIravyaRequestQuery(id);
  const { data: messages = [], isFetching: messagesLoading } = useGetPlatformIravyaMessagesQuery(id);
  const [saveOffers, saveState] = useSavePlatformIravyaOffersMutation();
  const [sendMessage, messageState] = useSendPlatformIravyaMessageMutation();
  const [updateStatus, statusState] = useUpdatePlatformIravyaStatusMutation();
  const offersEditable = OFFER_STATUSES.includes(request?.status);
  const isPricingView = location.pathname.endsWith("/pricing");
  const tiers = request?.availableOfferTiers ?? ["L1"];

  useEffect(() => {
    if (!request || initializedRequestId.current === request.id) return;
    initializedRequestId.current = request.id;
    requestVersion.current = { requestId: request.id, updatedAt: request.updatedAt };
    const values = { items: {} };
    for (const item of request.items ?? []) {
      const itemValues = {
        productDetails: item.supplierDescription ?? "",
        offers: {},
      };
      for (const offer of item.tierOffers ?? []) itemValues.offers[offer.tier] = {
        unitPrice: offer.price == null ? undefined : String(offer.price),
        vendorId: offer.vendorId ?? item.fulfillmentVendorId ?? undefined,
        gstInclusive: offer.gstInclusive ?? false,
      };
      values.items[item.id] = itemValues;
    }
    form.setFieldsValue(values);
  }, [request, form]);

  const itemColumns = useMemo(() => [
    { title: "Item", dataIndex: "itemName", render: (value, row) => <Space direction="vertical" size={0}><Text strong>{value}</Text><Text type="secondary">{row.category}</Text></Space> },
    { title: "Quantity", key: "quantity", width: 120, render: (_, row) => `${row.quantity} ${row.unit}` },
    { title: "Required details", dataIndex: "specification", render: (value) => value || "—" },
    ...tiers.map((tier) => ({ title: tier, key: `offer-${tier}`, width: 220, render: (_, row) => {
      const offer = row.tierOffers?.find((entry) => entry.tier === tier);
      return offer ? <Space direction="vertical" size={0}><Text strong>INR {formatMoney(offer.price)}</Text><Text type="secondary">{offer.vendor?.tradingName ?? "Vendor not assigned"}</Text></Space> : "—";
    } })),
  ], [tiers]);

  const saveItemOffer = async (itemId) => {
    setOfferConflict(false);
    try {
      const values = form.getFieldsValue(true);
      const item = request.items.find((entry) => entry.id === itemId);
      const entry = values.items?.[itemId] ?? {};
      const offers = [];
      for (const tier of tiers) {
        const tierEntry = entry.offers?.[tier] ?? {};
        const hasPrice = tierEntry.unitPrice !== undefined && tierEntry.unitPrice !== null && tierEntry.unitPrice !== "";
        const hasVendor = Boolean(tierEntry.vendorId);
        const existingOffer = item.tierOffers?.find((offer) => offer.tier === tier);
        const wasInclusive = existingOffer?.gstInclusive ?? false;
        const treatmentChanged = Boolean(tierEntry.gstInclusive) !== wasInclusive;
        if (!hasPrice && !hasVendor) {
          if (treatmentChanged) {
            notify("error", { message: `${tier} needs a Vendor and Unit Price before its GST treatment can be saved` });
            return;
          }
          continue;
        }
        if (!hasPrice || !hasVendor) {
          notify("error", { message: `${tier} needs both a Vendor and Unit Price` });
          return;
        }
        offers.push({
          tier,
          unitPrice: String(tierEntry.unitPrice),
          vendorId: tierEntry.vendorId,
          gstInclusive: Boolean(tierEntry.gstInclusive),
        });
      }
      const expectedUpdatedAt = requestVersion.current?.requestId === id
        ? requestVersion.current.updatedAt
        : request.updatedAt;
      const savedRequest = await saveOffers({ id, expectedUpdatedAt, currency: "INR", items: [{
        itemId,
        productDetails: entry.productDetails?.trim() || item.itemName,
        offers,
      }] }).unwrap();
      requestVersion.current = { requestId: id, updatedAt: savedRequest.updatedAt };
      notify("success", { message: `${item.itemName} offer settings saved` });
    } catch (saveError) {
      if (saveError?.errorFields) return;
      const saveErrorMessage = saveError?.data?.message ?? saveError?.data?.messages?.join(" ") ?? "";
      if (saveError?.status === 409 || /changed in another Platform Admin session/i.test(saveErrorMessage)) {
        setOfferConflict(true);
        notify("warning", {
          message: "Offers changed in another Platform Admin session",
          description: "Your unsaved edits are still on this page. Reload the request to review the latest saved values before trying again.",
        });
        return;
      }
      notify("error", { message: "Could not save offers", description: Helpers.errorHandler(saveError?.data ?? saveError) });
    }
  };

  const submitMessage = async () => {
    if (!message.trim()) return;
    try { await sendMessage({ id, message: message.trim() }).unwrap(); setMessage(""); notify("success", { message: "Message sent to the company" }); }
    catch (sendError) { notify("error", { message: "Could not send message", description: Helpers.errorHandler(sendError?.data ?? sendError) }); }
  };

  const changeStatus = async (status) => {
    try { await updateStatus({ id, status }).unwrap(); notify("success", { message: `Request marked ${status.replaceAll("_", " ").toLowerCase()}` }); }
    catch (statusError) { notify("error", { message: "Could not update request status", description: Helpers.errorHandler(statusError?.data ?? statusError) }); }
  };

  if (isLoading) return <AppLayout><PageShell title="Iravya Procurement" backPath="/platform/iravya-procurement"><Spin /></PageShell></AppLayout>;
  if (isError || !request) return <AppLayout><PageShell title="Iravya Procurement" backPath="/platform/iravya-procurement"><Alert type="error" showIcon message="Request could not be loaded" description={Helpers.errorHandler(error?.data ?? error)} /></PageShell></AppLayout>;

  const canMessage = ["APPROVED", "SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS"].includes(request.status);
  return <AppLayout><PageShell title={isPricingView ? "Customer offer setup" : request.title || "Procurement request"} subtitle={`${request.requestCode} · ${request.organization?.name ?? "Company"}`} backPath="/platform/iravya-procurement" backLabel="Back to Iravya Procurement" extra={isPricingView
    ? <Button icon={<EyeOutlined />} onClick={() => navigate(`/platform/iravya-procurement/${id}`)}>Request overview</Button>
    : <Button type="primary" icon={<DollarOutlined />} disabled={!offersEditable} onClick={() => navigate(`/platform/iravya-procurement/${id}/pricing`)}>Pricing & vendor</Button>}>
    {offerConflict && <Alert type="warning" showIcon message="Offers changed in another Platform Admin session" description="Your unsaved edits are still on this page. Reload the request to review the latest saved values before trying again." style={{ marginBottom: 16 }} />}
    {!isPricingView && <Card title="Request overview" style={{ marginBottom: 16 }} extra={<Tag>{request.status?.replaceAll("_", " ")}</Tag>}>
      <Descriptions bordered size="small" column={{ xs: 1, md: 2 }}>
        <Descriptions.Item label="Company">{request.organization?.name ?? "—"}</Descriptions.Item>
        <Descriptions.Item label="Industry">{request.industry ?? "—"}</Descriptions.Item>
        <Descriptions.Item label="Needed by">{request.requiredBy ? dayjs(request.requiredBy).format("DD MMM YYYY") : "—"}</Descriptions.Item>
        <Descriptions.Item label="Delivery location"><span style={{ whiteSpace: "pre-line" }}>{request.deliveryLocation || "—"}</span></Descriptions.Item>
        <Descriptions.Item label="Description" span={2}><span style={{ whiteSpace: "pre-line" }}>{request.description || "—"}</span></Descriptions.Item>
      </Descriptions>
      <Table rowKey="id" columns={itemColumns} dataSource={request.items ?? []} pagination={false} scroll={{ x: 1120 }} style={{ marginTop: 20 }} />
    </Card>}

    {isPricingView && <>
    <Alert type="info" showIcon message="Prepare tier offers" description="Each tier uses its own Vendor and Unit Price. The same Unit Price is shown to the Buyer and used for the selected Vendor PO. Line totals are Unit Price multiplied by the requested quantity." style={{ marginBottom: 16 }} />
    <Card title="L1, L2 and L3 pricing" style={{ marginBottom: 16 }} extra={<Tag>{request.status?.replaceAll("_", " ")}</Tag>}>
      {!offersEditable && <Alert type="info" showIcon message="Offers are read-only at this status" description="Offer preparation is available after the company approves its request." style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" disabled={!offersEditable}>
        {(request.items ?? []).map((item, index) => {
          return <ProcurementOfferItemCard
            key={item.id}
            item={item}
            index={index}
            tiers={tiers}
            industry={request.industry}
            onSave={() => saveItemOffer(item.id)}
            saving={saveState.isLoading}
            disabled={!offersEditable}
          />;
        })}
      </Form>
    </Card>
    </>}

    {!isPricingView && <><Card title="Company messages" style={{ marginBottom: 16 }}>
      {messagesLoading ? <Spin /> : <Flex vertical gap={10} style={{ marginBottom: 16 }}>{messages.map((entry) => <Card key={entry.id} size="small"><Text strong>{entry.senderName || (entry.senderRole === "BUYER" ? request.organization?.name : "Iravya Procurement")}</Text><Text type="secondary" style={{ marginLeft: 12 }}>{dayjs(entry.createdAt).format("DD MMM YYYY, h:mm A")}</Text><div style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{entry.message}</div></Card>)}</Flex>}
      {canMessage && <Space.Compact style={{ width: "100%" }}><Input value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4000} placeholder="Write a clarification to the company" onPressEnter={submitMessage} /><Button type="primary" icon={<SendOutlined />} loading={messageState.isLoading} disabled={!message.trim()} onClick={submitMessage}>Send</Button></Space.Compact>}
    </Card>
    <Card title="Fulfilment status"><Space wrap>
      {request.status === "OFFER_SELECTED" && <Button type="primary" loading={statusState.isLoading} onClick={() => changeStatus("IN_PROGRESS")}>Mark in progress</Button>}
      {request.status === "IN_PROGRESS" && <Button type="primary" loading={statusState.isLoading} onClick={() => changeStatus("COMPLETED")}>Mark complete</Button>}
      {!["OFFER_SELECTED", "IN_PROGRESS"].includes(request.status) && <Text type="secondary">Status actions are available after the company selects an offer.</Text>}
    </Space></Card>
    </>}
  </PageShell></AppLayout>;
}
