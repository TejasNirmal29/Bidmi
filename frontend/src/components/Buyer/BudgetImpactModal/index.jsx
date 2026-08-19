import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Checkbox,
  Flex,
  Input,
  Modal,
  Progress,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  DollarOutlined,
  InfoCircleOutlined,
  SafetyOutlined,
  WalletOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency } from "@utils/buyer/format";
import { formatBudgetPeriod } from "@utils/buyer/budget";

const { Text, Title } = Typography;
const { TextArea } = Input;

function StatBlock({ icon, label, value, color, tooltip }) {
  const content = (
    <Flex
      vertical
      align="center"
      gap={4}
      style={{
        flex: 1,
        minWidth: 100,
        padding: "12px 8px",
        borderRadius: 10,
        background: color ? `${color}08` : "#fafafa",
        border: `1px solid ${color ? `${color}30` : "#f0f0f0"}`,
      }}
    >
      <span style={{ fontSize: 20, color: color || "#8c8c8c" }}>{icon}</span>
      <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 }}>
        {label}
      </Text>
      <Text strong style={{ fontSize: 16, color: color || undefined }}>
        {value}
      </Text>
    </Flex>
  );
  if (tooltip) return <Tooltip title={tooltip}>{content}</Tooltip>;
  return content;
}

export default function BudgetImpactModal({
  open,
  mode = "commit",
  title,
  okText,
  loading = false,
  preview,
  poAmount,
  currency = "INR",
  topContent,
  okDisabled: okDisabledProp,
  onCancel,
  onConfirm,
}) {
  const [deduct, setDeduct] = useState(true);
  const [ackOverBudget, setAckOverBudget] = useState(false);
  const [note, setNote] = useState("");

  const matched = Boolean(preview?.matched && preview?.line);
  const line = preview?.line;
  const amount = Number(preview?.amount ?? poAmount ?? 0);
  const available = Number(line?.balances?.available ?? 0);
  const afterCommit = available - amount;
  const overBudget = Boolean(preview?.overBudget);
  const canDeduct = matched || mode === "spend";

  useEffect(() => {
    if (!open) return;
    setDeduct(canDeduct);
    setAckOverBudget(false);
    setNote("");
  }, [open, canDeduct, preview?.matched]);

  const progressPercent = useMemo(() => {
    if (!line?.planned) return 0;
    const used = Number(line.planned) - Math.max(0, afterCommit);
    return Math.min(100, Math.round((used / Number(line.planned)) * 100));
  }, [line?.planned, afterCommit]);

  const handleOk = () => {
    onConfirm?.({
      deduct: mode === "commit" ? deduct : undefined,
      finalizeSpend: mode === "spend" ? deduct : undefined,
      acknowledgeOverBudget: overBudget ? ackOverBudget : undefined,
      note: note.trim() || undefined,
    });
  };

  const okDisabled =
    loading ||
    okDisabledProp ||
    (mode === "commit" && deduct && overBudget && !ackOverBudget) ||
    (mode === "spend" && preview?.status === "SPENT");

  const afterValue = mode === "commit" ? afterCommit : available - (Number(preview?.committedAmount ?? amount));

  return (
    <Modal
      title={
        <Flex align="center" gap={8}>
          <WalletOutlined style={{ fontSize: 18, color: "#1677ff" }} />
          <span>{title ?? (mode === "spend" ? "Finalize budget spend" : "Send purchase order")}</span>
        </Flex>
      }
      open={open}
      onCancel={onCancel}
      onOk={handleOk}
      okText={okText ?? (mode === "spend" ? "Confirm delivery" : "Confirm and send")}
      confirmLoading={loading}
      okButtonProps={{
        disabled: okDisabled,
        type: "primary",
        size: "large",
        style: { minWidth: 160 },
      }}
      cancelButtonProps={{ size: "large" }}
      width={620}
      styles={{ body: { paddingTop: 16 } }}
    >
      {topContent}

      {!matched && mode === "commit" ? (
        <Alert
          type="info"
          showIcon
          icon={<InfoCircleOutlined />}
          style={{ marginBottom: 20, borderRadius: 10 }}
          message="No matching budget found"
          description={
            <span>
              No department budget matches this PO's category and period. You can send
              without budget tracking, or{" "}
              <Link to={BUYER_ROUTES.createBudget}>create a budget first</Link>.
            </span>
          }
        />
      ) : null}

      {matched && line ? (
        <div
          style={{
            marginBottom: 20,
            padding: "16px 16px 12px",
            borderRadius: 12,
            background: "linear-gradient(135deg, #f6f8ff 0%, #f0f5ff 100%)",
            border: "1px solid #d6e4ff",
          }}
        >
          <Flex align="center" gap={8} style={{ marginBottom: 12 }}>
            <SafetyOutlined style={{ color: "#1677ff" }} />
            <Text strong>{line.department}</Text>
            <Text type="secondary">·</Text>
            <Text>{line.category}</Text>
            <Text type="secondary">·</Text>
            <Tag style={{ margin: 0 }}>{formatBudgetPeriod(line)}</Tag>
          </Flex>

          <Flex gap={8} wrap="wrap" style={{ marginBottom: 12 }}>
            <StatBlock
              icon={<DollarOutlined />}
              label="PO Amount"
              value={formatCurrency(amount, currency)}
              color="#1677ff"
              tooltip="Amount on this purchase order"
            />
            <StatBlock
              icon={<WalletOutlined />}
              label="Available"
              value={formatCurrency(available, currency)}
              color={available > 0 ? "#52c41a" : "#ff4d4f"}
              tooltip="Budget available before this action"
            />
            <StatBlock
              icon={afterValue < 0 ? <WarningOutlined /> : <SafetyOutlined />}
              label={mode === "commit" ? "After send" : "After spend"}
              value={formatCurrency(afterValue, currency)}
              color={afterValue < 0 ? "#ff4d4f" : "#52c41a"}
              tooltip={mode === "commit"
                ? "Remaining budget after reserving PO amount"
                : "Remaining budget after finalizing spend"}
            />
          </Flex>

          <div style={{ padding: "0 4px" }}>
            <Flex justify="space-between" style={{ marginBottom: 4 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Budget utilization
              </Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {progressPercent}%
              </Text>
            </Flex>
            <Progress
              percent={progressPercent}
              showInfo={false}
              size={["100%", 8]}
              strokeColor={
                afterCommit < 0
                  ? { from: "#ff4d4f", to: "#cf1322" }
                  : progressPercent > 80
                    ? { from: "#faad14", to: "#d48806" }
                    : { from: "#52c41a", to: "#389e0d" }
              }
              trailColor="#e8e8e8"
              style={{ marginBottom: 0 }}
            />
          </div>
        </div>
      ) : null}

      {overBudget && deduct ? (
        <Alert
          type="error"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginBottom: 16, borderRadius: 10 }}
          message={
            <Text strong style={{ color: "#cf1322" }}>
              Exceeds budget by {formatCurrency(Math.abs(afterCommit), currency)}
            </Text>
          }
          description={
            <div style={{ marginTop: 8 }}>
              <Checkbox
                checked={ackOverBudget}
                onChange={(event) => setAckOverBudget(event.target.checked)}
              >
                <Text>I acknowledge this exceeds the available budget and want to proceed</Text>
              </Checkbox>
            </div>
          }
        />
      ) : null}

      <div
        style={{
          padding: "14px 16px",
          borderRadius: 10,
          background: deduct ? "#f6ffed" : "#fafafa",
          border: `1px solid ${deduct ? "#b7eb8f" : "#f0f0f0"}`,
          transition: "all 0.2s ease",
        }}
      >
        {canDeduct ? (
          <Flex vertical gap={12}>
            <Flex align="center" justify="space-between">
              <Space size={10}>
                <Switch
                  checked={deduct}
                  onChange={setDeduct}
                  style={{ flexShrink: 0 }}
                />
                <div>
                  <Text strong style={{ display: "block" }}>
                    {mode === "spend" ? "Record spend" : "Track against budget"}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {mode === "spend"
                      ? "Finalize this PO as actual spend in the budget ledger"
                      : "Reserve the PO amount from the matched budget line"}
                  </Text>
                </div>
              </Space>
            </Flex>
            {deduct ? (
              <TextArea
                rows={2}
                maxLength={500}
                placeholder="Add an optional note (e.g. PO purpose, approval reference)..."
                value={note}
                onChange={(event) => setNote(event.target.value)}
                style={{ borderRadius: 8 }}
              />
            ) : null}
          </Flex>
        ) : null}
      </div>

      {mode === "spend" && preview?.status === "SPENT" ? (
        <Alert
          type="success"
          showIcon
          style={{ marginTop: 16, borderRadius: 10 }}
          message="Spend already recorded"
          description="Budget spend for this PO has already been finalized. No further deduction will occur."
        />
      ) : null}
    </Modal>
  );
}
