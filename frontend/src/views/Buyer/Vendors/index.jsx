import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  Empty,
  Flex,
  Popconfirm,
  Segmented,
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
  UndoOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useDeactivateVendorMutation,
  useListVendorsQuery,
  useReactivateVendorMutation,
  useSendVendorLoginInviteMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import Helpers from "@helpers/common";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  InviteStatusTag,
  canShowReactivate,
  canShowSendInvite,
  getSendInviteLabel,
  isVendorActive,
  isVendorInactive,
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
  const [statusFilter, setStatusFilter] = useState("directory");
  const { data: vendorData, isLoading: vendorsLoading } = useListVendorsQuery(
    { page, limit, status: statusFilter },
    { skip: skipQuery },
  );
  const vendors = vendorData?.data ?? [];

  const [sendLoginInvite, { isLoading: inviting }] =
    useSendVendorLoginInviteMutation();
  const [deactivateVendor, { isLoading: deactivating }] =
    useDeactivateVendorMutation();
  const [reactivateVendor, { isLoading: reactivating }] =
    useReactivateVendorMutation();
  const { exporting, runExport } = useExcelExport(downloadVendorsExport, {
    successMessage: "Vendor directory exported",
    successDescription: "Excel file includes contact, status, and PO metrics.",
  });

  const handleDeactivate = async (record) => {
    const ok = await confirmDeleteSoft({
      title: "Remove this vendor?",
      content: `${record.name || record.tradingName} will be deactivated and lose portal access. You can restore them later from Inactive vendors.`,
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

  const handleReactivate = async (record) => {
    try {
      const updated = await reactivateVendor(record.id).unwrap();
      notify("success", {
        message: "Vendor reactivated",
        description:
          updated?.status === "PENDING"
            ? "Send a login invite so they can set a password and access the portal."
            : "Portal access is restored.",
      });
      setStatusFilter("directory");
      setPage(1);
    } catch (error) {
      notify("error", {
        message: "Failed to reactivate vendor",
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
        title: "Categories",
        dataIndex: "categories",
        key: "categories",
        ellipsis: true,
        width: 180,
        render: (value, record) => {
          const list = Array.isArray(value) && value.length
            ? value
            : Array.isArray(record.supplyCategories) && record.supplyCategories.length
              ? record.supplyCategories
              : [record.category].filter(Boolean);
          if (!list.length) return "—";
          if (list.length === 1) return toDisplayValue(list[0]);
          return `${list[0]} +${list.length - 1}`;
        },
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
        width: canManageVendors ? 320 : 80,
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
            {canManageVendors && !isVendorInactive(record) ? (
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
            {canManageVendors &&
            canAdminRfqActions &&
            canShowReactivate(record) ? (
              <span onClick={(event) => event.stopPropagation()}>
                <Popconfirm
                  title="Reactivate this vendor?"
                  description="Restores the vendor and re-enables portal login when applicable."
                  onConfirm={() => handleReactivate(record)}
                  okText="Reactivate"
                  cancelText="Cancel"
                >
                  <Button
                    type="link"
                    size="small"
                    icon={<UndoOutlined />}
                    loading={reactivating}
                  >
                    Reactivate
                  </Button>
                </Popconfirm>
              </span>
            ) : null}
            {canManageVendors &&
            canAdminRfqActions &&
            !isVendorInactive(record) ? (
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
      reactivating,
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
              {canManageVendors && (
              <Button
                icon={<DownloadOutlined />}
                loading={exporting}
                onClick={() => runExport()}
              >
                Export Excel
              </Button>
              )}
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
            <Flex vertical gap={12}>
              <Segmented
                value={statusFilter}
                onChange={(value) => {
                  setStatusFilter(value);
                  setPage(1);
                }}
                options={[
                  { label: "Directory", value: "directory" },
                  { label: "Inactive", value: "inactive" },
                ]}
              />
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
                  emptyText: (
                    <Empty
                      description={
                        statusFilter === "inactive"
                          ? "No inactive vendors"
                          : "No vendors found"
                      }
                    />
                  ),
                }}
              />
            </Flex>
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
