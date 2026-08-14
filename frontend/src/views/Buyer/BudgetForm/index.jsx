import React, { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  Checkbox,
  Col,
  Flex,
  Form,
  InputNumber,
  Row,
  Select,
  Space,
  Table,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import rfqOptionsAPI from "@services/rfqOptionsApi";
import { BUYER_ROUTES } from "@constants/buyer";
import Helpers from "@helpers/common";
import { CURRENCIES } from "@constants/buyer";
import { currencySymbol, formatCurrency } from "@utils/buyer/format";
import {
  BUDGET_MONTHS,
  budgetYearOptions,
  groupBudgetsByDepartmentYear,
  splitYearAcrossMonths,
} from "@utils/buyer/budget";
import { categoriesForDepartment } from "@utils/buyer/rfqLists";
import {
  useCreateBudgetMutation,
  useListBudgetsQuery,
  useUpdateBudgetMutation,
} from "@redux/features/bid/bidApi";

const { Text } = Typography;

function emptyAmounts(categories) {
  return Object.fromEntries(categories.map((category) => [category, undefined]));
}

function linesFromAmounts(categories, amounts) {
  return categories.map((category) => ({
    category,
    amount: Number(amounts?.[category] ?? 0),
  }));
}

const amountRule = {
  validator: (_, value) =>
    value === null || value === undefined || value === ""
      ? Promise.reject(new Error("Enter an amount. Zero is allowed."))
      : Promise.resolve(),
};

function AmountInput({ currency, ...props }) {
  return (
    <InputNumber
      min={0}
      style={{ width: "100%" }}
      placeholder="0"
      addonBefore={currencySymbol(currency)}
      {...props}
    />
  );
}

export default function BudgetForm() {
  const notify = useNotifier();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { skipQuery, profileLoading, canCreateRfq } = useBuyerAuth();
  const [form] = Form.useForm();
  const selectedDepartment = Form.useWatch("department", form);
  const currency = Form.useWatch("currency", form) || "INR";
  const yearAmounts = Form.useWatch("yearAmounts", form) ?? {};
  const monthAmounts = Form.useWatch("monthAmounts", form) ?? {};
  const [departments, setDepartments] = useState([]);
  const [departmentCategories, setDepartmentCategories] = useState({});
  const [currencies, setCurrencies] = useState(
    CURRENCIES.map((value) => ({ value, label: value })),
  );
  const [includeMonth, setIncludeMonth] = useState(false);
  const hydratedRef = useRef(false);
  const currentYear = new Date().getFullYear();
  const categories = useMemo(
    () => categoriesForDepartment(departmentCategories, selectedDepartment),
    [departmentCategories, selectedDepartment],
  );

  const { data: budgets = [], isLoading: loadingBudget } = useListBudgetsQuery(
    {},
    { skip: skipQuery },
  );
  const editingRow = isEdit ? budgets.find((row) => row.id === id) : null;
  const yearBudgetId = editingRow
    ? groupBudgetsByDepartmentYear(budgets).find(
        (group) =>
          group.department.toLowerCase() === editingRow.department.toLowerCase() &&
          group.year === editingRow.year,
      )?.yearBudget?.id || editingRow.id
    : undefined;

  const [createBudget, { isLoading: creating }] = useCreateBudgetMutation();
  const [updateBudget, { isLoading: updating }] = useUpdateBudgetMutation();

  useEffect(() => {
    let active = true;
    Promise.all([
      rfqOptionsAPI.getDepartments(),
      rfqOptionsAPI.getDepartmentCategories(),
      rfqOptionsAPI.getCurrencies(),
    ]).then(([deptRows, map, currencyRows]) => {
      if (!active) return;
      setDepartments((deptRows ?? []).map((item) => item.value ?? item));
      setDepartmentCategories(map ?? {});
      if (currencyRows?.length) setCurrencies(currencyRows);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    hydratedRef.current = false;
  }, [id]);

  useEffect(() => {
    if (!departments.length) return;
    if (isEdit) {
      if (!editingRow || hydratedRef.current) return;
      hydratedRef.current = true;
      const editingGroup = groupBudgetsByDepartmentYear(budgets).find(
        (group) =>
          group.department.toLowerCase() === editingRow.department.toLowerCase() &&
          group.year === editingRow.year,
      );
      const deptCategories = categoriesForDepartment(
        departmentCategories,
        editingRow.department,
      );
      const yearLines = editingGroup?.yearBudget?.lines ?? [];
      const yearValues = emptyAmounts(deptCategories);
      for (const line of yearLines) yearValues[line.category] = line.amount;

      const months = {};
      const hasMonths = (editingGroup?.months ?? []).length > 0;
      setIncludeMonth(hasMonths);
      for (const month of BUDGET_MONTHS) {
        const row = (editingGroup?.months ?? []).find((item) => item.month === month.value);
        months[month.value] = emptyAmounts(deptCategories);
        for (const line of row?.lines ?? []) {
          months[month.value][line.category] = line.amount;
        }
      }

      form.setFieldsValue({
        department: editingRow.department,
        year: editingRow.year,
        currency: editingRow.currency || editingGroup?.currency || "INR",
        yearAmounts: yearValues,
        monthAmounts: months,
      });
      return;
    }
    const department = form.getFieldValue("department") || departments[0];
    const deptCategories = categoriesForDepartment(departmentCategories, department);
    form.setFieldsValue({
      department,
      year: form.getFieldValue("year") || currentYear,
      currency: form.getFieldValue("currency") || currencies[0]?.value || "INR",
      yearAmounts: form.getFieldValue("yearAmounts") || emptyAmounts(deptCategories),
      monthAmounts:
        form.getFieldValue("monthAmounts") ||
        Object.fromEntries(
          BUDGET_MONTHS.map((month) => [month.value, emptyAmounts(deptCategories)]),
        ),
    });
  }, [isEdit, editingRow?.id, departmentCategories, departments, currencies, form, currentYear, budgets]);

  if (!skipQuery && !profileLoading && !canCreateRfq) {
    return <Navigate to={BUYER_ROUTES.budgets} replace />;
  }

  const applyDepartment = (department) => {
    const nextCategories = categoriesForDepartment(departmentCategories, department);
    form.setFieldsValue({
      department,
      yearAmounts: emptyAmounts(nextCategories),
      monthAmounts: Object.fromEntries(
        BUDGET_MONTHS.map((month) => [month.value, emptyAmounts(nextCategories)]),
      ),
    });
  };

  const splitEqually = () => {
    const nextMonths = {};
    for (const month of BUDGET_MONTHS) nextMonths[month.value] = {};
    for (const category of categories) {
      const parts = splitYearAcrossMonths(yearAmounts[category]);
      BUDGET_MONTHS.forEach((month, index) => {
        nextMonths[month.value][category] = parts[index];
      });
    }
    form.setFieldsValue({ monthAmounts: nextMonths });
    setIncludeMonth(true);
  };

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      const yearLines = linesFromAmounts(categories, values.yearAmounts);
      if (!categories.length) {
        notify("error", { message: "This department has no categories" });
        return;
      }

      const payload = {
        department: values.department,
        year: values.year,
        currency: values.currency || "INR",
        includeMonth,
        yearLines,
      };

      if (includeMonth) {
        const monthLines = {};
        for (const month of BUDGET_MONTHS) {
          monthLines[month.value] = linesFromAmounts(
            categories,
            values.monthAmounts?.[month.value],
          );
        }
        for (const category of categories) {
          const yearAmount = Number(values.yearAmounts?.[category] ?? 0);
          const monthSum = BUDGET_MONTHS.reduce(
            (sum, month) =>
              sum + Number(values.monthAmounts?.[month.value]?.[category] ?? 0),
            0,
          );
          if (Math.abs(monthSum - yearAmount) > 0.01) {
            notify("error", {
              message: `Monthly amounts for ${category} must add up to the year total`,
              description: `${formatCurrency(monthSum, values.currency)} vs year ${formatCurrency(yearAmount, values.currency)}`,
            });
            return;
          }
        }
        payload.monthLines = monthLines;
      }

      if (isEdit) {
        await updateBudget({ id: yearBudgetId, ...payload }).unwrap();
        notify("success", { message: "Budget updated" });
      } else {
        await createBudget(payload).unwrap();
        notify("success", { message: "Budget added" });
      }
      navigate(BUYER_ROUTES.budgets);
    } catch (error) {
      if (error?.errorFields) return;
      notify("error", {
        message: "Failed to save budget",
        description: Helpers.errorHandler(error?.data ?? error),
      });
    }
  };

  const monthColumns = [
    {
      title: "Category",
      dataIndex: "category",
      fixed: "left",
      width: 160,
    },
    ...BUDGET_MONTHS.map((month) => ({
      title: month.label.slice(0, 3),
      key: month.value,
      width: 130,
      render: (_, record) => (
        <Form.Item
          name={["monthAmounts", month.value, record.category]}
          style={{ marginBottom: 0 }}
          rules={[amountRule]}
        >
          <AmountInput currency={currency} />
        </Form.Item>
      ),
    })),
    {
      title: "Sum",
      key: "sum",
      width: 120,
      render: (_, record) => {
        const yearAmount = Number(yearAmounts[record.category] ?? 0);
        const monthSum = BUDGET_MONTHS.reduce(
          (sum, month) =>
            sum + Number(monthAmounts?.[month.value]?.[record.category] ?? 0),
          0,
        );
        const matches = Math.abs(monthSum - yearAmount) <= 0.01;
        return (
          <Text type={matches ? "success" : "danger"}>
            {formatCurrency(monthSum, currency)}
          </Text>
        );
      },
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title={isEdit ? "Edit budget" : "Add budget"}
        subtitle="Set the department year total first. If you add months, every month of that year is required and must add up to the year total."
        backPath={BUYER_ROUTES.budgets}
        breadcrumbs={[
          { label: "Budgetary", path: BUYER_ROUTES.budgets },
          { label: isEdit ? "Edit" : "Add" },
        ]}
      >
        <Card style={{ borderRadius: 16 }} loading={isEdit && loadingBudget}>
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Form form={form} layout="vertical">
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <Form.Item
                    name="department"
                    label="Department"
                    rules={[{ required: true, message: "Select a department" }]}
                  >
                    <Select
                      placeholder="Department"
                      options={departments.map((item) => ({
                        value: item,
                        label: item,
                      }))}
                      onChange={applyDepartment}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name="year"
                    label="Year"
                    rules={[{ required: true, message: "Select a year" }]}
                  >
                    <Select options={budgetYearOptions()} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name="currency"
                    label="Currency"
                    rules={[{ required: true, message: "Select a currency" }]}
                  >
                    <Select options={currencies} />
                  </Form.Item>
                </Col>
              </Row>

              <Text strong>Department year total</Text>
              <Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
                {selectedDepartment
                  ? `This is the full ${selectedDepartment} budget for the selected year. Zero is allowed.`
                  : "Select a department to see its categories."}
              </Text>
              <Row gutter={16}>
                {categories.length ? (
                  categories.map((category) => (
                    <Col xs={24} md={12} key={category}>
                      <Form.Item
                        name={["yearAmounts", category]}
                        label={category}
                        rules={[amountRule]}
                      >
                        <AmountInput currency={currency} />
                      </Form.Item>
                    </Col>
                  ))
                ) : (
                  <Col span={24}>
                    <Text type="secondary">
                      This department has no categories yet. Add them in Settings.
                    </Text>
                  </Col>
                )}
              </Row>

              <Flex align="center" justify="space-between" wrap="wrap" gap={8}>
                <Checkbox
                  checked={includeMonth}
                  onChange={(event) => setIncludeMonth(event.target.checked)}
                >
                  Set monthly budgets for this year
                </Checkbox>
                {includeMonth ? (
                  <Button onClick={splitEqually}>Split year equally across months</Button>
                ) : null}
              </Flex>
              {includeMonth ? (
                <>
                  <Text type="secondary">
                    Every month is required. Each category’s January–December amounts must equal its year total.
                  </Text>
                  <div style={{ overflowX: "auto" }}>
                    <Table
                      size="small"
                      pagination={false}
                      rowKey="category"
                      columns={monthColumns}
                      dataSource={categories.map((category) => ({ category }))}
                      scroll={{ x: 1800 }}
                    />
                  </div>
                </>
              ) : null}
            </Form>

            <Flex justify="flex-end" gap={8}>
              <Button onClick={() => navigate(BUYER_ROUTES.budgets)}>Cancel</Button>
              <Button
                type="primary"
                loading={creating || updating}
                onClick={handleSave}
              >
                Save budget
              </Button>
            </Flex>
          </Space>
        </Card>
      </PageShell>
    </AppLayout>
  );
}
