import React, { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Button, Card, Flex, Form, Input, Select } from "antd";
import SearchableSelect from "@components/common/SearchableSelect";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { rfqOptionsAPI } from "@services/rfqOptionsApi";
import { BUYER_ROUTES, DEPARTMENTS } from "@constants/buyer";
import Helpers from "@helpers/common";
import { canAccessTeamManagement } from "@utils/auth/roles";
import {
  useCreateBuyerTeamMemberMutation,
  useGetBuyerTeamQuery,
  useGetMeQuery,
  useUpdateBuyerTeamMemberMutation,
} from "@redux/features/auth/authApi";

export default function TeamForm() {
  const notify = useNotifier();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { skipQuery } = useBuyerAuth();
  const { data: profile, isLoading: profileLoading } = useGetMeQuery(
    undefined,
    { skip: skipQuery },
  );
  const canManage = canAccessTeamManagement(profile);
  const [form] = Form.useForm();
  const [roleOptions, setRoleOptions] = useState([]);
  const [departmentOptions, setDepartmentOptions] = useState([]);
  const { data: team = [], isLoading: loadingTeam } = useGetBuyerTeamQuery(
    undefined,
    { skip: skipQuery || !canManage || !isEdit },
  );
  const member = isEdit ? team.find((row) => row.id === id) : null;
  const [createMember, { isLoading: creating }] =
    useCreateBuyerTeamMemberMutation();
  const [updateMember, { isLoading: updating }] =
    useUpdateBuyerTeamMemberMutation();

  const toOptions = (rows) =>
    (rows ?? []).map((item) =>
      typeof item === "string" ? { value: item, label: item } : item,
    );

  useEffect(() => {
    if (!canManage) return;
    Promise.all([rfqOptionsAPI.getRoles(), rfqOptionsAPI.getDepartments()])
      .then(([roles, departments]) => {
        setRoleOptions(
          toOptions(roles).length
            ? toOptions(roles)
            : [
                { value: "PROCUREMENT_ADMIN", label: "Admin" },
                { value: "PROCUREMENT_STAFF", label: "Procurement Officer" },
              ],
        );
        const deptOptions = toOptions(departments);
        setDepartmentOptions(
          deptOptions.length
            ? deptOptions
            : DEPARTMENTS.map((value) => ({ value, label: value })),
        );
      })
      .catch(() => {
        setRoleOptions([
          { value: "PROCUREMENT_ADMIN", label: "Admin" },
          { value: "PROCUREMENT_STAFF", label: "Procurement Officer" },
        ]);
        setDepartmentOptions(
          DEPARTMENTS.map((value) => ({ value, label: value })),
        );
      });
  }, [canManage]);

  useEffect(() => {
    if (!isEdit || !member) return;
    form.setFieldsValue({
      name: member.name,
      email: member.email,
      buyerPermission: member.buyerPermission,
      department: member.jobTitle,
    });
  }, [isEdit, member, form]);

  if (!skipQuery && !profileLoading && profile && !canManage) {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }

  if (isEdit && profile?.id === id) {
    return <Navigate to={BUYER_ROUTES.viewTeamMember(id)} replace />;
  }

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      if (isEdit) {
        await updateMember({
          id,
          name: values.name.trim(),
          buyerPermission: values.buyerPermission,
          department: values.department || "",
        }).unwrap();
        notify("success", { message: "Team member updated" });
        navigate(BUYER_ROUTES.viewTeamMember(id));
        return;
      }
      await createMember({
        name: values.name.trim(),
        email: values.email.trim(),
        buyerPermission: values.buyerPermission,
        department: values.department || undefined,
      }).unwrap();
      notify("success", {
        message: "Team member invited",
        description: "They will receive an email to set their password.",
      });
      navigate(BUYER_ROUTES.team);
    } catch (error) {
      if (error?.errorFields) return;
      notify("error", {
        message: isEdit ? "Failed to update team member" : "Failed to invite team member",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  return (
    <AppLayout>
      <PageShell
        title={isEdit ? "Edit team member" : "Add team member"}
        subtitle={
          isEdit
            ? "Update name, role, and department"
            : "Invite an internal buyer user. They will receive an email to set their password."
        }
        backPath={isEdit && id ? BUYER_ROUTES.viewTeamMember(id) : BUYER_ROUTES.team}
        breadcrumbs={[
          { label: "Team Management", path: BUYER_ROUTES.team },
          { label: isEdit ? "Edit" : "Add" },
        ]}
      >
        <Card style={{ borderRadius: 16 }} loading={isEdit && loadingTeam}>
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
              rules={
                isEdit
                  ? []
                  : [
                      { required: true, message: "Email is required" },
                      { type: "email", message: "Enter a valid email" },
                    ]
              }
            >
              <Input placeholder="name@company.com" disabled={isEdit} />
            </Form.Item>
            <Form.Item
              name="buyerPermission"
              label="Role"
              rules={[{ required: true, message: "Select a role" }]}
            >
              <Select placeholder="Select role" options={roleOptions} />
            </Form.Item>
            <Form.Item name="department" label="Department">
                    <SearchableSelect
                      showSearch
                      allowClear
                      options={departmentOptions}
                      placeholder="Search department (optional)"
                    />
            </Form.Item>
          </Form>
          <Flex justify="flex-end" gap={8}>
            <Button
              onClick={() =>
                navigate(
                  isEdit && id
                    ? BUYER_ROUTES.viewTeamMember(id)
                    : BUYER_ROUTES.team,
                )
              }
            >
              Cancel
            </Button>
            <Button
              type="primary"
              loading={creating || updating}
              onClick={handleSave}
            >
              {isEdit ? "Save changes" : "Send invite"}
            </Button>
          </Flex>
        </Card>
      </PageShell>
    </AppLayout>
  );
}
