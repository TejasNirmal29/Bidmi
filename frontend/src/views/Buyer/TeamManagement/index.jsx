import React, { useMemo } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button, Card, Empty, Flex, Space } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useDeactivateBuyerTeamMemberMutation,
  useGetBuyerTeamQuery,
  useGetMeQuery,
} from "@redux/features/auth/authApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { canAccessTeamManagement } from "@utils/auth/roles";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { buyerRoleLabel } from "@utils/buyer/team";
import { InviteStatusTag } from "@utils/onboarding.jsx";
import { downloadBuyerTeamExport } from "@utils/downloadExport";
import useExcelExport from "@hooks/useExcelExport";

export default function BuyerTeamManagementPage() {
  const notify = useNotifier();
  const navigate = useNavigate();
  const { skipQuery, user } = useBuyerAuth();
  const { data: profile, isLoading: profileLoading } = useGetMeQuery(undefined, { skip: skipQuery });
  const effectiveProfile = profile ?? user;
  const canManage = canAccessTeamManagement(effectiveProfile);
  const { data: team = [], isLoading, refetch } = useGetBuyerTeamQuery(
    undefined,
    { skip: skipQuery || !canManage },
  );
  const [deactivateMember, { isLoading: removing }] =
    useDeactivateBuyerTeamMemberMutation();
  const { exporting, runExport } = useExcelExport(downloadBuyerTeamExport, {
    successMessage: "Team roster exported",
    successDescription: "Excel file includes roles, activity, and contact details.",
  });

  const openView = (record) => {
    if (!record?.id) return;
    navigate(BUYER_ROUTES.viewTeamMember(record.id));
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
      notify("success", { message: "Team member removed" });
      refetch();
    } catch (error) {
      notify("error", {
        message: "Failed to remove team member",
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
      },
      {
        title: "Email",
        dataIndex: "email",
        key: "email",
      },
      {
        title: "Role",
        dataIndex: "buyerPermission",
        key: "buyerPermission",
        render: (value) => buyerRoleLabel(value),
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
        width: 220,
        render: (_, record) => {
          const isSelf = record.id === profile?.id;
          return (
            <Space size={4} wrap={false}>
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
              {canManage && !isSelf && record.isActive ? (
                <>
                  <Button
                    type="link"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={(event) => {
                      event.stopPropagation();
                      navigate(BUYER_ROUTES.editTeamMember(record.id));
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    loading={removing}
                    onClick={(event) => {
                      event.stopPropagation();
                      handleRemoveMember(record);
                    }}
                  >
                    Remove
                  </Button>
                </>
              ) : null}
            </Space>
          );
        },
      },
    ],
    [canManage, profile?.id, removing, navigate],
  );

  if (!skipQuery && effectiveProfile && !canManage) {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }
  if (!skipQuery && profileLoading && !effectiveProfile) {
    return null;
  }

  return (
    <AppLayout>
      <PageShell
        title="Team Management"
        subtitle="One row per team member. Open a row to view details."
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
              onClick={() => navigate(BUYER_ROUTES.createTeamMember)}
            >
              Add team member
            </Button>
          </Flex>

          <Card style={{ borderRadius: 16 }}>
            <DataTable
              rowKey="id"
              loading={isLoading}
              columns={columns}
              dataSource={team}
              onRow={(record) => ({
                onClick: () => openView(record),
                style: { cursor: "pointer" },
              })}
              meta={{
                page: 1,
                limit: team.length || 10,
                total: team.length,
              }}
              locale={{
                emptyText: <Empty description="No team members yet" />,
              }}
            />
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
