import React, { useState } from "react";
import { Button, Select, Space, Typography } from "antd";

export default function OrganizationSelection({ organizations, onSelect, onCancel, loading }) {
  const [selected, setSelected] = useState();
  return (
    <Space direction="vertical" style={{ width: "100%", marginBottom: 20 }}>
      <Typography.Title level={5}>Choose an organization</Typography.Title>
      <Typography.Text>These accounts match your sign-in details.</Typography.Text>
      <Select
        aria-label="Organization"
        placeholder="Select an organization"
        value={selected}
        onChange={setSelected}
        style={{ width: "100%" }}
        options={organizations.map((org) => ({
          value: org.id,
          label: organizations.some((other) => other.id !== org.id && other.name === org.name)
            ? `${org.name} (${org.id.slice(-8)})`
            : org.name,
        }))}
      />
      <Space>
        <Button type="primary" disabled={!selected} loading={loading} onClick={() => onSelect(selected)}>
          Continue
        </Button>
        <Button onClick={onCancel}>Back</Button>
      </Space>
    </Space>
  );
}
