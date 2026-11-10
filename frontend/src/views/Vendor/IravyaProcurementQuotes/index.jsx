import { useMemo } from "react";
import dayjs from "dayjs";
import { Alert, Button, Card, DatePicker, Descriptions, Empty, Flex, Form, Input, InputNumber, Select, Space, Spin, Tag, Typography, Upload } from "antd";
import { CheckCircleOutlined, CloseCircleOutlined, FileTextOutlined, UploadOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import { useDeclineVendorIravyaQuoteMutation, useGetVendorIravyaQuotesQuery, useSubmitVendorIravyaQuoteMutation } from "@redux/api/iravyaProcurementApi";
import Helpers from "@helpers/common";
import useUpload from "@hooks/useUpload";
import { ACCEPTED_EXTENSIONS } from "@utils/uploadFile";

const { Text, Title } = Typography;

function QuoteInvitation({ row, onSubmit, onDecline, savingId }) {
  const [form] = Form.useForm();
  const item = row.requestItem;
  const request = item.request;
  const isOpen = ["INVITED", "SUBMITTED"].includes(row.status) && ["APPROVED", "SENT_TO_RIPL", "RESPONSE_RECEIVED"].includes(request.status);
  const submitted = row.status === "SUBMITTED";

  return <Card key={row.id} data-testid={`iravya-quote-card-${row.id}`} title={<Flex gap={10} align="center" wrap><FileTextOutlined /><span>{request.requestCode}</span><Tag color={submitted ? "green" : row.status === "DECLINED" ? "default" : "blue"}>{row.status}</Tag></Flex>} style={{ marginBottom: 16 }}>
    <Title level={5} style={{ marginTop: 0 }}>{item.itemName}</Title>
    <Descriptions size="small" column={{ xs: 1, md: 2 }}>
      <Descriptions.Item label="Customer">{request.organization?.name ?? "Iravya customer"}</Descriptions.Item>
      <Descriptions.Item label="Requested quantity">{item.quantity} {item.unit}</Descriptions.Item>
      <Descriptions.Item label="Category">{item.category}</Descriptions.Item>
      <Descriptions.Item label="Industry">{request.industry}</Descriptions.Item>
      <Descriptions.Item label="Delivery location" span={2}>{request.deliveryLocation}</Descriptions.Item>
      <Descriptions.Item label="Required by">{request.requiredBy ? dayjs(request.requiredBy).format("DD MMM YYYY") : "Not specified"}</Descriptions.Item>
      <Descriptions.Item label="Specification" span={2}>{item.specification || "No additional specification"}</Descriptions.Item>
    </Descriptions>

    {row.quoteRevisions?.length > 0 && <Card size="small" title={`Submitted quote history (${row.quoteRevisions.length} version${row.quoteRevisions.length === 1 ? "" : "s"})`} style={{ margin: "16px 0" }}>
      <Space direction="vertical" style={{ width: "100%" }}>
        {row.quoteRevisions.map((revision) => <Flex key={revision.id} justify="space-between" gap={16} wrap>
          <Text strong>Revision {revision.revisionNumber}</Text>
          <Text>{revision.currency} {Number(revision.unitPrice).toLocaleString("en-IN", { minimumFractionDigits: 2 })} / unit · {revision.quantityOffered} offered</Text>
          <Text type="secondary">{dayjs(revision.submittedAt).format("DD MMM YYYY, h:mm A")}</Text>
        </Flex>)}
      </Space>
    </Card>}

    {isOpen ? <Form
      name={`iravya-quote-${row.id}`}
      key={`${row.id}-${row.revisionNumber}`}
      form={form}
      layout="vertical"
      initialValues={{
        unitPrice: row.unitPrice ? Number(row.unitPrice) : undefined,
        quantityOffered: row.quantityOffered && Number(row.quantityOffered) > 0 ? Number(row.quantityOffered) : Number(item.quantity),
        discountAmount: Number(row.discountAmount ?? 0),
        shippingAmount: Number(row.shippingAmount ?? 0),
        currency: row.currency ?? "INR",
        productDetails: row.productDetails ?? "",
        leadTimeDays: row.leadTimeDays ?? undefined,
        deliveryDate: row.deliveryDate ? dayjs(row.deliveryDate) : undefined,
        validUntil: row.validUntil ? dayjs(row.validUntil) : undefined,
        vendorNote: row.vendorNote ?? "",
        attachments: (row.attachments ?? []).map((file, index) => ({ uid: `saved-${row.id}-${index}`, name: file.displayName, status: "done", url: file.fileUrl, ...file })),
      }}
      onFinish={(values) => onSubmit(row.id, {
        ...values,
        unitPrice: Number(values.unitPrice),
        quantityOffered: Number(values.quantityOffered),
        discountAmount: Number(values.discountAmount ?? 0),
        shippingAmount: Number(values.shippingAmount ?? 0),
        deliveryDate: values.deliveryDate?.toISOString() ?? null,
        validUntil: values.validUntil?.toISOString() ?? null,
      })}
    >
      <Flex gap={14} wrap align="start">
        <Form.Item name="unitPrice" label="Unit price" rules={[{ required: true }, { type: "number", min: 0.01 }]}><InputNumber min={0.01} precision={2} style={{ width: 190 }} /></Form.Item>
        <Form.Item name="quantityOffered" label="Quantity offered" rules={[{ required: true }, { type: "number", min: 0.001 }]}><InputNumber min={0.001} precision={3} style={{ width: 190 }} /></Form.Item>
        <Form.Item name="discountAmount" label="Discount total"><InputNumber min={0} precision={2} style={{ width: 180 }} /></Form.Item>
        <Form.Item name="shippingAmount" label="Shipping total"><InputNumber min={0} precision={2} style={{ width: 180 }} /></Form.Item>
        <Form.Item name="currency" label="Currency" rules={[{ required: true }]}><Select style={{ width: 120 }} options={["INR", "USD", "EUR", "GBP", "AED", "SGD"].map((value) => ({ value, label: value }))} /></Form.Item>
      </Flex>
      <Flex gap={14} wrap>
        <Form.Item name="leadTimeDays" label="Lead time (days)"><InputNumber min={0} max={3650} precision={0} style={{ width: 190 }} /></Form.Item>
        <Form.Item name="deliveryDate" label="Delivery date"><DatePicker /></Form.Item>
        <Form.Item name="validUntil" label="Quote valid until"><DatePicker showTime /></Form.Item>
      </Flex>
      <Form.Item name="productDetails" label="Product details and compliance" rules={[{ required: true, whitespace: true, max: 10000 }]}><Input.TextArea rows={3} maxLength={10000} showCount /></Form.Item>
      <Form.Item name="vendorNote" label="Delivery or commercial notes"><Input.TextArea rows={2} maxLength={4000} showCount /></Form.Item>
      <Form.Item name="attachments" label="Quote documents" valuePropName="fileList" getValueFromEvent={(event) => event?.fileList ?? event}>
        <Upload beforeUpload={() => false} multiple accept={ACCEPTED_EXTENSIONS} maxCount={10}>
          <Button icon={<UploadOutlined />}>Attach quote documents</Button>
        </Upload>
      </Form.Item>
      <Space wrap>
        <Button type="primary" htmlType="submit" icon={<CheckCircleOutlined />} loading={savingId === row.id}>{submitted ? "Submit revision" : "Submit quotation"}</Button>
        {!submitted && <Button danger icon={<CloseCircleOutlined />} onClick={() => onDecline(row.id)}>Decline invitation</Button>}
      </Space>
    </Form> : <Alert type={submitted ? "success" : "info"} showIcon message={submitted ? "Your latest quotation has been submitted" : row.status === "DECLINED" ? "You declined this invitation" : "This quotation invitation is closed"} description={submitted ? "Your current submitted terms are available only to Iravya Procurement. Revisions are allowed until the quote is used in a customer offer." : undefined} />}
  </Card>;
}

export default function VendorIravyaProcurementQuotes() {
  const notify = useNotifier();
  const { upload } = useUpload("quotation");
  const { data: rows = [], isLoading, isFetching, isError, error, refetch } = useGetVendorIravyaQuotesQuery();
  const [submitQuote, submitState] = useSubmitVendorIravyaQuoteMutation();
  const [declineQuote] = useDeclineVendorIravyaQuoteMutation();
  const save = async (id, body) => {
    try {
      const { attachments: fileList = [], ...quote } = body;
      const retained = fileList.filter((file) => file.fileUrl).map((file) => ({
        displayName: file.displayName ?? file.name,
        fileUrl: file.fileUrl,
        mimeType: file.mimeType ?? null,
        fileSizeBytes: file.fileSizeBytes ?? null,
      }));
      const newFiles = fileList.filter((file) => file.originFileObj).map((file) => file.originFileObj);
      if (newFiles.length) {
        const uploaded = await upload(newFiles);
        retained.push(...newFiles.map((file, index) => ({
          displayName: file.name,
          fileUrl: uploaded.urls[index],
          mimeType: file.type || null,
          fileSizeBytes: file.size,
        })));
      }
      await submitQuote({ id, ...quote, attachments: retained }).unwrap();
      notify("success", { message: "Quotation saved", description: "Only Iravya Procurement can review your submitted terms." });
    } catch (saveError) {
      notify("error", { message: "Could not save quotation", description: Helpers.errorHandler(saveError?.data ?? saveError) });
    }
  };
  const decline = async (id) => {
    try {
      await declineQuote({ id, reason: "" }).unwrap();
      notify("success", { message: "Invitation declined" });
    } catch (declineError) {
      notify("error", { message: "Could not decline invitation", description: Helpers.errorHandler(declineError?.data ?? declineError) });
    }
  };
  const activeRows = useMemo(() => rows ?? [], [rows]);
  return <AppLayout><PageShell title="Iravya Procurement" subtitle="Private item quotation invitations assigned to your company" backPath="/vendor/home" backLabel="Vendor home" extra={<Button onClick={refetch} loading={isFetching}>Refresh</Button>}>
    {isError && <Alert type="error" showIcon message="Procurement invitations are unavailable" description={Helpers.errorHandler(error?.data ?? error)} style={{ marginBottom: 16 }} />}
    {isLoading ? <Spin /> : activeRows.length ? activeRows.map((row) => <QuoteInvitation key={row.id} row={row} onSubmit={save} onDecline={decline} savingId={submitState.isLoading ? submitState.originalArgs?.id : null} />) : <Card><Empty description="No item quotation invitations yet" /></Card>}
  </PageShell></AppLayout>;
}
