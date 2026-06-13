import React, { useState } from "react";
import {
  Modal,
  Form,
  Rate,
  Input,
  Switch,
  Typography,
  Alert,
  Space,
  Divider,
  Upload,
  message,
} from "antd";
import { StarFilled } from "@ant-design/icons";
import { useCloseTicketMutation } from "@redux/api/ticketApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;
const BRAND = "#701a40";

const RATE_LABELS = {
  1: "Very Poor",
  2: "Poor",
  3: "Average",
  4: "Good",
  5: "Excellent",
};

export default function CloseTicketModal({ ticket, onClose }) {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [rating, setRating] = useState(0);
  const [fileList, setFileList] = useState([]);

  const [closeTicket, { isLoading }] = useCloseTicketMutation();

  const onFinish = async (values) => {
    try {
      // If files present, submit as FormData to include proofPhotos
      if (fileList.length > 0) {
        const formData = new FormData();
        formData.append("callOutcome", values.callOutcome || "");
        formData.append("workNotes", values.workNotes || "");
        if (values.note) formData.append("note", values.note);
        fileList.forEach(
          (f) =>
            f.originFileObj && formData.append("proofPhotos", f.originFileObj),
        );
        await closeTicket({ id: ticket.id, body: formData }).unwrap();
      } else {
        // Enforce at least one photo for close
        notify("error", {
          message: "At least one proof photo is required to close the ticket",
        });
        return;
      }
      notify("success", { message: "Ticket closed successfully" });
      onClose();
    } catch (err) {
      notify("error", {
        message: "Failed to close ticket",
        description: Helpers.errorHandler(err),
      });
    }
  };

  const MAX_FILES = 5;
  const uploadProps = {
    multiple: true,
    accept: "image/jpeg,image/png",
    fileList,
    showUploadList: false,
    beforeUpload: (file) => {
      if (fileList.length >= MAX_FILES) {
        message.warning(`Max ${MAX_FILES} images`);
        return Upload.LIST_IGNORE;
      }
      if (!["image/jpeg", "image/png"].includes(file.type)) {
        message.error("JPG / PNG only");
        return Upload.LIST_IGNORE;
      }
      if (file.size > 10 * 1024 * 1024) {
        message.error("Each image must be <= 10 MB");
        return Upload.LIST_IGNORE;
      }
      setFileList((p) => [
        ...p,
        { uid: file.uid, originFileObj: file, name: file.name, status: "done" },
      ]);
      return false;
    },
    onRemove: (file) => setFileList((p) => p.filter((f) => f.uid !== file.uid)),
  };

  return (
    <Modal
      open
      title={
        <Space direction="vertical" size={0}>
          <Text strong>Close Ticket</Text>
          <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
            {ticket.ticketNo} — {ticket.issueBrief}
          </Text>
        </Space>
      }
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Close Ticket"
      okButtonProps={{
        loading: isLoading,
        style: { background: BRAND, borderColor: BRAND },
      }}
      width={480}
      destroyOnClose
    >
      <Divider style={{ margin: "12px 0" }} />

      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        initialValues={{ isSelfResolved: false }}
      >
        {/* Rating */}
        <Form.Item
          name="rating"
          label="Vendor / Service Rating"
          rules={[{ required: true, message: "Please provide a rating" }]}
        >
          <Space direction="vertical" size={4} style={{ width: "100%" }}>
            <Rate
              character={<StarFilled />}
              style={{ color: BRAND, fontSize: 28 }}
              onChange={(val) => {
                setRating(val);
                form.setFieldValue("rating", val);
                // Clear reason if rating improved above 3
                if (val > 3) form.setFieldValue("ratingReason", undefined);
              }}
            />
            {rating > 0 && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {RATE_LABELS[rating]}
              </Text>
            )}
          </Space>
        </Form.Item>

        {/* Reason — required when rating ≤ 3 */}
        <Form.Item
          name="ratingReason"
          label="Reason for Rating"
          tooltip="Required when rating is 3 or below"
          rules={[
            {
              validator: (_, value) => {
                if (
                  rating <= 3 &&
                  rating > 0 &&
                  (!value || value.trim().length < 5)
                ) {
                  return Promise.reject(
                    new Error("Please explain the rating (min 5 characters)"),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input.TextArea
            rows={3}
            placeholder={
              rating <= 3 && rating > 0
                ? "Please explain what went wrong…"
                : "Optional — describe your experience"
            }
            maxLength={500}
            showCount
          />
        </Form.Item>

        {/* Note */}
        <Form.Item name="note" label="Closing Note (optional)">
          <Input.TextArea
            rows={2}
            placeholder="Any final notes about resolution…"
            maxLength={500}
          />
        </Form.Item>

        {/* Self-resolved toggle */}
        <Form.Item
          name="isSelfResolved"
          label="Self-Resolved?"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>

        {rating > 0 && rating <= 3 && (
          <Alert
            type="warning"
            showIcon
            message="A reason is required for ratings of 3 or below."
            style={{ borderRadius: 8 }}
          />
        )}

        {/* Proof photos (required) */}
        <div style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>Proof Photos *</div>
          <Upload.Dragger {...uploadProps} style={{ borderRadius: 8 }}>
            <p style={{ margin: 0 }}>
              Click or drag to upload JPG/PNG (max {MAX_FILES})
            </p>
          </Upload.Dragger>
          {fileList.length > 0 && (
            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                marginTop: 10,
              }}
            >
              {fileList.map((f) => (
                <div key={f.uid} style={{ position: "relative" }}>
                  <img
                    src={URL.createObjectURL(f.originFileObj)}
                    alt={f.name}
                    style={{
                      width: 72,
                      height: 72,
                      objectFit: "cover",
                      borderRadius: 8,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setFileList((p) => p.filter((x) => x.uid !== f.uid))
                    }
                    style={{
                      position: "absolute",
                      top: -6,
                      right: -6,
                      width: 18,
                      height: 18,
                      borderRadius: "50%",
                      background: "#ff4d4f",
                      border: "none",
                      color: "#fff",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Form>
    </Modal>
  );
}
