import React from "react";
import { Button, DatePicker, Flex, Space } from "antd";
import {
  DownloadOutlined,
  FileExcelOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";

const { RangePicker } = DatePicker;

export default function ReportToolbar({
  range,
  onRangeChange,
  onRefresh,
  loading,
  onExportCsv,
  onExportExcel,
}) {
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
      <Space wrap>
        <Button icon={<ReloadOutlined />} onClick={onRefresh} loading={loading}>
          Refresh
        </Button>
        {onExportCsv ? (
          <Button icon={<DownloadOutlined />} onClick={onExportCsv}>
            Export CSV
          </Button>
        ) : null}
        {onExportExcel ? (
          <Button icon={<FileExcelOutlined />} onClick={onExportExcel}>
            Export Excel
          </Button>
        ) : null}
      </Space>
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
