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
  SafetyOutlined,
  WalletOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency } from "@utils/buyer/format";
import { formatBudgetPeriod } from "@utils/buyer/budget";

const { Text } = Typography;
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
  // Unmatched + tracking on → backend auto-creates a year budget sized to this PO.
  const willAutoCreate = !matched && mode === "commit";
  const canDeduct = mode === "commit" || mode === "spend" || matched;
  const available = matched
    ? Number(line?.balances?.available ?? 0)
    : willAutoCreate
      ? amount
      : 0;
  const afterCommit = available - amount;
  const overBudget = matched
    ? Boolean(preview?.overBudget)
    : false;

  useEffect(() => {
    if (!open) return;
    setDeduct(true);
    setAckOverBudget(false);
    setNote("");
  }, [open, canDeduct, preview?.matched]);

  const progressPercent = useMemo(() => {
    const planned = matched ? Number(line?.planned ?? 0) : willAutoCreate ? amount : 0;
    if (!planned) return 0;
    const used = planned - Math.max(0, afterCommit);
    return Math.min(100, Math.round((used / planned) * 100));
  }, [line?.planned, afterCommit, matched, willAutoCreate, amount]);

  const handleOk = () => {
    onConfirm?.({
      deduct: mode === "commit" ? deduct : undefined,
      finalizeSpend: mode === "spend" ? deduct : undefined,
      acknowledgeOverBudget:
        overBudget && deduct ? ackOverBudget : undefined,
      note: note.trim() || undefined,
    });
  };

  const okDisabled =
    loading ||
    okDisabledProp ||
    (mode === "commit" && deduct && overBudget && !ackOverBudget) ||
    (mode === "spend" && preview?.status === "SPENT");

  // When tracking is off and unmatched, show full negative; when tracking on, show post-create.
  const displayAvailable =
    willAutoCreate && !deduct ? 0 : available;
  const displayAfter =
    mode === "commit"
      ? (willAutoCreate && !deduct ? -amount : afterCommit)
      : displayAvailable - Number(preview?.committedAmount ?? amount);
  const afterValue = displayAfter;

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
          type={deduct ? "info" : "warning"}
          showIcon
          icon={deduct ? <SafetyOutlined /> : <WarningOutlined />}
          style={{ marginBottom: 20, borderRadius: 10 }}
          message={
            deduct
              ? "No budget yet — will create on send"
              : "No budgetary added"
          }
          description={
            deduct ? (
              <span>
                A year budget for this RFQ&apos;s department/category will be
                created automatically (planned = PO amount), then reserved.
                Turn off tracking to send without a budget, or{" "}
                <Link to={BUYER_ROUTES.createBudget}>create one manually</Link>.
              </span>
            ) : (
              <span>
                Tracking is off. Available stays{" "}
                <Text strong>{formatCurrency(0, currency)}</Text>
                {" "}and impact is fully negative. Turn tracking on to auto-create
                and reserve, or{" "}
                <Link to={BUYER_ROUTES.createBudget}>create a budget first</Link>.
              </span>
            )
          }
        />
      ) : null}

      {mode === "commit" || (matched && line) ? (
        <div
          style={{
            marginBottom: 20,
            padding: "16px 16px 12px",
            borderRadius: 12,
            background: afterValue < 0
              ? "linear-gradient(135deg, #fff2f0 0%, #fff1f0 100%)"
              : "linear-gradient(135deg, #f6f8ff 0%, #f0f5ff 100%)",
            border: `1px solid ${afterValue < 0 ? "#ffccc7" : "#d6e4ff"}`,
          }}
        >
          {matched && line ? (
            <Flex align="center" gap={8} style={{ marginBottom: 12 }}>
              <SafetyOutlined style={{ color: "#1677ff" }} />
              <Text strong>{line.department}</Text>
              <Text type="secondary">·</Text>
              <Text>{line.category}</Text>
              <Text type="secondary">·</Text>
              <Tag style={{ margin: 0 }}>{formatBudgetPeriod(line)}</Tag>
            </Flex>
          ) : (
            <Flex align="center" gap={8} style={{ marginBottom: 12 }}>
              {deduct ? (
                <SafetyOutlined style={{ color: "#1677ff" }} />
              ) : (
                <WarningOutlined style={{ color: "#cf1322" }} />
              )}
              <Text strong style={{ color: deduct ? undefined : "#cf1322" }}>
                {deduct
                  ? "Will auto-create budget (planned seeded from PO amount)"
                  : "No budget line — showing negative impact"}
              </Text>
            </Flex>
          )}

          <Flex gap={8} wrap="wrap" style={{ marginBottom: matched || willAutoCreate ? 12 : 0 }}>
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
              value={formatCurrency(displayAvailable, currency)}
              color={displayAvailable > 0 ? "#52c41a" : "#ff4d4f"}
              tooltip={
                matched
                  ? "Budget available before this action"
                  : deduct
                    ? "Projected available after auto-creating the budget"
                    : "No budgetary added — available is 0"
              }
            />
            <StatBlock
              icon={afterValue < 0 ? <WarningOutlined /> : <SafetyOutlined />}
              label={mode === "commit" ? "After send" : "After spend"}
              value={formatCurrency(afterValue, currency)}
              color={afterValue < 0 ? "#ff4d4f" : "#52c41a"}
              tooltip={
                matched
                  ? mode === "commit"
                    ? "Remaining budget after reserving PO amount"
                    : "Remaining budget after finalizing spend"
                  : deduct
                    ? "Remaining after auto-create + reserve (typically 0)"
                    : "Full PO amount as negative because no budget exists"
              }
            />
          </Flex>

          {(matched && line) || (willAutoCreate && deduct) ? (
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
                  afterValue < 0
                    ? { from: "#ff4d4f", to: "#cf1322" }
                    : progressPercent > 80
                      ? { from: "#faad14", to: "#d48806" }
                      : { from: "#52c41a", to: "#389e0d" }
                }
                trailColor="#e8e8e8"
                style={{ marginBottom: 0 }}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {willAutoCreate && !deduct ? (
        <Alert
          type="error"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginBottom: 16, borderRadius: 10 }}
          message={
            <Text strong style={{ color: "#cf1322" }}>
              Negative impact {formatCurrency(Math.abs(amount), currency)}
              {" "}(no budgetary added)
            </Text>
          }
          description="Turn on “Track against budget” to auto-create a department budget and reserve this PO."
        />
      ) : null}

      {overBudget && deduct && matched ? (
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
                    {mode === "spend"
                      ? "Record spend"
                      : willAutoCreate
                        ? "Create budget & track"
                        : "Track against budget"}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {mode === "spend"
                      ? "Finalize this PO as actual spend in the budget ledger"
                      : willAutoCreate
                        ? "Auto-create a year budget seeded from this PO amount, then reserve"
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
