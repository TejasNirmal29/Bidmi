import React, { useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Typography,
  message,
} from "antd";
import { PlusOutlined, MailOutlined, DownloadOutlined, DeleteOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import Modal from "@components/common/Modal";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useCreateBuyerTeamMemberMutation,
  useDeactivateBuyerTeamMemberMutation,
  useGetBuyerTeamQuery,
  useGetMeQuery,
  useSendBuyerTeamPasswordResetMutation,
  useUpdateBuyerTeamPermissionMutation,
} from "@redux/features/auth/authApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { rfqOptionsAPI } from "@services/rfqOptionsApi";
import { canAccessTeamManagement } from "@utils/auth/roles";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { Navigate } from "react-router-dom";
import {
  InviteStatusTag,
  canShowSendInvite,
  getSendInviteLabel,
} from "@utils/onboarding.jsx";
import { downloadBuyerTeamExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

const { Text } = Typography;

export default function BuyerTeamManagementPage() {
  const notify = useNotifier();
  const { skipQuery } = useBuyerAuth();
  const { data: profile } = useGetMeQuery(undefined, { skip: skipQuery });
  const canManage = canAccessTeamManagement(profile);

  const { data: team = [], isLoading, refetch } = useGetBuyerTeamQuery(
    undefined,
    { skip: skipQuery || !canManage },
  );

  const [createMember, { isLoading: creating }] =
    useCreateBuyerTeamMemberMutation();
  const [updatePermission, { isLoading: updating }] =
    useUpdateBuyerTeamPermissionMutation();
  const [sendResetLink, { isLoading: resetting }] =
    useSendBuyerTeamPasswordResetMutation();
  const [deactivateMember, { isLoading: removing }] =
    useDeactivateBuyerTeamMemberMutation();
  const { exporting, runExport } = useExcelExport(downloadBuyerTeamExport, {
    successMessage: "Team roster exported",
    successDescription: "Excel file includes roles, activity, and contact details.",
  });

  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [roleOptions, setRoleOptions] = useState([]);
  const [departmentOptions, setDepartmentOptions] = useState([]);

  useEffect(() => {
    if (!canManage) return;
    Promise.all([rfqOptionsAPI.getRoles(), rfqOptionsAPI.getDepartments()])
      .then(([roles, departments]) => {
        setRoleOptions(roles ?? []);
        setDepartmentOptions(departments ?? []);
      })
      .catch(() => {
        setRoleOptions([
          { value: "PROCUREMENT_ADMIN", label: "Admin" },
          { value: "PROCUREMENT_STAFF", label: "Procurement Officer" },
        ]);
      });
  }, [canManage]);

  const handleRoleChange = async (memberId, buyerPermission) => {
    try {
      await updatePermission({ id: memberId, buyerPermission }).unwrap();
      message.success("Role updated");
      refetch();
    } catch (error) {
      message.error(Helpers.errorHandler(error?.data ?? error));
    }
  };

  const handleResetLink = async (memberId) => {
    try {
      await sendResetLink({ id: memberId }).unwrap();
      message.success("Invite link sent");
    } catch (error) {
      message.error(Helpers.errorHandler(error?.data ?? error));
    }
  };

  const handleRemoveMember = async (record) => {
    const ok = await confirmDeleteSoft({
      title: "Remove team member?",
      content: `${record.name} will lose access immediately. This cannot be undone.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deactivateMember({ id: record.id }).unwrap();
      message.success("Team member removed");
      refetch();
    } catch (error) {
      message.error(Helpers.errorHandler(error?.data ?? error));
    }
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      await createMember({
        name: values.name.trim(),
        email: values.email.trim(),
        buyerPermission: values.buyerPermission,
        department: values.department,
      }).unwrap();
      notify("success", {
        message: "Team member invited",
        description: "They will receive an email to set their password.",
      });
      setOpen(false);
      form.resetFields();
      refetch();
    } catch (error) {
      if (error?.errorFields) return;
      notify("error", {
        message: "Failed to invite team member",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Name",
        dataIndex: "name",
        key: "name",
        render: (value, record) => (
          <Space direction="vertical" size={0}>
            <Text strong>{value}</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {record.email}
            </Text>
          </Space>
        ),
      },
      {
        title: "Role",
        dataIndex: "buyerPermission",
        key: "buyerPermission",
        render: (value, record) => (
          <Select
            value={value}
            options={roleOptions}
            style={{ minWidth: 180 }}
            onChange={(nextRole) => handleRoleChange(record.id, nextRole)}
            disabled={
              record.id === profile?.id || updating || resetting || !canManage
            }
          />
        ),
      },
      {
        title: "Department",
        dataIndex: "jobTitle",
        key: "jobTitle",
        render: (value) => value || "—",
      },
      {
        title: "Status",
        dataIndex: "inviteStatus",
        key: "inviteStatus",
        render: (_, record) => <InviteStatusTag record={record} />,
      },
      {
        title: "Last Login",
        dataIndex: "lastLoginAt",
        key: "lastLoginAt",
        render: (value) => formatDateTime(value),
      },
      {
        title: "Actions",
        key: "actions",
        render: (_, record) => {
          if (record.id === profile?.id || !canManage || !record.isActive) {
            return "—";
          }
          return (
            <Space size={4} wrap>
              {canShowSendInvite(record) ? (
                <Popconfirm
                  title="Send invite email?"
                  description="Emails a password setup link to this team member."
                  onConfirm={() => handleResetLink(record.id)}
                  okText="Send"
                  cancelText="Cancel"
                >
                  <Button
                    size="small"
                    icon={<MailOutlined />}
                    loading={resetting}
                  >
                    {getSendInviteLabel(record)}
                  </Button>
                </Popconfirm>
              ) : null}
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={removing}
                onClick={() => handleRemoveMember(record)}
              >
                Remove
              </Button>
            </Space>
          );
        },
      },
    ],
    [canManage, profile?.id, roleOptions, resetting, updating, removing],
  );

  if (!skipQuery && profile && !canManage) {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }

  return (
    <AppLayout>
      <PageShell
        title="Team Management"
        subtitle="Manage internal buyer organization users and roles"
        backPath={BUYER_ROUTES.home}
      >
        <Flex vertical gap={16}>
          <Flex justify="flex-end" gap={8} wrap="wrap">
            <Button
              icon={<DownloadOutlined />}
              loading={exporting}
              onClick={() => runExport()}
            >
              Export Excel
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                form.resetFields();
                setOpen(true);
              }}
            >
              Add Team Member
            </Button>
          </Flex>

          <Card style={{ borderRadius: 16 }}>
            <Table
              rowKey="id"
              loading={isLoading}
              columns={columns}
              dataSource={team}
              pagination={false}
              locale={{
                emptyText: <Empty description="No team members yet" />,
              }}
            />
          </Card>
        </Flex>

        <Modal
          open={open}
          onCancel={() => setOpen(false)}
          onOk={handleSubmit}
          okText="Send Invite"
          confirmLoading={creating}
          title="Add Team Member"
          width={520}
          destroyOnClose
        >
          <Form form={form} layout="vertical">
            <Form.Item
              name="name"
              label="Name"
              rules={[{ required: true, message: "Name is required" }]}
            >
              <Input placeholder="Full name" />
            </Form.Item>
            <Form.Item
              name="email"
              label="Email"
              rules={[
                { required: true, message: "Email is required" },
                { type: "email", message: "Enter a valid email" },
              ]}
            >
              <Input placeholder="name@company.com" />
            </Form.Item>
            <Form.Item
              name="buyerPermission"
              label="Role"
              rules={[{ required: true, message: "Select a role" }]}
            >
              <Select
                placeholder="Select role"
                options={roleOptions}
                optionLabelProp="label"
              />
            </Form.Item>
            <Form.Item
              name="department"
              label="Department"
              rules={[{ required: true, message: "Select a department" }]}
            >
              <Select
                placeholder="Select department"
                options={departmentOptions}
                showSearch
                optionFilterProp="label"
              />
            </Form.Item>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}
