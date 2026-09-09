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
  Tooltip,
  Typography,
  Upload,
} from "antd";
import SearchableSelect from "@components/common/SearchableSelect";
import VendorBankFields from "@components/common/VendorBankFields";
import {
  InboxOutlined,
  DownloadOutlined,
  BankOutlined,
  EnvironmentOutlined,
  IdcardOutlined,
  InfoCircleOutlined,
  TeamOutlined,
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

const { Text, Title } = Typography;

function buildFieldErrors(errors) {
  return Object.entries(errors || {}).map(([name, error]) => ({
    name,
    errors: [error],
  }));
}

function vendorPayload(data) {
  const bankName = data.bankName?.trim() || data.bank?.trim() || undefined;
  return {
    name: data.name.trim(),
    legalName: data.legalName.trim(),
    gst: data.gst.trim(),
    pan: data.pan.trim(),
    category: Array.isArray(data.categories)
      ? data.categories[0]
      : data.category,
    categories: Array.isArray(data.categories)
      ? data.categories
      : data.category
        ? [data.category]
        : [],
    contactPerson: data.contactPerson.trim(),
    email: data.email.trim(),
    secondaryEmail: data.secondaryEmail?.trim() || undefined,
    phone: data.phone.trim(),
    website: data.website?.trim() || undefined,
    address: data.address.trim(),
    location: data.location.trim(),
    bank: bankName,
    bankName,
    bankAccountHolder: data.bankAccountHolder?.trim() || undefined,
    bankAccountNumber: data.bankAccountNumber?.trim() || undefined,
    bankIfscCode: data.bankIfscCode?.trim() || undefined,
    bankBranchName: data.bankBranchName?.trim() || undefined,
    bankSwiftCode: data.bankSwiftCode?.trim() || undefined,
  };
}

function FieldLabel({ label, tip }) {
  return (
    <span className="vendor-field-label">
      {label}
      {tip ? (
        <Tooltip title={tip}>
          <InfoCircleOutlined className="vendor-field-label__tip" />
        </Tooltip>
      ) : null}
    </span>
  );
}

function SectionCard({ icon, title, description, children }) {
  return (
    <Card
      className="vendor-form-section"
      style={{ borderRadius: 14, marginBottom: 16 }}
      title={
        <Flex align="center" gap={10}>
          <span className="vendor-form-section__icon">{icon}</span>
          <div>
            <Title level={5} style={{ margin: 0 }}>
              {title}
            </Title>
            {description ? (
              <Text type="secondary" style={{ fontSize: 13, fontWeight: 400 }}>
                {description}
              </Text>
            ) : null}
          </div>
        </Flex>
      }
    >
      {children}
    </Card>
  );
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
    successDescription: "Fill Trading Name and Legal Name on the Vendors sheet, then upload below.",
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
      categories:
        Array.isArray(vendor.categories) && vendor.categories.length
          ? vendor.categories
          : Array.isArray(vendor.supplyCategories) && vendor.supplyCategories.length
            ? vendor.supplyCategories
            : vendor.category
              ? [vendor.category]
              : [],
      contactPerson: vendor.contactPerson || vendor.primaryContactName,
      email: vendor.email || vendor.primaryEmail,
      secondaryEmail: vendor.secondaryEmail || undefined,
      phone: vendor.phone || vendor.primaryPhone,
      website: vendor.website || undefined,
      bankName: vendor.bankName || vendor.bank || undefined,
      bankAccountHolder: vendor.bankAccountHolder || undefined,
      bankAccountNumber: undefined,
      bankIfscCode: vendor.bankIfscCode || undefined,
      bankBranchName: vendor.bankBranchName || undefined,
      bankSwiftCode: vendor.bankSwiftCode || undefined,
      location: vendor.location || vendor.city,
      address: vendor.address || vendor.addressLine1,
    });
  }, [isEdit, vendor, form]);

  const bulkColumns = useMemo(
    () => [
      { title: "Row", dataIndex: "row", key: "row", width: 70 },
      { title: "Trading Name", dataIndex: "name", key: "name" },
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
    return (
      <AppLayout>
        <PageShell
          title={isEdit ? "Edit vendor" : "Add vendor"}
          subtitle="You have view-only access"
          backPath={BUYER_ROUTES.vendors}
        >
          <Alert
            type="warning"
            showIcon
            title="You have view-only access"
            description="Viewer accounts can browse the vendor directory but cannot create or edit vendors."
          />
        </PageShell>
      </AppLayout>
    );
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
        notify("error", {
          message: "Check highlighted fields",
          description: "Fix the required and bank validation errors, then save again.",
        });
        return;
      }

      if (!canManageVendors) {
        notify("error", {
          message: "You have view-only access",
          description: "Viewer accounts cannot create or edit vendors.",
        });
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
    <Form form={form} layout="vertical" onFinish={handleSubmit} requiredMark="optional">
      <SectionCard
        icon={<IdcardOutlined />}
        title="Company identity"
        description="Trading Name is how they appear in Bidmi; Legal Name is the registered entity for POs and compliance"
      >
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="name"
              label={
                <FieldLabel
                  label="Trading Name"
                  tip="Short brand or commercial name shown in RFQs, quotations, and the vendor directory."
                />
              }
              extra="Shown across Bidmi — not the full legal entity name"
              rules={[
                { required: true, message: "Enter the Trading Name" },
                {
                  min: 3,
                  message: "Trading Name must be at least 3 characters",
                },
              ]}
            >
              <Input
                placeholder="e.g. Acme Steel"
                maxLength={200}
                showCount
                autoComplete="organization"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="legalName"
              label={
                <FieldLabel
                  label="Legal Name"
                  tip="Registered company name as on GST / incorporation documents."
                />
              }
              extra="Used on purchase orders and tax records"
              rules={[{ required: true, message: "Enter the Legal Name" }]}
            >
              <Input
                placeholder="e.g. Acme Steel Private Limited"
                maxLength={200}
                showCount
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="gst"
              label="GSTIN"
              rules={[{ required: true, message: "Enter GSTIN" }]}
              normalize={(v) => String(v ?? "").toUpperCase().trim()}
            >
              <Input placeholder="22ABCDE1234F1Z5" maxLength={15} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="pan"
              label="PAN"
              rules={[{ required: true, message: "Enter PAN" }]}
              normalize={(v) => String(v ?? "").toUpperCase().trim()}
            >
              <Input placeholder="ABCDE1234F" maxLength={10} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="categories"
              label="Supply categories"
              rules={[
                {
                  required: true,
                  type: "array",
                  min: 1,
                  message: "Select at least one category",
                },
              ]}
              extra="Select all categories this vendor can supply. The first is used as the primary."
            >
              <SearchableSelect
                mode="multiple"
                placeholder="Search and select categories"
                options={categoryOptions}
                maxTagCount="responsive"
              />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="website" label="Website">
              <Input placeholder="https://example.com" maxLength={500} />
            </Form.Item>
          </Col>
        </Row>
      </SectionCard>

      <SectionCard
        icon={<TeamOutlined />}
        title="Primary contact"
        description="Invite and notifications go to this person"
      >
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="contactPerson"
              label="Contact person"
              rules={[{ required: true, message: "Enter contact person" }]}
            >
              <Input placeholder="Primary contact person" maxLength={120} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="phone"
              label="Phone"
              rules={[{ required: true, message: "Enter phone" }]}
            >
              <Input placeholder="+91-98765-43210" maxLength={30} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="email"
              label="Primary email"
              rules={[
                { required: true, message: "Enter email" },
                { type: "email", message: "Enter a valid email" },
              ]}
            >
              <Input placeholder="contact@vendor.com" maxLength={200} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item
              name="secondaryEmail"
              label="Secondary email"
              rules={[{ type: "email", message: "Enter a valid email" }]}
            >
              <Input placeholder="accounts@vendor.com (optional)" maxLength={200} />
            </Form.Item>
          </Col>
        </Row>
      </SectionCard>

      <SectionCard
        icon={<EnvironmentOutlined />}
        title="Address"
        description="Used on purchase orders and vendor directory"
      >
        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="location"
              label="City / location"
              rules={[{ required: true, message: "Enter location" }]}
            >
              <Input placeholder="City, State" maxLength={120} />
            </Form.Item>
          </Col>
          <Col xs={24}>
            <Form.Item
              name="address"
              label="Street address"
              rules={[{ required: true, message: "Enter address" }]}
            >
              <Input.TextArea
                rows={2}
                placeholder="Full address"
                maxLength={500}
                showCount
              />
            </Form.Item>
          </Col>
        </Row>
      </SectionCard>

      <SectionCard
        icon={<BankOutlined />}
        title="Bank details"
        description="For settlements and purchase-order records"
      >
        <VendorBankFields
          maskedAccount={isEdit ? vendor?.bankAccountNumberMasked : null}
        />
      </SectionCard>

      <Flex justify="flex-end" gap={8} style={{ marginTop: 4 }}>
        <Button onClick={() => navigate(BUYER_ROUTES.vendors)}>Cancel</Button>
        <Button
          type="primary"
          htmlType="submit"
          loading={isEdit ? updating : creating}
        >
          {isEdit ? "Save changes" : "Add vendor"}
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
            ? "Update directory, contact, and banking details"
            : "Create a single vendor or upload many from a spreadsheet"
        }
        backPath={BUYER_ROUTES.vendors}
        breadcrumbs={[
          { label: "Vendors", path: BUYER_ROUTES.vendors },
          { label: isEdit ? "Edit Vendor" : "Add Vendor" },
        ]}
      >
        {isEdit ? (
          loadingVendor ? (
            <Card style={{ borderRadius: 16 }}>
              <Flex justify="center" style={{ padding: 48 }}>
                <Spin />
              </Flex>
            </Card>
          ) : (
            vendorForm
          )
        ) : (
          <Card style={{ borderRadius: 16 }}>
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
                        title="Spreadsheet upload"
                        description={
                          <span>
                            Download the template and keep the header row.
                            Use <Text strong>Trading Name</Text> for the brand
                            shown in Bidmi and <Text strong>Legal Name</Text>{" "}
                            for the registered entity. Replace the example row
                            before uploading —{" "}
                            <Text code>vendor@example.com</Text> is skipped
                            automatically. Optional bank columns are saved when
                            present.
                          </span>
                        }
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
                          Up to 200 vendors per file. Duplicate email, GST, or
                          PAN rows are rejected. Column aliases like “Name” or
                          “Company Name” still map to Trading Name.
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
          </Card>
        )}
      </PageShell>
    </AppLayout>
  );
}
