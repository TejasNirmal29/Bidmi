import React, { useState } from "react";
import { Button, DatePicker, Popover, Select, Space, Typography } from "antd";
import { DownloadOutlined } from "@ant-design/icons";

const { Text, Title } = Typography;

const FORMAT_OPTIONS = [
  { value: "xlsx", label: "XLSX" },
  { value: "csv", label: "CSV" },
  { value: "pdf", label: "PDF" },
];

export default function ExportPopoverButton({
  title = "Export report",
  subtitle = "Select a date range and format.",
  loading = false,
  formats = FORMAT_OPTIONS,
  showDateRange = true,
  onDownload,
}) {
  const [open, setOpen] = useState(false);
  const [fromDate, setFromDate] = useState(null);
  const [toDate, setToDate] = useState(null);
  const [format, setFormat] = useState(formats[0]?.value || "xlsx");

  const handleDownload = () => {
    onDownload?.({
      fromDate: fromDate ? fromDate.startOf("day").toISOString() : undefined,
      toDate: toDate ? toDate.endOf("day").toISOString() : undefined,
      format,
    });
    setOpen(false);
  };

  const content = (
    <div style={{ width: showDateRange ? 320 : 240, padding: 4 }}>
      <Title level={5} style={{ margin: 0 }}>
        {title}
      </Title>
      <Text type="secondary" style={{ display: "block", marginBottom: 14, fontSize: 13 }}>
        {subtitle}
      </Text>
      {showDateRange ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
          <div>
            <Text style={{ display: "block", marginBottom: 4, fontSize: 12, fontWeight: 500 }}>
              From
            </Text>
            <DatePicker
              value={fromDate}
              onChange={setFromDate}
              placeholder="From date"
              format="DD MMM YYYY"
              getPopupContainer={(trigger) => trigger.parentElement}
              style={{ width: "100%", borderRadius: 8 }}
            />
          </div>
          <div>
            <Text style={{ display: "block", marginBottom: 4, fontSize: 12, fontWeight: 500 }}>
              To
            </Text>
            <DatePicker
              value={toDate}
              onChange={setToDate}
              placeholder="To date"
              format="DD MMM YYYY"
              getPopupContainer={(trigger) => trigger.parentElement}
              style={{ width: "100%", borderRadius: 8 }}
            />
          </div>
        </div>
      ) : null}
      <div style={{ marginBottom: 16 }}>
        <Text style={{ display: "block", marginBottom: 4, fontSize: 12, fontWeight: 500 }}>
          Format
        </Text>
        <Select
          value={format}
          onChange={setFormat}
          options={formats}
          getPopupContainer={(trigger) => trigger.parentElement}
          style={{ width: "100%" }}
        />
      </div>
      <Button
        type="primary"
        icon={<DownloadOutlined />}
        loading={loading}
        onClick={handleDownload}
        block
        style={{
          background: "#701a40",
          borderColor: "#701a40",
          borderRadius: 8,
          height: 38,
          fontWeight: 500,
        }}
      >
        Download
      </Button>
    </div>
  );

  return (
    <Popover
      content={content}
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
    >
      <Button
        type="primary"
        icon={<DownloadOutlined />}
        loading={loading}
        style={{
          background: "#701a40",
          borderColor: "#701a40",
          borderRadius: 8,
          fontWeight: 500,
        }}
      >
        Export
      </Button>
    </Popover>
  );
}
