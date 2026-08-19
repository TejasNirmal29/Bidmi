import React, { useEffect, useMemo, useState } from "react";
import {
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  Form,
  Input,
  Row,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
} from "antd";
import SearchableSelect from "@components/common/SearchableSelect";
import {
  InboxOutlined,
  DownloadOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import validators from "@services/validators";
import rfqOptionsAPI from "@services/rfqOptionsApi";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useBulkCreateVendorsMutation,
  useCreateVendorMutation,
  useGetVendorQuery,
  useUpdateVendorMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import Helpers from "@helpers/common";
import { downloadVendorBulkTemplate } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

const { Text } = Typography;

function buildFieldErrors(errors) {
  return Object.entries(errors || {}).map(([name, error]) => ({
    name,
    errors: [error],
  }));
}

function vendorPayload(data) {
  return {
    name: data.name.trim(),
    legalName: data.legalName.trim(),
    gst: data.gst.trim(),
    pan: data.pan.trim(),
    category: data.category,
    contactPerson: data.contactPerson.trim(),
    email: data.email.trim(),
    secondaryEmail: data.secondaryEmail?.trim() || undefined,
    phone: data.phone.trim(),
    website: data.website?.trim() || undefined,
    address: data.address.trim(),
    location: data.location.trim(),
    bank: data.bank?.trim() || undefined,
  };
}

export default function CreateVendor() {
  const notify = useNotifier();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const [searchParams, setSearchParams] = useSearchParams();
  const { skipQuery, profileLoading, canManageVendors } = useBuyerAuth();
  const [form] = Form.useForm();
  const [createVendor, { isLoading: creating }] = useCreateVendorMutation();
  const [updateVendor, { isLoading: updating }] = useUpdateVendorMutation();
  const [bulkCreateVendors, { isLoading: uploading }] =
    useBulkCreateVendorsMutation();
  const {
    data: vendor,
    isLoading: loadingVendor,
    isError: vendorMissing,
  } = useGetVendorQuery(id, { skip: skipQuery || !isEdit });
  const { exporting, runExport } = useExcelExport(downloadVendorBulkTemplate, {
    successMessage: "Template downloaded",
    successDescription: "Fill the Vendors sheet, then upload it below.",
  });

  const tab =
    isEdit || searchParams.get("tab") !== "bulk" ? "single" : "bulk";
  const [uploadFile, setUploadFile] = useState(null);
  const [bulkResult, setBulkResult] = useState(null);
  const [categoryOptions, setCategoryOptions] = useState([]);

  useEffect(() => {
    let active = true;
    rfqOptionsAPI.getCategories().then((rows) => {
      if (!active) return;
      setCategoryOptions(rows ?? []);
    }).catch(() => {
      if (active) setCategoryOptions([]);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isEdit || !vendor) return;
    form.setFieldsValue({
      name: vendor.name || vendor.tradingName,
      legalName: vendor.legalName,
      gst: vendor.gst,
      pan: vendor.pan,
      category: vendor.category || vendor.supplyCategory,
      contactPerson: vendor.contactPerson || vendor.primaryContactName,
      email: vendor.email || vendor.primaryEmail,
      secondaryEmail: vendor.secondaryEmail || undefined,
      phone: vendor.phone || vendor.primaryPhone,
      website: vendor.website || undefined,
      bank: vendor.bank || vendor.bankName || undefined,
      location: vendor.location || vendor.city,
      address: vendor.address || vendor.addressLine1,
    });
  }, [isEdit, vendor, form]);

  const bulkColumns = useMemo(
    () => [
      { title: "Row", dataIndex: "row", key: "row", width: 70 },
      { title: "Name", dataIndex: "name", key: "name" },
      { title: "Email", dataIndex: "email", key: "email" },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        width: 110,
        render: (value) =>
          value === "created" ? (
            <Tag color="success">Created</Tag>
          ) : (
            <Tag color="error">Failed</Tag>
          ),
      },
      {
        title: "Reason",
        dataIndex: "reason",
        key: "reason",
        render: (value) => value || "—",
      },
    ],
    [],
  );

  if (!skipQuery && !profileLoading && !canManageVendors) {
    return <Navigate to={BUYER_ROUTES.vendors} replace />;
  }

  if (isEdit && !loadingVendor && (vendorMissing || vendor?.status === "INACTIVE")) {
    return <Navigate to={BUYER_ROUTES.vendors} replace />;
  }

  const handleSubmit = async () => {
    try {
      const data = form.getFieldsValue(true);
      const { errors } = validators.vendorForm(data);
      const fieldErrors = buildFieldErrors(errors);

      if (fieldErrors.length) {
        form.setFields(fieldErrors);
        return;
      }

      if (isEdit) {
        await updateVendor({ id, ...vendorPayload(data) }).unwrap();
        notify("success", { message: "Vendor updated" });
        navigate(BUYER_ROUTES.vendors);
        return;
      }

      await createVendor(vendorPayload(data)).unwrap();
      notify("success", {
        message: "Vendor added",
        description:
          "Profile saved with Pending status. Send an invite when ready.",
      });
      navigate(BUYER_ROUTES.vendors);
    } catch (error) {
      notify("error", {
        message: isEdit ? "Failed to update vendor" : "Failed to add vendor",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const handleBulkUpload = async () => {
    if (!uploadFile) {
      notify("error", { message: "Choose a CSV or Excel file to upload" });
      return;
    }
    try {
      const result = await bulkCreateVendors(uploadFile).unwrap();
      setBulkResult(result);
      if (result.created && !result.failed) {
        notify("success", {
          message: `${result.created} vendor${result.created === 1 ? "" : "s"} added`,
        });
      } else if (result.created) {
        notify("success", {
          message: `${result.created} added, ${result.failed} failed`,
        });
      } else {
        notify("error", {
          message: "No vendors were added",
          description: "Check the results table for row-level errors.",
        });
      }
    } catch (error) {
      notify("error", {
        message: "Bulk upload failed",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const vendorForm = (
    <Form form={form} layout="vertical" onFinish={handleSubmit}>
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item name="name" label="Name">
            <Input placeholder="Vendor name" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="legalName" label="Legal Name">
            <Input placeholder="Registered legal name" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="gst" label="GST">
            <Input placeholder="22ABCDE1234F1Z5" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="pan" label="PAN">
            <Input placeholder="ABCDE1234F" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="category" label="Category">
            <SearchableSelect placeholder="Search category" options={categoryOptions} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="contactPerson" label="Contact Person">
            <Input placeholder="Primary contact person" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="email" label="Primary email">
            <Input placeholder="contact@vendor.com" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="secondaryEmail" label="Secondary email">
            <Input placeholder="accounts@vendor.com (optional)" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="phone" label="Phone">
            <Input placeholder="+91-98765-43210" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="website" label="Website">
            <Input placeholder="https://example.com" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="bank" label="Bank">
            <Input placeholder="Bank name" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="location" label="Location">
            <Input placeholder="City, State" />
          </Form.Item>
        </Col>
        <Col xs={24}>
          <Form.Item name="address" label="Address">
            <Input.TextArea rows={2} placeholder="Full address" />
          </Form.Item>
        </Col>
      </Row>
      <Flex justify="flex-end" gap={8}>
        <Button onClick={() => navigate(BUYER_ROUTES.vendors)}>Cancel</Button>
        <Button
          type="primary"
          htmlType="submit"
          loading={isEdit ? updating : creating}
        >
          {isEdit ? "Save changes" : "Add Vendor"}
        </Button>
      </Flex>
    </Form>
  );

  return (
    <AppLayout>
      <PageShell
        title={isEdit ? "Edit Vendor" : "Add Vendor"}
        subtitle={
          isEdit
            ? "Update vendor directory details"
            : "Create a single vendor or upload many from a spreadsheet"
        }
        backPath={BUYER_ROUTES.vendors}
        breadcrumbs={[
          { label: "Vendors", path: BUYER_ROUTES.vendors },
          { label: isEdit ? "Edit Vendor" : "Add Vendor" },
        ]}
      >
        <Card style={{ borderRadius: 16 }}>
          {isEdit ? (
            loadingVendor ? (
              <Flex justify="center" style={{ padding: 48 }}>
                <Spin />
              </Flex>
            ) : (
              vendorForm
            )
          ) : (
            <Tabs
              activeKey={tab}
              onChange={(next) => {
                setSearchParams(next === "bulk" ? { tab: "bulk" } : {});
              }}
              items={[
                {
                  key: "single",
                  label: "Single vendor",
                  children: vendorForm,
                },
                {
                  key: "bulk",
                  label: "Bulk upload",
                  children: (
                    <Flex vertical gap={16}>
                      <Alert
                        type="info"
                        showIcon
                        message="Download the template, replace the example row with real vendors, and keep the header row. The example email vendor@example.com is skipped automatically."
                      />
                      <Space wrap>
                        <Button
                          icon={<DownloadOutlined />}
                          loading={exporting}
                          onClick={() => runExport()}
                        >
                          Download template
                        </Button>
                      </Space>
                      <Upload.Dragger
                        accept=".csv,.xlsx"
                        maxCount={1}
                        beforeUpload={(file) => {
                          setUploadFile(file);
                          setBulkResult(null);
                          return false;
                        }}
                        onRemove={() => {
                          setUploadFile(null);
                          setBulkResult(null);
                        }}
                        fileList={
                          uploadFile
                            ? [
                                {
                                  uid: "vendor-bulk",
                                  name: uploadFile.name,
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
                          Click or drag a .xlsx or .csv file
                        </p>
                        <p className="ant-upload-hint">
                          Up to 200 vendors per file. Duplicate email, GST, or PAN
                          rows are rejected.
                        </p>
                      </Upload.Dragger>
                      <Flex justify="flex-end">
                        <Button
                          type="primary"
                          loading={uploading}
                          disabled={!uploadFile}
                          onClick={handleBulkUpload}
                        >
                          Upload vendors
                        </Button>
                      </Flex>
                      {bulkResult ? (
                        <>
                          <Text>
                            {bulkResult.created} created, {bulkResult.failed}{" "}
                            failed
                            {bulkResult.total
                              ? ` of ${bulkResult.total} rows`
                              : ""}
                            .
                          </Text>
                          <Table
                            rowKey={(row) => `${row.row}-${row.email}`}
                            size="small"
                            pagination={false}
                            columns={bulkColumns}
                            dataSource={bulkResult.results ?? []}
                          />
                        </>
                      ) : null}
                    </Flex>
                  ),
                },
              ]}
            />
          )}
        </Card>
      </PageShell>
    </AppLayout>
  );
}
