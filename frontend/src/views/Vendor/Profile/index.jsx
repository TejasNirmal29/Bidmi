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
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  MinusCircleOutlined,
  PlusOutlined,
  SaveOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/common/EmptyState";
import ProfileHeader from "@components/Vendor/Profile/ProfileHeader";
import ProfileCompletion from "@components/Vendor/Profile/ProfileCompletion";
import VendorProfileDocuments from "@components/Vendor/Profile/VendorProfileDocuments";
import VendorBankFields from "@components/common/VendorBankFields";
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
const { Text } = Typography;
const { useBreakpoint } = Grid;
const BRAND = "#701a40";

function SectionCard({ id, title, hint, important, children }) {
  return (
    <Card
      id={id}
      className="vendor-profile-section"
      title={
        <Space wrap size={8}>
          <span>{title}</span>
          {important ? <Tag color="orange">Important</Tag> : null}
        </Space>
      }
    >
      {hint ? (
        <Text type="secondary" className="vendor-profile-section-hint">
          {hint}
        </Text>
      ) : null}
      {children}
    </Card>
  );
}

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
    supplyCategories: profile.supplyCategories ?? [],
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
    bankAccountNumber: undefined,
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

  // Buyer-owned RFQ supply category — vendors cannot change it.
  delete payload.supplyCategories;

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
    const { bankAccountNumber: _omit, ...safeDraft } = debouncedValues;
    localStorage.setItem(draftKey, JSON.stringify(safeDraft));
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

  const completion = profile?.profileCompletion?.percentage ?? 0;
  const missingCount =
    profile?.profileCompletion?.missingBySection?.reduce(
      (sum, section) => sum + (section.items?.length ?? 0),
      0,
    ) ??
    profile?.profileCompletion?.missing?.length ??
    0;

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      await updateProfile(formValuesToProfilePayload(values, profile)).unwrap();
      if (draftKey) localStorage.removeItem(draftKey);
      message.success("Profile saved");
      refetch();
    } catch (err) {
      if (err?.errorFields) {
        message.warning("Please fix the highlighted fields, then save again");
        return;
      }
      message.error(err?.data?.messages?.[0] ?? "Failed to save profile");
    }
  };

  const handleReset = () => {
    if (draftKey) localStorage.removeItem(draftKey);
    form.setFieldsValue(profileToFormValues(profile));
    message.info("Form reset to last saved profile");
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
        subtitle="Keep buyer-facing details accurate — trading name, compliance, banking, and documents matter most"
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

          {completion < 100 ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16, borderRadius: 12 }}
              title={`${missingCount || "Some"} important item${missingCount === 1 ? "" : "s"} still missing`}
              description="Complete Trading Name, GST/PAN, contacts, banking, and required documents so buyers can evaluate you confidently."
              action={
                <Button
                  size="small"
                  onClick={() =>
                    document
                      .getElementById("section-company")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                >
                  Start with company
                </Button>
              }
            />
          ) : null}

          {!screens.md ? (
            <div className="vendor-profile-mobile-nav">
              {VENDOR_PROFILE_SECTIONS.map((section) => (
                <a
                  key={section.key}
                  href={`#section-${section.key}`}
                  className="vendor-profile-mobile-nav-chip"
                >
                  {section.label}
                </a>
              ))}
            </div>
          ) : null}

          <div className="vendor-profile-layout">
            <aside className="vendor-profile-sidebar">
              {screens.md ? (
                <Card
                  size="small"
                  title="Jump to"
                  style={{ borderRadius: 12, marginBottom: 16 }}
                >
                  <Anchor
                    items={anchorItems}
                    affix={false}
                    targetOffset={80}
                  />
                </Card>
              ) : null}
              {hasUnsavedDraft ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 16, borderRadius: 12 }}
                  title="Unsaved draft on this device"
                  description="Click Save profile to publish changes. Completion only counts saved data."
                />
              ) : null}
              <ProfileCompletion profileCompletion={profile.profileCompletion} />
            </aside>

            <div className="vendor-profile-main">
              <Form form={form} layout="vertical" requiredMark="optional">
                <SectionCard
                  id="section-company"
                  title="Company Details"
                  important
                  hint="Trading Name is what buyers see first. Legal Name should match GST / incorporation papers."
                >
                  <Row gutter={16}>
                    <Col xs={24} md={12}>
                      <Form.Item
                        name="tradingName"
                        label="Trading Name"
                        extra="Brand name shown to buyers in Bidmi"
                        rules={[
                          { required: true, message: "Enter the Trading Name" },
                          {
                            min: 2,
                            message: "Trading Name must be at least 2 characters",
                          },
                        ]}
                      >
                        <Input
                          placeholder="e.g. Acme Steel"
                          maxLength={200}
                          showCount
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                      <Form.Item
                        name="legalName"
                        label="Legal Name"
                        extra="Registered entity as on GST / incorporation documents"
                      >
                        <Input
                          placeholder="e.g. Acme Steel Private Limited"
                          maxLength={200}
                          showCount
                        />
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
                      <Form.Item
                        label="Supply categories"
                        extra="Set by the buyer when inviting you. Contact them to change it."
                      >
                        <Select
                          mode="multiple"
                          disabled
                          value={profile.supplyCategories ?? []}
                          options={(profile.supplyCategories ?? []).map(
                            (value) => ({
                              value,
                              label: value,
                            }),
                          )}
                          placeholder="No supply categories set"
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item name="description" label="Company description">
                        <TextArea
                          rows={3}
                          placeholder="What you supply and where you operate"
                          maxLength={1000}
                          showCount
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                      <Form.Item name="establishedYear" label="Year established">
                        <InputNumber
                          min={1800}
                          max={new Date().getFullYear()}
                          style={{ width: "100%" }}
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={8}>
                      <Form.Item name="employeeCount" label="Employees">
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
                        <Input placeholder="https://www.example.com" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                      <Form.Item name="corporateEmail" label="Corporate email">
                        <Input type="email" placeholder="ops@example.com" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                      <Form.Item name="secondaryEmail" label="Secondary email">
                        <Input
                          type="email"
                          placeholder="Optional alternate email"
                        />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                      <Form.Item
                        name="primaryPhone"
                        label="Primary contact number"
                        rules={[
                          {
                            required: true,
                            message: "Enter a primary contact number",
                          },
                        ]}
                      >
                        <Input placeholder="+91 …" />
                      </Form.Item>
                    </Col>
                  </Row>
                </SectionCard>

                <SectionCard
                  id="section-registration"
                  title="Registration & Compliance"
                  important
                  hint="GST and PAN are essential for purchase orders and vendor verification."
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
                              return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i.test(
                                value.trim(),
                              )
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
                        <Input placeholder="Optional" />
                      </Form.Item>
                    </Col>
                    <Col xs={24} md={12}>
                      <Form.Item name="msmeNumber" label="MSME number">
                        <Input placeholder="Optional" />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item
                        name="taxRegistrationDetails"
                        label="Tax registration details"
                      >
                        <TextArea rows={2} placeholder="Optional notes" />
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item
                        name="otherRegistrations"
                        label="Other regulatory registrations"
                      >
                        <TextArea rows={2} placeholder="Optional" />
                      </Form.Item>
                    </Col>
                  </Row>
                </SectionCard>

                <SectionCard
                  id="section-locations"
                  title="Locations"
                  important
                  hint="Add at least one head-office address with city and street line."
                >
                  <Form.List name="addresses">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map(({ key, name, ...rest }) => (
                          <Card
                            key={key}
                            size="small"
                            className="vendor-profile-nested-card"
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
                                <Form.Item
                                  {...rest}
                                  name={[name, "country"]}
                                  label="Country"
                                >
                                  <Input />
                                </Form.Item>
                              </Col>
                              <Col xs={24} md={8}>
                                <Form.Item
                                  {...rest}
                                  name={[name, "pincode"]}
                                  label="Postal code"
                                >
                                  <Input />
                                </Form.Item>
                              </Col>
                              <Col xs={24} md={8}>
                                <Form.Item
                                  {...rest}
                                  name={[name, "state"]}
                                  label="State"
                                >
                                  <Input />
                                </Form.Item>
                              </Col>
                              <Col xs={24} md={8}>
                                <Form.Item
                                  {...rest}
                                  name={[name, "city"]}
                                  label="City"
                                  rules={[
                                    { required: true, message: "City is required" },
                                  ]}
                                >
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
                                <Form.Item
                                  {...rest}
                                  name={[name, "addressLine2"]}
                                  label="Address line 2"
                                >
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
                </SectionCard>

                <SectionCard
                  id="section-contacts"
                  title="Contact Persons"
                  important
                  hint="Keep a primary contact with a reachable phone number."
                >
                  <Form.List name="contacts">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map(({ key, name, ...rest }) => (
                          <Card
                            key={key}
                            size="small"
                            className="vendor-profile-nested-card"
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
                                  name={[name, "role"]}
                                  label="Role"
                                >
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
                                <Form.Item
                                  {...rest}
                                  name={[name, "designation"]}
                                  label="Designation"
                                >
                                  <Input />
                                </Form.Item>
                              </Col>
                              <Col xs={24} md={12}>
                                <Form.Item
                                  {...rest}
                                  name={[name, "email"]}
                                  label="Email"
                                >
                                  <Input type="email" />
                                </Form.Item>
                              </Col>
                              <Col xs={24} md={12}>
                                <Form.Item
                                  {...rest}
                                  name={[name, "phone"]}
                                  label="Phone"
                                >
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
                </SectionCard>

                <SectionCard
                  id="section-banking"
                  title="Banking Information"
                  important
                  hint="Used for payment instructions on purchase orders. Account number stays masked after save."
                >
                  <VendorBankFields
                    maskedAccount={profile.bankAccountNumberMasked}
                    optionalHint={false}
                  />
                </SectionCard>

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

                <SectionCard
                  id="section-capabilities"
                  title="Business Capabilities"
                  hint="Optional tags that help buyers understand what you supply beyond the assigned categories."
                >
                  <Form.Item
                    name="productCategories"
                    label="Product / capability tags"
                    extra="Free-form tags for what you sell — separate from buyer supply categories"
                  >
                    <Select
                      mode="tags"
                      placeholder="Add tags"
                      tokenSeparators={[","]}
                    />
                  </Form.Item>
                  <Form.Item name="servicesOffered" label="Services">
                    <Select
                      mode="tags"
                      placeholder="Add services"
                      tokenSeparators={[","]}
                    />
                  </Form.Item>
                  <Form.Item name="brands" label="Brands represented">
                    <Select
                      mode="tags"
                      placeholder="Add brands"
                      tokenSeparators={[","]}
                    />
                  </Form.Item>
                  <Form.Item name="deliveryRegions" label="Delivery regions">
                    <Select
                      mode="tags"
                      placeholder="States or regions you serve"
                      tokenSeparators={[","]}
                    />
                  </Form.Item>
                  <Form.Item
                    name="manufacturingCapabilities"
                    label="Manufacturing capabilities"
                  >
                    <TextArea rows={3} />
                  </Form.Item>
                  <Form.Item name="certifications" label="Certifications">
                    <Select
                      mode="tags"
                      placeholder="ISO 9001, ISO 27001…"
                      tokenSeparators={[","]}
                    />
                  </Form.Item>
                </SectionCard>
              </Form>
            </div>
          </div>
        </div>

        <div className="vendor-profile-savebar">
          <div className="vendor-profile-savebar-inner">
            <div className="vendor-profile-savebar-status">
              <Text strong style={{ color: BRAND }}>
                {completion}% complete
              </Text>
              {hasUnsavedDraft ? (
                <Text type="warning"> · Unsaved draft</Text>
              ) : (
                <Text type="secondary"> · Ready to save</Text>
              )}
            </div>
            <Space>
              <Button onClick={handleReset}>Reset</Button>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                onClick={handleSave}
                style={{ background: BRAND, borderColor: BRAND }}
              >
                Save profile
              </Button>
            </Space>
          </div>
        </div>
      </PageShell>
    </AppLayout>
  );
}
