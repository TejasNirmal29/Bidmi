import React, { useEffect, useState } from "react";
import { Button, Card, Col, Flex, Input, Row, Space, Table, Typography } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { useNotifier } from "@components/NotificationProvider";
import rfqOptionsAPI, { clearRfqFormOptionsCache } from "@services/rfqOptionsApi";
import Helpers from "@helpers/common";

const { Text } = Typography;

function OptionTable({ title, hint, values, onChange, selected, onSelect, addLabel }) {
  const [draft, setDraft] = useState("");

  const addItem = () => {
    const next = draft.trim();
    if (!next) return;
    const exists = values.some(
      (item) => item.toLowerCase() === next.toLowerCase(),
    );
    if (!exists) onChange([...values, next]);
    setDraft("");
  };

  return (
    <Card title={title} style={{ borderRadius: 12 }}>
      <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
        {hint}
      </Text>
      <Table
        size="small"
        rowKey="name"
        pagination={false}
        dataSource={values.map((name) => ({ name }))}
        onRow={
          onSelect
            ? (row) => ({
                onClick: () => onSelect(row.name),
                style: {
                  cursor: "pointer",
                  background:
                    selected === row.name ? "rgba(15, 118, 110, 0.08)" : undefined,
                },
              })
            : undefined
        }
        columns={[
          {
            title: "Name",
            dataIndex: "name",
          },
          {
            title: "",
            width: 90,
            render: (_, row) => (
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={values.length <= 1}
                onClick={(event) => {
                  event.stopPropagation();
                  onChange(values.filter((item) => item !== row.name));
                }}
              >
                Remove
              </Button>
            ),
          },
        ]}
      />
      <Flex gap={8} style={{ marginTop: 12 }}>
        <Input
          placeholder={addLabel || "Add a new item"}
          value={draft}
          maxLength={100}
          onChange={(e) => setDraft(e.target.value)}
          onPressEnter={addItem}
        />
        <Button icon={<PlusOutlined />} onClick={addItem}>
          Add
        </Button>
      </Flex>
    </Card>
  );
}

export default function RfqListsPanel() {
  const notify = useNotifier();
  const [departments, setDepartments] = useState([]);
  const [departmentCategories, setDepartmentCategories] = useState({});
  const [selectedDept, setSelectedDept] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        clearRfqFormOptionsCache();
        const [departmentOptions, map] = await Promise.all([
          rfqOptionsAPI.getDepartments(),
          rfqOptionsAPI.getDepartmentCategories(),
        ]);
        if (!active) return;
        const deptNames = (departmentOptions ?? []).map((item) => item.value ?? item);
        setDepartments(deptNames);
        setDepartmentCategories(map ?? {});
        setSelectedDept(deptNames[0] ?? null);
      } catch (error) {
        notify("error", {
          message: "Failed to load lists",
          description: Helpers.errorHandler(error),
        });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [notify]);

  const selectedCategories = selectedDept
    ? departmentCategories[selectedDept] ?? []
    : [];

  const handleDepartmentsChange = (next) => {
    setDepartments(next);
    setDepartmentCategories((prev) => {
      const map = { ...prev };
      for (const department of next) {
        if (!map[department]) map[department] = [];
      }
      for (const key of Object.keys(map)) {
        if (!next.includes(key)) delete map[key];
      }
      return map;
    });
    if (!next.includes(selectedDept)) {
      setSelectedDept(next[0] ?? null);
    }
  };

  const handleCategoriesChange = (next) => {
    if (!selectedDept) return;
    setDepartmentCategories((prev) => ({
      ...prev,
      [selectedDept]: next,
    }));
  };

  const save = async () => {
    const emptyDept = departments.find(
      (department) => !(departmentCategories[department] ?? []).length,
    );
    if (emptyDept) {
      notify("error", {
        message: `Add categories for ${emptyDept}`,
        description: "Every department needs at least one of its own categories.",
      });
      setSelectedDept(emptyDept);
      return;
    }
    setSaving(true);
    try {
      const saved = await rfqOptionsAPI.updateRfqLists({
        departments,
        departmentCategories,
      });
      setDepartments(saved.departments ?? departments);
      setDepartmentCategories(saved.departmentCategories ?? departmentCategories);
      notify("success", {
        message: "Lists saved",
        description: "Each department now has its own categories.",
      });
    } catch (error) {
      notify("error", {
        message: "Save failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <OptionTable
            title="Departments"
            hint="Separate list. Select a department to manage the categories that belong to it."
            values={loading ? [] : departments}
            selected={selectedDept}
            onSelect={setSelectedDept}
            onChange={handleDepartmentsChange}
            addLabel="Add a department"
          />
        </Col>
        <Col xs={24} md={12}>
          <OptionTable
            title={
              selectedDept
                ? `Categories · ${selectedDept}`
                : "Categories"
            }
            hint={
              selectedDept
                ? `These categories belong to ${selectedDept} only. They are not a shared list.`
                : "Select a department first, then add categories for it."
            }
            values={loading || !selectedDept ? [] : selectedCategories}
            onChange={handleCategoriesChange}
            addLabel="Add a category"
          />
        </Col>
      </Row>
      <Button type="primary" loading={saving} onClick={save}>
        Save lists
      </Button>
    </Space>
  );
}
