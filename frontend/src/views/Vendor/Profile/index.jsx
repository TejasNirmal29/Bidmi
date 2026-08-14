import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Anchor,
  Button,
  Card,
  Col,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Row,
  Select,
  Spin,
  message,
} from "antd";
import { MinusCircleOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/common/EmptyState";
import ProfileHeader from "@components/Vendor/Profile/ProfileHeader";
import ProfileCompletion from "@components/Vendor/Profile/ProfileCompletion";
import VendorProfileDocuments from "@components/Vendor/Profile/VendorProfileDocuments";
import useUpload from "@hooks/useUpload";
import useDebouncedValue from "@hooks/useDebouncedValue";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import {
  useAddVendorProfileDocumentMutation,
  useDeleteVendorProfileDocumentMutation,
  useGetVendorProfileQuery,
  useUpdateVendorProfileMutation,
} from "@redux/features/vendor/vendorApi";
import {
  VENDOR_ADDRESS_TYPES,
  VENDOR_BUSINESS_TYPES,
  VENDOR_CONTACT_ROLES,
  VENDOR_PROFILE_SECTIONS,
  VENDOR_TURNOVER_BANDS,
} from "@contracts/vendor";
import { VENDOR_ROUTES } from "@constants/vendor";

const { TextArea } = Input;
const { useBreakpoint } = Grid;

function profileToFormValues(profile) {
  if (!profile) return {};
  const contacts =
    profile.contacts?.length > 0
      ? profile.contacts.map((contact) => ({ ...contact }))
      : [
          {
            role: "PRIMARY",
            name: profile.primaryContactName ?? "",
            phone: profile.primaryPhone ?? "",
            isPrimary: true,
          },
        ];
  const primaryContactIndex = contacts.findIndex(
    (contact) => contact.role === "PRIMARY" || contact.isPrimary,
  );
  const primaryPhone =
    profile.primaryPhone?.trim() ||
    contacts[primaryContactIndex >= 0 ? primaryContactIndex : 0]?.phone ||
    "";

  return {
    tradingName: profile.tradingName,
    legalName: profile.legalName,
    description: profile.description,
    businessType: profile.businessType,
    supplyCategory: profile.supplyCategory,
    establishedYear: profile.establishedYear,
    employeeCount: profile.employeeCount,
    annualTurnoverBand: profile.annualTurnoverBand,
    website: profile.website,
    corporateEmail: profile.corporateEmail,
    secondaryEmail: profile.secondaryEmail,
    primaryPhone,
    gstNumber: profile.gstNumber,
    panNumber: profile.panNumber,
    cinNumber: profile.cinNumber,
    msmeNumber: profile.msmeNumber,
    taxRegistrationDetails: profile.taxRegistrationDetails,
    otherRegistrations: profile.otherRegistrations,
    bankAccountHolder: profile.bankAccountHolder,
    bankName: profile.bankName,
    bankAccountNumber: profile.bankAccountNumber,
    bankIfscCode: profile.bankIfscCode,
    bankBranchName: profile.bankBranchName,
    bankSwiftCode: profile.bankSwiftCode,
    productCategories: profile.productCategories ?? [],
    servicesOffered: profile.servicesOffered ?? [],
    brands: profile.brands ?? [],
    manufacturingCapabilities: profile.manufacturingCapabilities,
    deliveryRegions: profile.deliveryRegions ?? [],
    certifications: profile.certifications ?? [],
    addresses:
      profile.addresses?.length > 0
        ? profile.addresses
        : [{ type: "HEAD_OFFICE", country: "IN", isPrimary: true }],
    contacts,
  };
}

function formValuesToProfilePayload(values, profile) {
  const payload = { ...values };

  if (!payload.bankAccountNumber?.trim() && profile?.bankAccountNumberMasked) {
    delete payload.bankAccountNumber;
  }

  if (!payload.secondaryEmail?.trim()) {
    payload.secondaryEmail = null;
  }

  if (Array.isArray(payload.contacts) && payload.contacts.length > 0) {
    const primaryIndex = payload.contacts.findIndex(
      (contact) => contact.role === "PRIMARY" || contact.isPrimary,
    );
    const index = primaryIndex >= 0 ? primaryIndex : 0;
    const syncedPhone =
      payload.primaryPhone?.trim() || payload.contacts[index]?.phone?.trim();

    if (syncedPhone) {
      payload.primaryPhone = syncedPhone;
      payload.contacts = payload.contacts.map((contact, contactIndex) =>
        contactIndex === index
          ? {
              ...contact,
              phone: syncedPhone,
              role: contact.role ?? "PRIMARY",
              isPrimary: true,
            }
          : contact,
      );
    }
  }

  return payload;
}

export default function VendorProfilePage() {
  const { skipQuery } = useVendorAuth();
  const screens = useBreakpoint();
  const [form] = Form.useForm();
  const [deletingDocId, setDeletingDocId] = useState(null);
  const { upload, uploading: logoUploading } = useUpload("vendor");

  const { data: profile, isLoading, error, refetch } = useGetVendorProfileQuery(
    undefined,
    { skip: skipQuery },
  );
  const [updateProfile, { isLoading: saving }] = useUpdateVendorProfileMutation();
  const [addDocument, { isLoading: addingDoc }] =
    useAddVendorProfileDocumentMutation();
  const [deleteDocument] = useDeleteVendorProfileDocumentMutation();

  const formValues = Form.useWatch([], form);
  const debouncedValues = useDebouncedValue(formValues, 1500);
  const draftKey = profile?.id ? `vendor-profile-draft-${profile.id}` : null;
  const hasUnsavedDraft = Boolean(
    draftKey && typeof window !== "undefined" && localStorage.getItem(draftKey),
  );

  useEffect(() => {
    if (!profile) return;
    const draft = draftKey ? localStorage.getItem(draftKey) : null;
    if (draft) {
      try {
        form.setFieldsValue(JSON.parse(draft));
        return;
      } catch {
        localStorage.removeItem(draftKey);
      }
    }
    form.setFieldsValue(profileToFormValues(profile));
  }, [profile, form, draftKey]);

  useEffect(() => {
    if (!draftKey || !debouncedValues) return;
    localStorage.setItem(draftKey, JSON.stringify(debouncedValues));
  }, [debouncedValues, draftKey]);

  const anchorItems = useMemo(
    () =>
      VENDOR_PROFILE_SECTIONS.map((s) => ({
        key: s.key,
        href: `#section-${s.key}`,
        title: s.label,
      })),
    [],
  );

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      await updateProfile(formValuesToProfilePayload(values, profile)).unwrap();
      if (draftKey) localStorage.removeItem(draftKey);
      message.success("Profile saved");
      refetch();
    } catch (err) {
      if (err?.errorFields) return;
      message.error(err?.data?.messages?.[0] ?? "Failed to save profile");
    }
  };

  const uploadImage = useCallback(
    async (file, field) => {
      if (!file) return;
      try {
        const { url } = await upload([file]);
        if (!url) {
          message.error("Upload did not return a file URL");
          return;
        }
        await updateProfile({ [field]: url }).unwrap();
        message.success(
          field === "logoUrl" ? "Logo updated" : "Cover image updated",
        );
        refetch();
      } catch (err) {
        message.error(
          err?.data?.messages?.[0] ?? err?.message ?? "Upload failed",
        );
      }
    },
    [upload, updateProfile, refetch],
  );

  const handleRemoveLogo = async () => {
    await updateProfile({ logoUrl: null }).unwrap();
    message.success("Logo removed");
    refetch();
  };

  if (isLoading) {
    return (
      <AppLayout>
        <Flex justify="center" style={{ padding: 80 }}>
          <Spin size="large" />
        </Flex>
      </AppLayout>
    );
  }

  if (error || !profile) {
    return (
      <AppLayout>
        <PageShell title="Company Profile" backPath={VENDOR_ROUTES.home}>
          <EmptyState
            description="Unable to load your company profile"
            actionLabel="Retry"
            onAction={refetch}
          />
        </PageShell>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title="Company Profile"
        subtitle="Manage your organization details, compliance, and capabilities"
        backPath={VENDOR_ROUTES.home}
      >
        <div className="vendor-profile-page">
          <ProfileHeader
            profile={profile}
            logoUploading={logoUploading}
            onLogoUpload={(file) => uploadImage(file, "logoUrl")}
            onBannerUpload={(file) => uploadImage(file, "bannerUrl")}
            onRemoveLogo={handleRemoveLogo}
          />

          <div className="vendor-profile-layout">
            <aside className="vendor-profile-sidebar">
              <Card size="small" style={{ borderRadius: 12, marginBottom: 16 }}>
                <Anchor
                  items={anchorItems}
                  affix={false}
                  targetOffset={screens.md ? 80 : 72}
                />
              </Card>
              {hasUnsavedDraft ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title="Unsaved changes"
                  description="Form fields are saved locally until you click Save profile. Completion only counts data saved to your account."
                />
              ) : null}
              <ProfileCompletion profileCompletion={profile.profileCompletion} />
            </aside>

            <div className="vendor-profile-main">
              <Form form={form} layout="vertical" requiredMark="optional">
                <Card
                  id="section-company"
                  className="vendor-profile-section"
                  title="Company Details"
                >
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="tradingName"
                      label="Company name"
                      rules={[{ required: true, message: "Required" }]}
                    >
                      <Input placeholder="Trading / brand name" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="legalName" label="Legal entity name">
                      <Input placeholder="Registered legal name" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="businessType" label="Business type">
                      <Select
                        allowClear
                        options={VENDOR_BUSINESS_TYPES.map((v) => ({
                          value: v,
                          label: v,
                        }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="supplyCategory" label="Industry / category">
                      <Input placeholder="e.g. IT Hardware, Office Supplies" />
                    </Form.Item>
                  </Col>
                  <Col xs={24}>
                    <Form.Item name="description" label="Company description">
                      <TextArea rows={4} placeholder="Brief overview of your company" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={8}>
                    <Form.Item name="establishedYear" label="Year established">
                      <InputNumber min={1800} max={new Date().getFullYear()} style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={8}>
                    <Form.Item name="employeeCount" label="Number of employees">
                      <InputNumber min={1} style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={8}>
                    <Form.Item name="annualTurnoverBand" label="Annual turnover">
                      <Select
                        allowClear
                        options={VENDOR_TURNOVER_BANDS.map((v) => ({
                          value: v,
                          label: v,
                        }))}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="website" label="Website">
                      <Input placeholder="https://..." />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="corporateEmail" label="Corporate email">
                      <Input type="email" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="secondaryEmail" label="Secondary email">
                      <Input type="email" placeholder="Optional alternate email" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="primaryPhone" label="Primary contact number">
                      <Input />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>

              <Card
                id="section-registration"
                className="vendor-profile-section"
                title="Registration & Compliance"
              >
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="gstNumber"
                      label="GST number"
                      rules={[
                        {
                          validator: (_, value) => {
                            if (!value?.trim()) return Promise.resolve();
                            return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i.test(
                              value.trim(),
                            )
                              ? Promise.resolve()
                              : Promise.reject(new Error("Invalid GST format"));
                          },
                        },
                      ]}
                    >
                      <Input placeholder="22AAAAA0000A1Z5" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="panNumber"
                      label="PAN number"
                      rules={[
                        {
                          validator: (_, value) => {
                            if (!value?.trim()) return Promise.resolve();
                            return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i.test(value.trim())
                              ? Promise.resolve()
                              : Promise.reject(new Error("Invalid PAN format"));
                          },
                        },
                      ]}
                    >
                      <Input placeholder="AAAAA9999A" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="cinNumber" label="CIN number">
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="msmeNumber" label="MSME number">
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24}>
                    <Form.Item name="taxRegistrationDetails" label="Tax registration details">
                      <TextArea rows={2} />
                    </Form.Item>
                  </Col>
                  <Col xs={24}>
                    <Form.Item name="otherRegistrations" label="Other regulatory registrations">
                      <TextArea rows={2} />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>

              <Card
                id="section-locations"
                className="vendor-profile-section"
                title="Locations"
              >
                <Form.List name="addresses">
                  {(fields, { add, remove }) => (
                    <>
                      {fields.map(({ key, name, ...rest }) => (
                        <Card
                          key={key}
                          size="small"
                          style={{ marginBottom: 12, background: "#fafafa" }}
                          extra={
                            fields.length > 1 ? (
                              <Button
                                type="text"
                                danger
                                icon={<MinusCircleOutlined />}
                                onClick={() => remove(name)}
                              />
                            ) : null
                          }
                        >
                          <Row gutter={12}>
                            <Col xs={24} md={8}>
                              <Form.Item
                                {...rest}
                                name={[name, "type"]}
                                label="Type"
                                rules={[{ required: true }]}
                              >
                                <Select options={VENDOR_ADDRESS_TYPES} />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "country"]} label="Country">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "pincode"]} label="Postal code">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "state"]} label="State">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "city"]} label="City">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24}>
                              <Form.Item
                                {...rest}
                                name={[name, "addressLine1"]}
                                label="Address line 1"
                                rules={[{ required: true }]}
                              >
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24}>
                              <Form.Item {...rest} name={[name, "addressLine2"]} label="Address line 2">
                                <Input />
                              </Form.Item>
                            </Col>
                          </Row>
                        </Card>
                      ))}
                      <Button
                        type="dashed"
                        onClick={() => add({ type: "BRANCH", country: "IN" })}
                        block
                        icon={<PlusOutlined />}
                      >
                        Add location
                      </Button>
                    </>
                  )}
                </Form.List>
              </Card>

              <Card
                id="section-contacts"
                className="vendor-profile-section"
                title="Contact Persons"
              >
                <Form.List name="contacts">
                  {(fields, { add, remove }) => (
                    <>
                      {fields.map(({ key, name, ...rest }) => (
                        <Card
                          key={key}
                          size="small"
                          style={{ marginBottom: 12, background: "#fafafa" }}
                          extra={
                            fields.length > 1 ? (
                              <Button
                                type="text"
                                danger
                                icon={<MinusCircleOutlined />}
                                onClick={() => remove(name)}
                              />
                            ) : null
                          }
                        >
                          <Row gutter={12}>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "role"]} label="Role">
                                <Select options={VENDOR_CONTACT_ROLES} />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item
                                {...rest}
                                name={[name, "name"]}
                                label="Name"
                                rules={[{ required: true }]}
                              >
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={8}>
                              <Form.Item {...rest} name={[name, "designation"]} label="Designation">
                                <Input />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={12}>
                              <Form.Item {...rest} name={[name, "email"]} label="Email">
                                <Input type="email" />
                              </Form.Item>
                            </Col>
                            <Col xs={24} md={12}>
                              <Form.Item {...rest} name={[name, "phone"]} label="Phone">
                                <Input />
                              </Form.Item>
                            </Col>
                          </Row>
                        </Card>
                      ))}
                      <Button
                        type="dashed"
                        onClick={() => add({ role: "SALES" })}
                        block
                        icon={<PlusOutlined />}
                      >
                        Add contact
                      </Button>
                    </>
                  )}
                </Form.List>
              </Card>

              <Card
                id="section-banking"
                className="vendor-profile-section"
                title="Banking Information"
              >
                {profile.bankAccountNumberMasked && !form.getFieldValue("bankAccountNumber") ? (
                  <p style={{ color: "#64748b", marginBottom: 16 }}>
                    Saved account: {profile.bankAccountNumberMasked} — enter full
                    number below to update.
                  </p>
                ) : null}
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item name="bankAccountHolder" label="Account holder name">
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="bankName" label="Bank name">
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="bankAccountNumber" label="Account number">
                      <Input.Password visibilityToggle placeholder="Enter account number" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="bankIfscCode"
                      label="IFSC code"
                      rules={[
                        {
                          validator: (_, value) => {
                            if (!value?.trim()) return Promise.resolve();
                            return /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(value.trim())
                              ? Promise.resolve()
                              : Promise.reject(new Error("Invalid IFSC"));
                          },
                        },
                      ]}
                    >
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="bankBranchName" label="Branch name">
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="bankSwiftCode" label="SWIFT code">
                      <Input />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>

              <VendorProfileDocuments
                vendorId={profile.id}
                documents={profile.documents}
                adding={addingDoc}
                deletingId={deletingDocId}
                onAdd={async (payload) => {
                  await addDocument(payload).unwrap();
                  message.success("Document uploaded");
                  refetch();
                }}
                onDelete={async (payload) => {
                  setDeletingDocId(payload.id);
                  try {
                    await deleteDocument(payload).unwrap();
                    message.success("Document removed");
                    refetch();
                  } finally {
                    setDeletingDocId(null);
                  }
                }}
              />

              <Card
                id="section-capabilities"
                className="vendor-profile-section"
                title="Business Capabilities"
              >
                <Form.Item name="productCategories" label="Product categories">
                  <Select mode="tags" placeholder="Add categories" tokenSeparators={[","]} />
                </Form.Item>
                <Form.Item name="servicesOffered" label="Services">
                  <Select mode="tags" placeholder="Add services" tokenSeparators={[","]} />
                </Form.Item>
                <Form.Item name="brands" label="Brands represented">
                  <Select mode="tags" placeholder="Add brands" tokenSeparators={[","]} />
                </Form.Item>
                <Form.Item name="deliveryRegions" label="Delivery regions">
                  <Select mode="tags" placeholder="States or regions you serve" tokenSeparators={[","]} />
                </Form.Item>
                <Form.Item name="manufacturingCapabilities" label="Manufacturing capabilities">
                  <TextArea rows={3} />
                </Form.Item>
                <Form.Item name="certifications" label="Certifications">
                  <Select mode="tags" placeholder="ISO 9001, ISO 27001…" tokenSeparators={[","]} />
                </Form.Item>
              </Card>
            </Form>
            </div>
          </div>
        </div>

        <div className="vendor-profile-savebar">
          <div className="vendor-profile-savebar-inner">
            <Button onClick={() => form.setFieldsValue(profileToFormValues(profile))}>
              Reset
            </Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              onClick={handleSave}
            >
              Save profile
            </Button>
          </div>
        </div>
      </PageShell>
    </AppLayout>
  );
}
