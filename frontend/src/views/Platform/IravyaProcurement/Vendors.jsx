import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { PlusOutlined, SearchOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import {
  useCreatePlatformIravyaMasterVendorMutation,
  useGetPlatformIravyaVendorQuery,
  useListPlatformIravyaVendorsQuery,
  useListPlatformProcurementCatalogsQuery,
  useSetPlatformIravyaVendorStatusMutation,
  useUpdatePlatformIravyaVendorMutation,
} from "@redux/api/platformApi";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function IravyaVendorManagement() {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(false);
  const { data: vendorResult, isLoading, isFetching, isError, error } = useListPlatformIravyaVendorsQuery({ status, page: 1, limit: 100, ...(search.trim() ? { search: search.trim() } : {}) });
  const { data: catalogs = [] } = useListPlatformProcurementCatalogsQuery({ includeArchived: false });
  const { data: editingVendor, isFetching: loadingVendor, isError: vendorLoadError, error: vendorError, refetch: refetchVendor } = useGetPlatformIravyaVendorQuery(editingId, { skip: !editingId });
  const [createVendor, createState] = useCreatePlatformIravyaMasterVendorMutation();
  const [updateVendor, updateState] = useUpdatePlatformIravyaVendorMutation();
  const [setVendorStatus, statusState] = useSetPlatformIravyaVendorStatusMutation();
  const vendors = vendorResult?.data ?? [];
  const categoryOptions = useMemo(() => catalogs.flatMap((catalog) => (catalog.categories ?? []).map((category) => ({ value: category.id, label: `${catalog.name} · ${category.name}` }))), [catalogs]);

  useEffect(() => {
    if (!open || !editingId || !editingVendor) return;
    form.setFieldsValue({
      name: editingVendor.tradingName, legalName: editingVendor.legalName, gst: editingVendor.gstNumber, pan: editingVendor.panNumber,
      contactPerson: editingVendor.contactPerson, email: editingVendor.primaryEmail, phone: editingVendor.primaryPhone,
      secondaryContactName: editingVendor.contacts?.[0]?.name, secondaryEmail: editingVendor.secondaryEmail ?? editingVendor.contacts?.[0]?.email,
      secondaryPhone: editingVendor.contacts?.[0]?.phone, location: editingVendor.city, address: editingVendor.address,
      catalogCategoryIds: editingVendor.iravyaCatalogCategories?.map(({ category }) => category.id) ?? [],
    });
  }, [open, editingId, editingVendor, form]);

  const openCreate = () => { setEditingId(null); form.resetFields(); setOpen(true); };
  const openEdit = (vendor) => { setEditingId(vendor.id); form.resetFields(); setOpen(true); };
  const close = () => { setOpen(false); setEditingId(null); form.resetFields(); };

  const save = async () => {
    try {
      const values = await form.validateFields();
      const { catalogCategoryIds, ...vendor } = values;
      const selectedCategories = catalogs.flatMap((catalog) => catalog.categories ?? []).filter((category) => catalogCategoryIds.includes(category.id));
      vendor.categories = selectedCategories.map((category) => category.name);
      vendor.category = vendor.categories[0];
      const body = { vendor, catalogCategoryIds };
      if (editingId) await updateVendor({ vendorId: editingId, ...body }).unwrap();
      else await createVendor(body).unwrap();
      notify("success", { message: editingId ? "Iravya Vendor updated" : "Iravya Vendor added", description: editingId ? "Vendor details have been saved." : "Vendor is in Pending status. Activate it to make it available for new offers." });
      close();
    } catch (err) {
      if (err?.errorFields) return;
      notify("error", { message: "Could not save Iravya Vendor", description: Helpers.errorHandler(err?.data ?? err) });
    }
  };

  const changeStatus = async (vendor, nextStatus) => {
    try {
      await setVendorStatus({ vendorId: vendor.id, status: nextStatus }).unwrap();
      notify("success", { message: nextStatus === "ACTIVE" ? "Iravya Vendor activated" : "Iravya Vendor deactivated", description: `${vendor.tradingName} is now ${nextStatus.toLowerCase()}.` });
    } catch (err) {
      notify("error", { message: "Could not update Vendor status", description: Helpers.errorHandler(err?.data ?? err) });
    }
  };

  const columns = [
    { title: "Vendor", key: "vendor", render: (_, row) => <Space direction="vertical" size={0}><Text strong>{row.tradingName}</Text><Text type="secondary">{row.vendorCode} · {row.legalName}</Text></Space> },
    { title: "Primary contact", key: "contact", render: (_, row) => <Space direction="vertical" size={0}>{row.primaryContactName || row.contactPerson ? <Text strong>{row.primaryContactName || row.contactPerson}</Text> : null}<Text>{row.primaryEmail}</Text><Text type="secondary">{row.primaryPhone ?? "—"}</Text></Space> },
    { title: "Categories", key: "categories", render: (_, row) => (row.iravyaCatalogCategories ?? []).map(({ category }) => <Tag key={category.id}>{category.name}</Tag>) },
    { title: "Status", dataIndex: "status", width: 130, render: (value) => <Tag color={value === "ACTIVE" ? "green" : value === "PENDING" ? "gold" : value === "BLACKLISTED" ? "red" : "default"}>{value}</Tag> },
    { title: "Actions", key: "actions", width: 220, render: (_, row) => <Space wrap><Button onClick={() => openEdit(row)}>Edit</Button>{row.status === "ACTIVE" ? <Popconfirm title="Deactivate this Iravya Vendor?" description="It will no longer be available for new offer assignments." onConfirm={() => changeStatus(row, "INACTIVE")}><Button danger loading={statusState.isLoading}>Deactivate</Button></Popconfirm> : row.status === "PENDING" || row.status === "INACTIVE" ? <Button type="primary" ghost loading={statusState.isLoading} onClick={() => changeStatus(row, "ACTIVE")}>Activate</Button> : <Text type="secondary">Status managed by compliance</Text>}</Space> },
  ];

  const vendorFields = [
    ["name", "Trading name"], ["legalName", "Legal name"], ["gst", "GSTIN"], ["pan", "PAN"],
    ["contactPerson", "Primary contact name"], ["email", "Primary contact email"], ["phone", "Primary contact phone"],
    ["secondaryContactName", "Secondary contact name"], ["secondaryEmail", "Secondary contact email"], ["secondaryPhone", "Secondary contact phone"],
    ["location", "City"], ["address", "Address"],
  ];

  return <AppLayout><PageShell title="Iravya Vendors" subtitle="Manage the internal Vendor master used by Iravya Procurement offers." backPath="/platform/iravya-procurement" backLabel="Back to Iravya Procurement" extra={<Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Add Vendor</Button>}>
    <Alert type="info" showIcon message="This is the Iravya Procurement Vendor master" description="Changes here affect Vendor names shown on non-issued offers. Issued Purchase Orders retain their saved Vendor snapshots." style={{ marginBottom: 16 }} />
    {isError && <Alert type="error" showIcon message="Iravya Vendors could not be loaded" description={Helpers.errorHandler(error?.data ?? error)} style={{ marginBottom: 16 }} />}
    <Card style={{ marginBottom: 16 }}><Space wrap><Input allowClear prefix={<SearchOutlined />} placeholder="Search vendor name, code or email" value={search} onChange={(event) => setSearch(event.target.value)} style={{ width: 340 }} /><Select value={status} onChange={setStatus} style={{ width: 180 }} options={[{ value: "ALL", label: "All statuses" }, { value: "ACTIVE", label: "Active" }, { value: "PENDING", label: "Pending" }, { value: "INACTIVE", label: "Inactive" }, { value: "BLACKLISTED", label: "Blacklisted" }]} /></Space></Card>
    <Card styles={{ body: { padding: 0 } }}><Table rowKey="id" columns={columns} dataSource={vendors} loading={isLoading || isFetching} scroll={{ x: 900 }} pagination={{ pageSize: 20, showSizeChanger: false }} locale={{ emptyText: "No Iravya Vendors match these filters." }} /></Card>
    <Modal title={editingId ? "Edit Iravya Vendor" : "Add Iravya Vendor"} open={open} onCancel={close} onOk={save} okText={editingId ? "Save changes" : "Add Vendor"} okButtonProps={{ disabled: Boolean(editingId && (loadingVendor || vendorLoadError)) }} confirmLoading={createState.isLoading || updateState.isLoading} destroyOnHidden width={720}>
      {editingId && vendorLoadError ? <Alert type="error" showIcon message="Could not load Vendor details" description={Helpers.errorHandler(vendorError?.data ?? vendorError)} action={<Button size="small" onClick={() => refetchVendor()}>Retry</Button>} /> : editingId && loadingVendor ? <Text>Loading Vendor details…</Text> : <Form form={form} layout="vertical" initialValues={{ catalogCategoryIds: [] }} key={editingId ?? "new"}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", columnGap: 16 }}>
          {vendorFields.map(([name, label]) => <Form.Item key={name} name={name} label={label} rules={[{ required: ["name", "legalName", "gst", "pan", "contactPerson", "email", "phone", "location", "address"].includes(name), message: `${label} is required` }, ...(name.includes("Email") || name === "email" ? [{ type: "email", message: "Enter a valid email address" }] : [])]}><Input maxLength={name === "address" ? 500 : 200} /></Form.Item>)}
          <Form.Item name="catalogCategoryIds" label="Supply categories" rules={[{ required: true, type: "array", min: 1, message: "Select at least one active procurement category" }]} style={{ gridColumn: "1 / -1" }}><Select mode="multiple" showSearch optionFilterProp="label" options={categoryOptions} placeholder="Choose categories" /></Form.Item>
        </div>
      </Form>}
    </Modal>
  </PageShell></AppLayout>;
}
