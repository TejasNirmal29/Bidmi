import React from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Popconfirm,
  Space,
  Tag,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  MailOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { canAccessTeamManagement } from "@utils/auth/roles";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { buyerRoleLabel } from "@utils/buyer/team";
import {
  InviteStatusTag,
  canShowSendInvite,
  getSendInviteLabel,
} from "@utils/onboarding.jsx";
import {
  useDeactivateBuyerTeamMemberMutation,
  useGetBuyerTeamQuery,
  useGetMeQuery,
  useSendBuyerTeamPasswordResetMutation,
} from "@redux/features/auth/authApi";

export default function TeamDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery } = useBuyerAuth();
  const { data: profile, isLoading: profileLoading } = useGetMeQuery(
    undefined,
    { skip: skipQuery },
  );
  const canManage = canAccessTeamManagement(profile);
  const { data: team = [], isLoading } = useGetBuyerTeamQuery(undefined, {
    skip: skipQuery || !canManage,
  });
  const member = team.find((row) => row.id === id);
  const isSelf = profile?.id === id;
  const [sendResetLink, { isLoading: resetting }] =
    useSendBuyerTeamPasswordResetMutation();
  const [deactivateMember, { isLoading: removing }] =
    useDeactivateBuyerTeamMemberMutation();

  if (!skipQuery && !profileLoading && profile && !canManage) {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }

  const handleResetLink = async () => {
    try {
      await sendResetLink({ id }).unwrap();
      notify("success", { message: "Invite link sent" });
    } catch (error) {
      notify("error", {
        message: "Failed to send invite",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const handleRemove = async () => {
    const ok = await confirmDeleteSoft({
      title: "Remove team member?",
      content: `${member?.name} will lose access immediately. This cannot be undone.`,
      okText: "Remove",
    });
    if (!ok) return;
    try {
      await deactivateMember({ id }).unwrap();
      notify("success", { message: "Team member removed" });
      navigate(BUYER_ROUTES.team);
    } catch (error) {
      notify("error", {
        message: "Failed to remove team member",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  if (!isLoading && !member) {
    return (
      <AppLayout>
        <PageShell title="Team member" backPath={BUYER_ROUTES.team}>
          <Card style={{ borderRadius: 16 }}>
            <Empty description="Team member not found" />
          </Card>
        </PageShell>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title={member?.name || "Team member"}
        subtitle="Buyer organization user"
        backPath={BUYER_ROUTES.team}
        breadcrumbs={[
          { label: "Team Management", path: BUYER_ROUTES.team },
          { label: member?.name || "View" },
        ]}
      >
        <Flex vertical gap={16}>
          <Flex justify="space-between" wrap="wrap" gap={8}>
            <Space>
              {member ? <InviteStatusTag record={member} /> : null}
              {member?.buyerPermission ? (
                <Tag>{buyerRoleLabel(member.buyerPermission)}</Tag>
              ) : null}
            </Space>
            {!isSelf && canManage && member?.isActive ? (
              <Space wrap>
                {canShowSendInvite(member) ? (
                  <Popconfirm
                    title="Send invite email?"
                    description="Emails a password setup link to this team member."
                    onConfirm={handleResetLink}
                    okText="Send"
                    cancelText="Cancel"
                  >
                    <Button icon={<MailOutlined />} loading={resetting}>
                      {getSendInviteLabel(member)}
                    </Button>
                  </Popconfirm>
                ) : null}
                <Button
                  icon={<EditOutlined />}
                  onClick={() => navigate(BUYER_ROUTES.editTeamMember(id))}
                >
                  Edit
                </Button>
                <Button
                  danger
                  icon={<DeleteOutlined />}
                  loading={removing}
                  onClick={handleRemove}
                >
                  Remove
                </Button>
              </Space>
            ) : null}
          </Flex>

          <Card loading={isLoading} style={{ borderRadius: 16 }}>
            {member ? (
              <Descriptions column={{ xs: 1, sm: 2 }} bordered size="small">
                <Descriptions.Item label="Name">{member.name}</Descriptions.Item>
                <Descriptions.Item label="Email">{member.email}</Descriptions.Item>
                <Descriptions.Item label="Role">
                  {buyerRoleLabel(member.buyerPermission)}
                </Descriptions.Item>
                <Descriptions.Item label="Department">
                  {member.jobTitle || "—"}
                </Descriptions.Item>
                <Descriptions.Item label="Status">
                  <InviteStatusTag record={member} />
                </Descriptions.Item>
                <Descriptions.Item label="Last login">
                  {formatDateTime(member.lastLoginAt)}
                </Descriptions.Item>
              </Descriptions>
            ) : null}
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
