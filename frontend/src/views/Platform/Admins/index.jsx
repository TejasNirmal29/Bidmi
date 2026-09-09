import { useMemo, useState } from "react";
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Space,
  Switch,
  Tag,
  Typography,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useSelector } from "react-redux";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import Constants from "@constants";
import {
  useListPlatformOperatorsQuery,
  useCreatePlatformOperatorMutation,
  useTogglePlatformOperatorMutation,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;
const PRIMARY = "#701a40";

export default function PlatformAdmins() {
  const notify = useNotifier();
  const me = useSelector((state) => state.auth.user);
  const { data, isFetching } = useListPlatformOperatorsQuery();
  const [createOperator, { isLoading: creating }] =
    useCreatePlatformOperatorMutation();
  const [toggleOperator] = useTogglePlatformOperatorMutation();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const rows = useMemo(
    () => (Array.isArray(data) ? data : data?.data) ?? [],
    [data],
  );

  const onCreate = async () => {
    try {
      const values = await form.validateFields();
      await createOperator(values).unwrap();
      notify("success", { message: "Platform admin created" });
      setOpen(false);
      form.resetFields();
    } catch (err) {
      if (err?.errorFields) return;
      notify("error", {
        message: "Create failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  const onToggle = async (id) => {
    try {
      await toggleOperator(id).unwrap();
      notify("success", { message: "Status updated" });
    } catch (err) {
      notify("error", {
        message: "Update failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Admin",
        render: (_, r) => (
          <Space direction="vertical" size={0}>
            <Text strong>{r.name}</Text>
            {r.isSystemAdmin && <Tag color="gold">SYSTEM ADMIN</Tag>}
          </Space>
        ),
      },
      {
        title: "Contact",
        render: (_, r) => (
          <>
            <div>{r.email}</div>
            <div>{r.phone}</div>
          </>
        ),
      },
      {
        title: "Status",
        dataIndex: "isActive",
        render: (active, row) => (
          <Switch
            checked={active}
            disabled={row.id === me?.id}
            onChange={() => onToggle(row.id)}
          />
        ),
      },
    ],
    [me?.id],
  );

  return (
    <AppLayout>
      <PageShell
        title="Admins"
        subtitle="Platform super administrators"
        backPath={Constants.Paths.PLATFORM_HOME}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setOpen(true)}
            style={{ background: PRIMARY }}
          >
            Add Admin
          </Button>
        }
      >
        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 12 }}>
          <DataTable
            rowKey="id"
            columns={columns}
            dataSource={rows}
            loading={isFetching}
            pagination={false}
          />
        </Card>

        <Modal
          title="New platform admin"
          open={open}
          onCancel={() => setOpen(false)}
          onOk={onCreate}
          confirmLoading={creating}
          destroyOnClose
          okButtonProps={{ style: { background: PRIMARY } }}
        >
          <Form
            form={form}
            layout="vertical"
            initialValues={{ isSystemAdmin: false }}
          >
            <Form.Item
              name="name"
              label="Name"
              rules={[{ required: true, message: "Required" }]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="email"
              label="Email"
              rules={[
                { required: true, message: "Required" },
                { type: "email", message: "Invalid email" },
              ]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="phone"
              label="Phone"
              rules={[
                { required: true, message: "Required" },
                {
                  pattern: /^[6-9]\d{9}$/,
                  message: "10-digit Indian mobile",
                },
              ]}
            >
              <Input />
            </Form.Item>
            <Form.Item
              name="password"
              label="Password"
              rules={[
                { required: true, message: "Required" },
                { min: 8, message: "Min 8 characters" },
                {
                  pattern: /[A-Z]/,
                  message: "At least one uppercase letter",
                },
                {
                  pattern: /[a-z]/,
                  message: "At least one lowercase letter",
                },
                {
                  pattern: /[0-9]/,
                  message: "At least one number",
                },
                {
                  pattern: /[^A-Za-z0-9]/,
                  message: "At least one special character",
                },
              ]}
            >
              <Input.Password />
            </Form.Item>
            <Form.Item
              name="isSystemAdmin"
              label="System admin"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}
