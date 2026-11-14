import { useState } from "react";
import { Alert, Form, Input, Modal, Typography } from "antd";
import { useDuplicatePlanMutation } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text, Paragraph } = Typography;
const PRIMARY = "#701a40";

export default function PlanDuplicateModal({ open, onClose, sourcePlan }) {
  const [form] = Form.useForm();
  const notify = useNotifier();
  const [duplicatePlan, { isLoading }] = useDuplicatePlanMutation();
  const [errorMsg, setErrorMsg] = useState("");

  if (!sourcePlan) return null;

  const handleDuplicate = async () => {
    try {
      setErrorMsg("");
      const values = await form.validateFields();
      await duplicatePlan({
        code: sourcePlan.code,
        newCode: values.newCode.trim().toUpperCase(),
        newName: values.newName.trim(),
        description: values.description?.trim() || null,
      }).unwrap();

      notify("success", {
        message: "Plan duplicated",
        description: `Created new draft plan ${values.newCode.trim().toUpperCase()}`,
      });
      form.resetFields();
      onClose();
    } catch (err) {
      if (err?.errorFields) return;
      setErrorMsg(Helpers.errorHandler(err) || "Failed to duplicate plan.");
    }
  };

  return (
    <Modal
      title={`Duplicate Plan: ${sourcePlan.name} (${sourcePlan.code})`}
      open={open}
      onCancel={() => {
        form.resetFields();
        setErrorMsg("");
        onClose();
      }}
      onOk={handleDuplicate}
      confirmLoading={isLoading}
      destroyOnClose
      okText="Duplicate as Draft"
      okButtonProps={{ style: { background: PRIMARY } }}
    >
      <Paragraph type="secondary">
        Duplicating a plan copies all feature flags, quota limits, and procurement tier settings into a new
        <Text strong> DRAFT</Text> plan. Commercial price drafts, provider IDs, and existing subscribers are excluded.
      </Paragraph>

      {errorMsg && (
        <Alert
          type="error"
          message={errorMsg}
          showIcon
          closable
          onClose={() => setErrorMsg("")}
          style={{ marginBottom: 16 }}
        />
      )}

      <Form
        form={form}
        layout="vertical"
        initialValues={{
          newCode: `${sourcePlan.code}_COPY`,
          newName: `${sourcePlan.name} (Copy)`,
          description: sourcePlan.description || "",
        }}
      >
        <Form.Item
          name="newCode"
          label="New Plan Code"
          rules={[
            { required: true, message: "New plan code is required" },
            {
              pattern: /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/,
              message: "2–40 alphanumeric characters, hyphens or underscores; start with letter or number.",
            },
          ]}
        >
          <Input maxLength={40} placeholder="e.g. BUSINESS_COPY" />
        </Form.Item>

        <Form.Item
          name="newName"
          label="New Plan Display Name"
          rules={[{ required: true, min: 2, max: 120 }]}
        >
          <Input maxLength={120} placeholder="Display name" />
        </Form.Item>

        <Form.Item name="description" label="Description">
          <Input.TextArea rows={3} maxLength={500} placeholder="Plan description" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
