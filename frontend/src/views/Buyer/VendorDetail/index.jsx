import React from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Popconfirm,
  Space,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  MailOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import {
  InviteStatusTag,
  canShowReactivate,
  canShowSendInvite,
  getSendInviteLabel,
  isVendorInactive,
} from "@utils/onboarding.jsx";
import {
  useDeactivateVendorMutation,
  useGetVendorQuery,
  useReactivateVendorMutation,
  useSendVendorLoginInviteMutation,
} from "@redux/features/bid/bidApi";

function display(value) {
  if (value === null || value === undefined || value === "") return "—";
  return value;
}

export default function VendorDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canManageVendors, canAdminRfqActions } = useBuyerAuth();
  const { data: vendor, isLoading, isError } = useGetVendorQuery(id, {
    skip: skipQuery,
  });
  const [sendLoginInvite, { isLoading: inviting }] =
    useSendVendorLoginInviteMutation();
  const [deactivateVendor, { isLoading: removing }] =
    useDeactivateVendorMutation();
  const [reactivateVendor, { isLoading: reactivating }] =
    useReactivateVendorMutation();

  const name = vendor?.name || vendor?.tradingName || "Vendor";
  const inactive = isVendorInactive(vendor);

  const handleSendInvite = async () => {
    try {
      await sendLoginInvite(id).unwrap();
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

  const handleRemove = async () => {
    const ok = await confirmDeleteSoft({
      title: "Remove this vendor?",
      content: `${name} will be deactivated and lose portal access. You can restore them later from Inactive vendors.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deactivateVendor(id).unwrap();
      notify("success", { message: "Vendor removed" });
      navigate(BUYER_ROUTES.vendors);
    } catch (error) {
      notify("error", {
        message: "Failed to remove vendor",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const handleReactivate = async () => {
    try {
      const updated = await reactivateVendor(id).unwrap();
      notify("success", {
        message: "Vendor reactivated",
        description:
          updated?.status === "PENDING"
            ? "Send a login invite so they can set a password and access the portal."
            : "Portal access is restored. They can sign in with their existing password.",
      });
    } catch (error) {
      notify("error", {
        message: "Failed to reactivate vendor",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  if (!isLoading && (isError || !vendor)) {
    return (
      <AppLayout>
        <PageShell title="Vendor" backPath={BUYER_ROUTES.vendors}>
          <Card style={{ borderRadius: 16 }}>
            <Empty description="Vendor not found" />
          </Card>
        </PageShell>
      </AppLayout>
    );
  }

  const canEdit = canManageVendors && vendor?.status !== "INACTIVE";

  return (
    <AppLayout>
      <PageShell
        title={name}
        subtitle={vendor?.vendorCode ? `Vendor ${vendor.vendorCode}` : "Vendor directory"}
        backPath={BUYER_ROUTES.vendors}
        breadcrumbs={[
          { label: "Vendors", path: BUYER_ROUTES.vendors },
          { label: name },
        ]}
      >
        <Flex vertical gap={16}>
          <Flex justify="space-between" wrap="wrap" gap={8}>
            <Space>{vendor ? <InviteStatusTag record={vendor} /> : null}</Space>
            {canManageVendors && vendor ? (
              <Space wrap>
                {canShowSendInvite(vendor) ? (
                  <Popconfirm
                    title={
                      getSendInviteLabel(vendor) === "Send Invite"
                        ? "Send login invite?"
                        : "Resend login invite?"
                    }
                    description="Emails a password setup link to the vendor contact."
                    onConfirm={handleSendInvite}
                    okText="Send"
                    cancelText="Cancel"
                  >
                    <Button icon={<MailOutlined />} loading={inviting}>
                      {getSendInviteLabel(vendor)}
                    </Button>
                  </Popconfirm>
                ) : null}
                {canAdminRfqActions && canShowReactivate(vendor) ? (
                  <Popconfirm
                    title="Reactivate this vendor?"
                    description="Restores the vendor to the directory and re-enables portal login when applicable."
                    onConfirm={handleReactivate}
                    okText="Reactivate"
                    cancelText="Cancel"
                  >
                    <Button
                      type="primary"
                      icon={<UndoOutlined />}
                      loading={reactivating}
                    >
                      Reactivate
                    </Button>
                  </Popconfirm>
                ) : null}
                {canEdit ? (
                  <Button
                    icon={<EditOutlined />}
                    onClick={() => navigate(BUYER_ROUTES.editVendor(id))}
                  >
                    Edit
                  </Button>
                ) : null}
                {canAdminRfqActions && !inactive ? (
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    loading={removing}
                    onClick={handleRemove}
                  >
                    Remove
                  </Button>
                ) : null}
              </Space>
            ) : null}
          </Flex>

          <Card loading={isLoading} style={{ borderRadius: 16 }}>
            {vendor ? (
              <Descriptions column={{ xs: 1, sm: 2 }} bordered size="small">
                <Descriptions.Item label="Vendor code">
                  {display(vendor.vendorCode)}
                </Descriptions.Item>
                <Descriptions.Item label="Status">
                  <InviteStatusTag record={vendor} />
                </Descriptions.Item>
                <Descriptions.Item label="Trading Name">
                  {display(vendor.name || vendor.tradingName)}
                </Descriptions.Item>
                <Descriptions.Item label="Legal Name">
                  {display(vendor.legalName)}
                </Descriptions.Item>
                <Descriptions.Item label="Supply categories">
                  {Array.isArray(vendor.categories) && vendor.categories.length
                    ? vendor.categories.join(", ")
                    : Array.isArray(vendor.supplyCategories) &&
                        vendor.supplyCategories.length
                      ? vendor.supplyCategories.join(", ")
                      : display(vendor.category)}
                </Descriptions.Item>
                <Descriptions.Item label="GST">
                  {display(vendor.gst)}
                </Descriptions.Item>
                <Descriptions.Item label="PAN">
                  {display(vendor.pan)}
                </Descriptions.Item>
                <Descriptions.Item label="Contact person">
                  {display(vendor.contactPerson || vendor.primaryContactName)}
                </Descriptions.Item>
                <Descriptions.Item label="Primary email">
                  {display(vendor.email || vendor.primaryEmail)}
                </Descriptions.Item>
                <Descriptions.Item label="Secondary email">
                  {display(vendor.secondaryEmail)}
                </Descriptions.Item>
                <Descriptions.Item label="Phone">
                  {display(vendor.phone || vendor.primaryPhone)}
                </Descriptions.Item>
                <Descriptions.Item label="Website">
                  {display(vendor.website)}
                </Descriptions.Item>
                <Descriptions.Item label="Location">
                  {display(vendor.location || vendor.city)}
                </Descriptions.Item>
                <Descriptions.Item label="Address">
                  {display(vendor.address || vendor.addressLine1)}
                </Descriptions.Item>
                <Descriptions.Item label="Account holder">
                  {display(vendor.bankAccountHolder)}
                </Descriptions.Item>
                <Descriptions.Item label="Bank name">
                  {display(vendor.bankName || vendor.bank)}
                </Descriptions.Item>
                <Descriptions.Item label="Account number">
                  {display(vendor.bankAccountNumberMasked)}
                </Descriptions.Item>
                <Descriptions.Item label="IFSC">
                  {display(vendor.bankIfscCode)}
                </Descriptions.Item>
                <Descriptions.Item label="Branch">
                  {display(vendor.bankBranchName)}
                </Descriptions.Item>
                <Descriptions.Item label="SWIFT / BIC">
                  {display(vendor.bankSwiftCode)}
                </Descriptions.Item>
                <Descriptions.Item label="Rating">
                  {vendor.rating || vendor.rating === 0
                    ? Number(vendor.rating).toFixed(1)
                    : "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Purchase orders">
                  {display(vendor.totalPoCount ?? vendor.invoices)}
                </Descriptions.Item>
                <Descriptions.Item label="Total business">
                  {formatCurrency(
                    vendor.cumulativePoValue ?? vendor.totalBusiness,
                  )}
                </Descriptions.Item>
              </Descriptions>
            ) : null}
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
