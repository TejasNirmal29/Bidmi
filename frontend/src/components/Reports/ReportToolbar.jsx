import React from "react";
import { Button, DatePicker, Dropdown, Flex } from "antd";
import {
  DownloadOutlined,
  DownOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FileTextOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

const { RangePicker } = DatePicker;

export default function ReportToolbar({
  range,
  onRangeChange,
  loading,
  onExportCsv,
  onExportExcel,
  onExportPdf,
}) {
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
    <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
      <RangePicker
        value={range}
        onChange={onRangeChange}
        allowClear
        format="DD MMM YYYY"
        presets={[
          { label: "Last 30 days", value: [dayjs().subtract(30, "day"), dayjs()] },
          { label: "Last 90 days", value: [dayjs().subtract(90, "day"), dayjs()] },
          { label: "This year", value: [dayjs().startOf("year"), dayjs()] },
        ]}
      />
      {exportItems.length > 0 ? (
        <Dropdown menu={{ items: exportItems }} trigger={["click"]} disabled={loading}>
          <Button icon={<DownloadOutlined />} loading={loading}>
            Export <DownOutlined />
          </Button>
        </Dropdown>
      ) : null}
    </Flex>
  );
}

export function rangeToParams(range) {
  if (!range?.[0] || !range?.[1]) return {};
  return {
    fromDate: range[0].startOf("day").toISOString(),
    toDate: range[1].endOf("day").toISOString(),
  };
}
