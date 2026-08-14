import React from "react";
import { Card } from "antd";
import AppTable from "@components/common/AppTable";

export default function ReportTable({ title, columns, dataSource, rowKey, exportable, onExport }) {
  return (
    <Card
      title={title}
      size="small"
      style={{ borderRadius: 12, marginBottom: 16 }}
      extra={
        exportable && onExport ? (
          <button
            type="button"
            onClick={onExport}
            style={{
              border: "none",
              background: "none",
              color: "#701a40",
              cursor: "pointer",
            }}
          >
            Export
          </button>
        ) : null
      }
    >
      <AppTable
        size="small"
        rowKey={rowKey}
        columns={columns}
        dataSource={dataSource}
        pagination={{ pageSize: 8, showSizeChanger: false }}
        scroll={{ x: true }}
      />
    </Card>
  );
}
