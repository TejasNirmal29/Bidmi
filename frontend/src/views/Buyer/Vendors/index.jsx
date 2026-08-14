import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  Empty,
  Flex,
  Popconfirm,
  Space,
  Typography,
} from "antd";
import {
  MailOutlined,
  PlusOutlined,
  DownloadOutlined,
  DeleteOutlined,
  UploadOutlined,
  EditOutlined,
  EyeOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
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
import { formatCurrency } from "@utils/buyer/format";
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

export default function BuyerVendors() {
  const notify = useNotifier();
  const navigate = useNavigate();
  const { skipQuery, canManageVendors, canAdminRfqActions } = useBuyerAuth();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const { data: vendorData, isLoading: vendorsLoading } = useListVendorsQuery(
    { page, limit },
    { skip: skipQuery },
  );
  const vendors = vendorData?.data ?? [];

  const [sendLoginInvite, { isLoading: inviting }] =
    useSendVendorLoginInviteMutation();
  const [deactivateVendor, { isLoading: deactivating }] =
    useDeactivateVendorMutation();
  const { exporting, runExport } = useExcelExport(downloadVendorsExport, {
    successMessage: "Vendor directory exported",
    successDescription: "Excel file includes contact, status, and PO metrics.",
  });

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

  const openView = (record) => {
    if (!record?.id) return;
    navigate(BUYER_ROUTES.viewVendor(record.id));
  };

  const handleSendInvite = async (vendorId) => {
    try {
      await sendLoginInvite(vendorId).unwrap();
      notify("success", {
        message: "Login invite sent",
        description: "The vendor will receive an email to set their password.",
      });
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
        ellipsis: true,
        width: 280,
        render: (value, record) => (
          <Text strong ellipsis>
            {toDisplayValue(value || record.tradingName)}
          </Text>
        ),
      },
      {
        title: "Category",
        dataIndex: "category",
        key: "category",
        ellipsis: true,
        width: 140,
        render: (value, record) =>
          toDisplayValue(value || record.supplyCategory),
      },
      {
        title: "Contact",
        key: "contact",
        ellipsis: true,
        width: 140,
        render: (_, record) =>
          toDisplayValue(record.contactPerson || record.primaryContactName),
      },
      {
        title: "Email",
        key: "email",
        ellipsis: true,
        width: 200,
        render: (_, record) =>
          toDisplayValue(record.email || record.primaryEmail),
      },
      {
        title: "Location",
        key: "location",
        ellipsis: true,
        width: 130,
        render: (_, record) => toDisplayValue(record.location || record.city),
      },
      {
        title: "Status",
        key: "status",
        width: 130,
        render: (_, record) => <InviteStatusTag record={record} />,
      },
      {
        title: "Rating",
        dataIndex: "rating",
        key: "rating",
        width: 80,
        render: (value) =>
          value || value === 0 ? Number(value).toFixed(1) : "—",
      },
      {
        title: "Business",
        dataIndex: "totalBusiness",
        key: "totalBusiness",
        width: 120,
        render: (_, record) =>
          formatCurrency(record.cumulativePoValue ?? record.totalBusiness),
      },
      {
        title: "Actions",
        key: "actions",
        width: canManageVendors ? 300 : 80,
        render: (_, record) => (
          <Space size={0} wrap={false}>
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              onClick={(event) => {
                event.stopPropagation();
                openView(record);
              }}
            >
              View
            </Button>
            {canManageVendors ? (
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(BUYER_ROUTES.editVendor(record.id));
                }}
              >
                Edit
              </Button>
            ) : null}
            {canManageVendors && canShowSendInvite(record) ? (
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
                  type="link"
                  size="small"
                  icon={<MailOutlined />}
                  loading={inviting}
                  onClick={(event) => event.stopPropagation()}
                >
                  Invite
                </Button>
              </Popconfirm>
            ) : null}
            {canManageVendors && canAdminRfqActions ? (
              <Button
                type="link"
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={deactivating}
                onClick={(event) => {
                  event.stopPropagation();
                  handleDeactivate(record);
                }}
              >
                Remove
              </Button>
            ) : null}
          </Space>
        ),
      },
    ],
    [
      canManageVendors,
      canAdminRfqActions,
      inviting,
      deactivating,
      navigate,
    ],
  );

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
                  <Text type="secondary">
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
                <>
                  <Button
                    icon={<UploadOutlined />}
                    onClick={() =>
                      navigate(`${BUYER_ROUTES.createVendor}?tab=bulk`)
                    }
                  >
                    Bulk Upload
                  </Button>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => navigate(BUYER_ROUTES.createVendor)}
                  >
                    Add Vendor
                  </Button>
                </>
              )}
            </Space>
          </Flex>

          <Card style={{ borderRadius: 16 }}>
            <DataTable
              rowKey="id"
              columns={columns}
              dataSource={vendors}
              loading={vendorsLoading}
              onRow={(record) => ({
                onClick: () => openView(record),
                style: { cursor: "pointer" },
              })}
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
      </PageShell>
    </AppLayout>
  );
}
