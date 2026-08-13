import React, { useMemo, useState } from "react";
import {
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Row,
  Select,
  Space,
  Typography,
} from "antd";
import { MailOutlined, PlusOutlined, DownloadOutlined, DeleteOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import Modal from "@components/common/Modal";
import { useNotifier } from "@components/NotificationProvider";
import validators, { VENDOR_CATEGORIES } from "@services/validators";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useCreateVendorMutation,
  useDeactivateVendorMutation,
  useListVendorsQuery,
  useSendVendorLoginInviteMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import Helpers from "@helpers/common";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  InviteStatusTag,
  canShowSendInvite,
  getSendInviteLabel,
  isVendorActive,
} from "@utils/onboarding.jsx";
import { downloadVendorsExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

const { Text, Title } = Typography;

function toDisplayValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  return value;
}

function vendorBusinessValue(vendor) {
  const value = Number(vendor?.cumulativePoValue ?? vendor?.totalBusiness ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function buildFieldErrors(errors) {
  return Object.entries(errors || {}).map(([name, error]) => ({
    name,
    errors: [error],
  }));
}

export default function BuyerVendors() {
  const notify = useNotifier();
  const { skipQuery, canManageVendors, canAdminRfqActions } = useBuyerAuth();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const { data: vendorData, isLoading: vendorsLoading, refetch } =
    useListVendorsQuery({ page, limit }, { skip: skipQuery });
  const vendors = vendorData?.data ?? [];

  const [createVendor, { isLoading: creating }] = useCreateVendorMutation();
  const [sendLoginInvite, { isLoading: inviting }] =
    useSendVendorLoginInviteMutation();
  const [deactivateVendor, { isLoading: deactivating }] =
    useDeactivateVendorMutation();
  const { exporting, runExport } = useExcelExport(downloadVendorsExport, {
    successMessage: "Vendor directory exported",
    successDescription: "Excel file includes contact, status, and PO metrics.",
  });

  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const handleDeactivate = async (record) => {
    const ok = await confirmDeleteSoft({
      title: "Remove this vendor?",
      content: `${record.name || record.tradingName} will be deactivated and lose portal access. This cannot be undone from the directory.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deactivateVendor(record.id).unwrap();
      notify("success", { message: "Vendor removed" });
      refetch();
    } catch (error) {
      notify("error", {
        message: "Failed to remove vendor",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const stats = useMemo(() => {
    const totalBusiness = vendors.reduce(
      (sum, vendor) => sum + vendorBusinessValue(vendor),
      0,
    );
    const activeCount = vendors.filter((vendor) => isVendorActive(vendor)).length;

    return [
      { label: "Total Vendors", value: vendors.length },
      { label: "Active", value: activeCount },
      { label: "Total Business", value: totalBusiness },
    ];
  }, [vendors]);

  const handleSendInvite = async (vendorId) => {
    try {
      await sendLoginInvite(vendorId).unwrap();
      notify("success", {
        message: "Login invite sent",
        description: "The vendor will receive an email to set their password.",
      });
      refetch();
    } catch (error) {
      notify("error", {
        message: "Failed to send invite",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Vendor",
        dataIndex: "name",
        key: "name",
        render: (value, record) => (
          <Space direction="vertical" size={0}>
            <Text strong>{toDisplayValue(value || record.tradingName)}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {toDisplayValue(record.legalName)}
            </Text>
          </Space>
        ),
      },
      {
        title: "Category",
        dataIndex: "category",
        key: "category",
        render: (value, record) =>
          toDisplayValue(value || record.supplyCategory),
      },
      {
        title: "Contact",
        key: "contact",
        render: (_, record) => (
          <Space direction="vertical" size={0}>
            <Text>
              {toDisplayValue(
                record.contactPerson || record.primaryContactName,
              )}
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {toDisplayValue(record.email || record.primaryEmail)}
            </Text>
          </Space>
        ),
      },
      {
        title: "Location",
        key: "location",
        render: (_, record) => toDisplayValue(record.location || record.city),
      },
      {
        title: "Status",
        key: "status",
        render: (_, record) => <InviteStatusTag record={record} />,
      },
      {
        title: "Rating",
        dataIndex: "rating",
        key: "rating",
        render: (value) =>
          value || value === 0 ? Number(value).toFixed(1) : "—",
      },
      {
        title: "Invoices",
        dataIndex: "invoices",
        key: "invoices",
        render: (_, record) =>
          toDisplayValue(record.totalPoCount ?? record.invoices),
      },
      {
        title: "Total Business",
        dataIndex: "totalBusiness",
        key: "totalBusiness",
        render: (_, record) =>
          toDisplayValue(record.cumulativePoValue ?? record.totalBusiness),
      },
      ...(canManageVendors
        ? [
            {
              title: "Actions",
              key: "actions",
              render: (_, record) => (
                <Space size={4} wrap>
                  {canShowSendInvite(record) ? (
                    <Popconfirm
                      title={
                        getSendInviteLabel(record) === "Send Invite"
                          ? "Send login invite?"
                          : "Resend login invite?"
                      }
                      description="Emails a password setup link to the vendor contact."
                      onConfirm={() => handleSendInvite(record.id)}
                      okText="Send"
                      cancelText="Cancel"
                    >
                      <Button
                        size="small"
                        icon={<MailOutlined />}
                        loading={inviting}
                      >
                        {getSendInviteLabel(record)}
                      </Button>
                    </Popconfirm>
                  ) : null}
                  {canAdminRfqActions ? (
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      loading={deactivating}
                      onClick={() => handleDeactivate(record)}
                    >
                      Remove
                    </Button>
                  ) : null}
                  {!canShowSendInvite(record) && !canAdminRfqActions
                    ? "—"
                    : null}
                </Space>
              ),
            },
          ]
        : []),
    ],
    [
      canManageVendors,
      canAdminRfqActions,
      inviting,
      deactivating,
    ],
  );

  const handleOpen = () => {
    form.resetFields();
    setOpen(true);
  };

  const handleClose = () => {
    setOpen(false);
    form.resetFields();
  };

  const handleSubmit = async () => {
    try {
      const data = form.getFieldsValue(true);
      const { errors } = validators.vendorForm(data);
      const fieldErrors = buildFieldErrors(errors);

      if (fieldErrors.length) {
        form.setFields(fieldErrors);
        return;
      }

      await createVendor({
        name: data.name.trim(),
        legalName: data.legalName.trim(),
        gst: data.gst.trim(),
        pan: data.pan.trim(),
        category: data.category,
        contactPerson: data.contactPerson.trim(),
        email: data.email.trim(),
        phone: data.phone.trim(),
        website: data.website?.trim() || undefined,
        address: data.address.trim(),
        location: data.location.trim(),
        bank: data.bank?.trim() || undefined,
      }).unwrap();

      notify("success", {
        message: "Vendor added",
        description: "Profile saved with Pending status. Send an invite when ready.",
      });
      handleClose();
      refetch();
    } catch (error) {
      notify("error", {
        message: "Failed to add vendor",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  return (
    <AppLayout>
      <PageShell
        title="Vendors"
        subtitle="Browse vendor directory and onboard new suppliers"
        backPath={BUYER_ROUTES.home}
      >
        <Flex vertical gap={16}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
            <Space size={12} wrap>
              {stats.map((stat) => (
                <Card
                  key={stat.label}
                  size="small"
                  style={{ minWidth: 180, borderRadius: 14 }}
                >
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {stat.label}
                  </Text>
                  <Title level={3} style={{ margin: "4px 0 0" }}>
                    {stat.label === "Total Business"
                      ? stat.value.toLocaleString("en-IN")
                      : stat.value}
                  </Title>
                </Card>
              ))}
            </Space>

            <Space wrap>
              <Button
                icon={<DownloadOutlined />}
                loading={exporting}
                onClick={() => runExport()}
              >
                Export Excel
              </Button>
              {canManageVendors && (
                <Button type="primary" icon={<PlusOutlined />} onClick={handleOpen}>
                  Add Vendor
                </Button>
              )}
            </Space>
          </Flex>

          <Card style={{ borderRadius: 16 }}>
            <DataTable
              rowKey="id"
              columns={columns}
              dataSource={vendors}
              loading={vendorsLoading}
              meta={{
                page: vendorData?.page ?? 1,
                limit: vendorData?.limit ?? (vendors.length || 10),
                total: vendorData?.total ?? vendors.length,
              }}
              onChange={(nextPage, nextLimit) => {
                setPage(nextPage);
                setLimit(nextLimit);
              }}
              locale={{
                emptyText: <Empty description="No vendors found" />,
              }}
            />
          </Card>
        </Flex>

        <Modal
          open={open}
          onCancel={handleClose}
          onOk={handleSubmit}
          okText="Add Vendor"
          confirmLoading={creating}
          width={640}
          title="Add Vendor"
          destroyOnClose
        >
          <Form form={form} layout="vertical">
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item name="name" label="Name" rules={[]}>
                  <Input placeholder="Vendor name" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="legalName" label="Legal Name" rules={[]}>
                  <Input placeholder="Registered legal name" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="gst" label="GST" rules={[]}>
                  <Input placeholder="22ABCDE1234F1Z5" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="pan" label="PAN" rules={[]}>
                  <Input placeholder="ABCDE1234F" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="category" label="Category" rules={[]}>
                  <Select
                    placeholder="Select category"
                    options={VENDOR_CATEGORIES.map((item) => ({
                      value: item,
                      label: item,
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="contactPerson"
                  label="Contact Person"
                  rules={[]}
                >
                  <Input placeholder="Primary contact person" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="email" label="Email" rules={[]}>
                  <Input placeholder="contact@vendor.com" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="phone" label="Phone" rules={[]}>
                  <Input placeholder="+91-98765-43210" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="website" label="Website" rules={[]}>
                  <Input placeholder="https://example.com" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="bank" label="Bank" rules={[]}>
                  <Input placeholder="Bank name" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="location" label="Location" rules={[]}>
                  <Input placeholder="City, State" />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item name="address" label="Address" rules={[]}>
                  <Input.TextArea rows={2} placeholder="Full address" />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}
