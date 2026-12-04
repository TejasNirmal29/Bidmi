import React from "react";
import { Button, DatePicker, Dropdown, Flex, Typography } from "antd";
import {
  DownloadOutlined,
  DownOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { buildIndiaReportDatePresets } from "./reportDateRange.mjs";

export { rangeToParams } from "./reportDateRange.mjs";

const { RangePicker } = DatePicker;

export default function ReportToolbar({
  range,
  onRangeChange,
  loading,
  onExportCsv,
  onExportExcel,
  onExportPdf,
  onRefresh,
  onClear,
  refreshedAt,
}) {
  const datePresets = buildIndiaReportDatePresets().map(({ label, value }) => ({
    label,
    value: value.map((date) => dayjs(date)),
  }));
  const exportItems = [
    onExportExcel && {
      key: "excel",
      icon: <FileExcelOutlined />,
      label: "Excel (.xlsx)",
      onClick: onExportExcel,
    },
    onExportCsv && {
      key: "csv",
      icon: <FileTextOutlined />,
      label: "CSV (.csv)",
      onClick: onExportCsv,
    },
    onExportPdf && {
      key: "pdf",
      icon: <FilePdfOutlined />,
      label: "PDF (.pdf)",
      onClick: onExportPdf,
    },
  ].filter(Boolean);

  return (
    <Flex
      justify="space-between"
      align="center"
      wrap="wrap"
      gap={12}
      className="buyer-reports-toolbar"
      style={{ marginBottom: 18 }}
    >
      <Flex align="center" wrap="wrap" gap={8}>
        <RangePicker
          value={range}
          onChange={onRangeChange}
          allowClear
          format="DD MMM YYYY"
          presets={datePresets}
          aria-label="Filter reports by date range"
        />
        {range && onClear ? (
          <Button type="text" onClick={onClear} disabled={loading}>
            Clear filters
          </Button>
        ) : null}
        {refreshedAt ? (
          <Typography.Text type="secondary" className="buyer-reports-updated">
            Refreshed {dayjs(refreshedAt).format("DD MMM YYYY, h:mm A")}
          </Typography.Text>
        ) : null}
      </Flex>
      <Flex align="center" gap={8}>
        {onRefresh ? (
          <Button onClick={onRefresh} loading={loading} aria-label="Refresh reports">
            Refresh
          </Button>
        ) : null}
        {exportItems.length > 0 ? (
          <Dropdown menu={{ items: exportItems }} trigger={["click"]} disabled={loading}>
            <Button type="primary" icon={<DownloadOutlined />} loading={loading}>
              Export <DownOutlined />
            </Button>
          </Dropdown>
        ) : null}
      </Flex>
    </Flex>
  );
}
