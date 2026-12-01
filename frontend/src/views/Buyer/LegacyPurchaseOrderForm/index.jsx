import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Row,
  Upload,
} from "antd";
import SearchableSelect from "@components/common/SearchableSelect";
import VendorSelect from "@components/common/VendorSelect";
import { InboxOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useUpload from "@hooks/useUpload";
import { BUYER_ROUTES } from "@constants/buyer";
import { DEFAULT_PO_TERMS, PO_PAYMENT_TERMS } from "@utils/buyer/poTerms";
import TermsClausesEditor from "@components/common/TermsClausesEditor";
import rfqOptionsAPI from "@services/rfqOptionsApi";
import Helpers from "@helpers/common";
import {
  useCreateLegacyPurchaseOrderMutation,
  useListVendorsQuery,
} from "@redux/features/bid/bidApi";

const { Dragger } = Upload;

export default function LegacyPurchaseOrderForm() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canAdminRfqActions } = useBuyerAuth();
  const [form] = Form.useForm();
  const [file, setFile] = useState(null);
  const { upload, uploading } = useUpload("po");
  const { data: vendorData, isLoading: vendorsLoading } = useListVendorsQuery(
    { page: 1, limit: 100 },
    { skip: skipQuery },
  );
  const [createLegacy, { isLoading: saving }] =
    useCreateLegacyPurchaseOrderMutation();

  const vendors = useMemo(() => {
    const rows = vendorData?.data ?? vendorData ?? [];
    return Array.isArray(rows) ? rows : [];
  }, [vendorData]);

  useEffect(() => {
    let cancelled = false;
    rfqOptionsAPI
      .getPoBranding()
      .then((data) => {
        if (cancelled) return;
        form.setFieldValue(
          "termsAndConditions",
          data?.poDefaultTerms || DEFAULT_PO_TERMS,
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [form]);

  const handleFinish = async (values) => {
    if (!file) {
      notify("error", { message: "Upload the original purchase order file" });
      return;
    }
    try {
      const uploaded = await upload([file]);
      const fileUrl = uploaded?.url;
      if (!fileUrl) throw new Error("Upload failed");
      const originalDate = values.issuedAt
        ? `Original issue date: ${values.issuedAt.format("DD MMM YYYY")}`
        : null;
      const result = await createLegacy({
        vendorId: values.vendorId,
        poCode: values.poCode?.trim() || undefined,
        netPayableAmount: values.netPayableAmount,
        subtotalAmount: values.subtotalAmount || undefined,
        totalGstAmount: values.totalGstAmount || undefined,
        paymentTerms: values.paymentTerms,
        deliveryTerms: values.deliveryTerms,
        termsAndConditions: values.termsAndConditions,
        internalNotes: [values.internalNotes, originalDate].filter(Boolean).join("\n"),
        expectedDeliveryDate: values.expectedDeliveryDate
          ? values.expectedDeliveryDate.toISOString()
          : undefined,
        fileUrl,
        displayName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
      }).unwrap();
      notify("success", {
        message: "Old purchase order drafted",
        description:
          "The vendor was not notified. Complete any missing information, then submit for approval before sending.",
      });
      navigate(BUYER_ROUTES.viewPurchaseOrder(result.id));
    } catch (err) {
      notify("error", {
        message: "Could not file this purchase order",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  if (!canAdminRfqActions) {
    return (
      <AppLayout>
        <PageShell
          title="File old purchase order"
          backPath={BUYER_ROUTES.purchaseOrders}
        />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title="File old purchase order"
        subtitle="File a historical PO as a draft. The vendor is not notified until you approve and send it."
        backPath={BUYER_ROUTES.purchaseOrders}
      >
        <Card style={{ borderRadius: 16, maxWidth: 880 }}>
          <Form
            form={form}
            layout="vertical"
            onFinish={handleFinish}
            initialValues={{ issuedAt: dayjs(), termsAndConditions: DEFAULT_PO_TERMS }}
          >
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="vendorId"
                  label="Vendor"
                  rules={[{ required: true, message: "Select a vendor" }]}
                >
                  <VendorSelect
                    loading={vendorsLoading}
                    placeholder="Search vendor by name, code, or GSTIN"
                    options={vendors.map((vendor) => ({
                      value: vendor.id,
                      label: `${vendor.tradingName || vendor.name}${
                        vendor.vendorCode ? ` (${vendor.vendorCode})` : ""
                      }`,
                      searchText: [
                        vendor.tradingName,
                        vendor.name,
                        vendor.vendorCode,
                        vendor.gstNumber,
                        vendor.gstin,
                        vendor.primaryEmail,
                        vendor.supplyCategories?.join?.(" "),
                        vendor.category,
                        vendor.city,
                      ]
                        .filter(Boolean)
                        .join(" "),
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="poCode"
                  label="PO number"
                  extra="Leave blank to auto-generate a Bidmi PO number."
                >
                  <Input maxLength={40} placeholder="Optional" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="issuedAt"
                  label="Original issue date"
                  extra="For your records. This does not send the PO to the vendor."
                >
                  <DatePicker style={{ width: "100%" }} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="expectedDeliveryDate" label="Expected delivery">
                  <DatePicker style={{ width: "100%" }} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  name="netPayableAmount"
                  label="Amount"
                  rules={[{ required: true, message: "Enter the PO amount" }]}
                >
                  <InputNumber min={0.01} style={{ width: "100%" }} addonBefore="₹" />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="subtotalAmount" label="Subtotal (optional)">
                  <InputNumber min={0} style={{ width: "100%" }} addonBefore="₹" />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="totalGstAmount" label="GST amount (optional)">
                  <InputNumber min={0} style={{ width: "100%" }} addonBefore="₹" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="paymentTerms" label="Payment terms">
                  <SearchableSelect
                    allowClear
                    options={PO_PAYMENT_TERMS.map((value) => ({ value, label: value }))}
                    placeholder="Search payment terms"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="deliveryTerms" label="Notes for vendor">
                  <Input maxLength={200} />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item
                  name="termsAndConditions"
                  label="Terms of Purchase"
                  extra="Shown in the vendor portal as a numbered list."
                >
                  <Input.TextArea
                    rows={7}
                    maxLength={5000}
                    showCount
                    placeholder="Enter terms of purchase..."
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item name="internalNotes" label="Internal notes">
                  <Input.TextArea rows={2} maxLength={1000} />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item
                  label="Original PO file"
                  required
                  extra="PDF, JPG, PNG or WebP. Max 10 MB."
                >
                  <Dragger
                    multiple={false}
                    maxCount={1}
                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                    beforeUpload={(next) => {
                      setFile(next);
                      return false;
                    }}
                    onRemove={() => setFile(null)}
                    fileList={
                      file
                        ? [
                            {
                              uid: "legacy-po",
                              name: file.name,
                              status: "done",
                            },
                          ]
                        : []
                    }
                  >
                    <p className="ant-upload-drag-icon">
                      <InboxOutlined />
                    </p>
                    <p className="ant-upload-text">
                      Drop the old purchase order here or click to upload
                    </p>
                  </Dragger>
                </Form.Item>
              </Col>
            </Row>
            <Button type="primary" htmlType="submit" loading={saving || uploading}>
              File purchase order
            </Button>
          </Form>
        </Card>
      </PageShell>
    </AppLayout>
  );
}
