import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Segmented,
  Select,
  Space,
  Steps,
  Switch,
  Spin,
  Tag,
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  FileTextOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  BUYER_ROUTES,
  RFQ_CATEGORIES,
} from "@constants/buyer";
import {
  RfqType,
  VendorSelectionMode,
  getModesForRfqType,
} from "@constants/rfq";
import vendorOptionsAPI from "@services/optionsApi";
import rfqOptionsAPI from "@services/rfqOptionsApi";
import {
  useCreateRfqMutation,
  useGetRfqQuery,
  useUpdateRfqMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useDebouncedValue from "@hooks/useDebouncedValue";
import {
  attachmentsToDocumentsValue,
  buildCreateRfqPayload,
  buildUpdateRfqPayload,
  formatCurrency,
} from "@utils/buyer/format";
import { buildDefaultVendorRequirements } from "@utils/documents";
import { canEditDraftRfq } from "@utils/auth/roles";
import { validateCreateRfqForm } from "@utils/buyer/validation";
import { categoriesForDepartment, toSelectOptions } from "@utils/buyer/rfqLists";
import Helpers from "@helpers/common";
import DocumentUploads, {
  BUYER_DOC_TYPES,
  BUYER_REQUIRED_TYPES,
  validateDocuments,
} from "@components/common/DocumentUploads";

const { TextArea } = Input;
const { Text } = Typography;

const STEPS = [
  { title: "Basic Info" },
  { title: "Vendors" },
  { title: "Line Items" },
  { title: "Options" },
  { title: "Documents" },
  { title: "Review" },
];

const defaultLineItem = () => ({
  key: Date.now(),
  lineCode: "",
  name: "",
  description: "",
  quantity: 1,
  uom: "Unit",
});

export default function CreateBid() {
  const navigate = useNavigate();
  const { id: editId } = useParams();
  const isEdit = Boolean(editId);
  const notify = useNotifier();
  const { skipQuery, canCreateRfq, profileLoading, user } = useBuyerAuth();
  const [step, setStep] = useState(0);
  const hydratedRef = useRef(false);
  const skipCategoryAutoSelectRef = useRef(false);
  const skipDefaultVendorReqsRef = useRef(false);
  const [vendorSearch, setVendorSearch] = useState("");
  const debouncedVendorSearch = useDebouncedValue(vendorSearch);
  const [selectedVendorIds, setSelectedVendorIds] = useState([]);
  const [lineItems, setLineItems] = useState([defaultLineItem()]);
  const [vendorList, setVendorList] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [selectionModes, setSelectionModes] = useState([]);
  const [vendorInviteCategory, setVendorInviteCategory] = useState("");
  const [bidForm] = Form.useForm();
  const [rfqOptions, setRfqOptions] = useState({
    departments: [],
    categories: [],
    departmentCategories: {},
    currencies: [],
    uomOptions: [],
    buyerDocumentTypes: [],
    vendorDocumentTypes: [],
    defaultBuyerRequired: [],
    defaultVendorRequired: [],
  });
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: RFQ_CATEGORIES[0],
    requestingDept: "",
    projectReference: "",
    currency: "INR",
    budgetAmount: null,
    deliveryLocation: "",
    submissionDeadline: null,
    expectedDelivery: null,
    rfqType: RfqType.PRIVATE,
    vendorSelectionMode: VendorSelectionMode.SPECIFIC,
    allowQuotationRevisions: true,
    allowClarifications: true,
    isBlindBidding: false,
    isMultiRoundNegotiation: false,
    negotiationMaxRounds: 3,
    requireTechnicalBid: false,
    leaderboardEnabled: true,
    technicalScoreWeight: 40,
    commercialScoreWeight: 60,
    maxBidRounds: 3,
    commercialComparisonMode: "GRAND_TOTAL",
  });

  const {
    data: existingRfq,
    isLoading: rfqLoading,
    error: rfqError,
  } = useGetRfqQuery(editId, { skip: !isEdit || skipQuery });

  const canEditThisDraft =
    isEdit && existingRfq ? canEditDraftRfq(user, existingRfq) : false;
  const canSave = isEdit ? canEditThisDraft : canCreateRfq;

  useEffect(() => {
    let active = true;
    (async () => {
      const [
        departments,
        categories,
        departmentCategories,
        currencies,
        uomOptions,
        modes,
        buyerDocumentTypes,
        vendorDocumentTypes,
        defaultBuyerRequired,
        defaultVendorRequired,
      ] = await Promise.all([
        rfqOptionsAPI.getDepartments(),
        rfqOptionsAPI.getCategories(),
        rfqOptionsAPI.getDepartmentCategories(),
        rfqOptionsAPI.getCurrencies(),
        rfqOptionsAPI.getUomOptions(),
        vendorOptionsAPI.getSelectionModes(RfqType.PRIVATE),
        rfqOptionsAPI.getBuyerDocumentTypes(),
        rfqOptionsAPI.getVendorDocumentTypes(),
        rfqOptionsAPI.getDefaultBuyerRequired(),
        rfqOptionsAPI.getDefaultVendorRequired(),
      ]);
      if (!active) return;
      setRfqOptions({
        departments,
        categories,
        departmentCategories,
        currencies,
        uomOptions,
        buyerDocumentTypes,
        vendorDocumentTypes,
        defaultBuyerRequired,
        defaultVendorRequired,
      });
      setSelectionModes(modes);
      setForm((prev) => {
        const department =
          prev.requestingDept || departments[0]?.value || prev.requestingDept;
        const deptCategories = categoriesForDepartment(
          departmentCategories,
          department,
        );
        const category = deptCategories.includes(prev.category)
          ? prev.category
          : deptCategories[0] || prev.category;
        const next = {
          ...prev,
          requestingDept: department,
          category,
          currency: prev.currency || currencies[0]?.value || prev.currency,
        };
        bidForm.setFieldsValue({
          requestingDept: next.requestingDept,
          category: next.category,
          currency: next.currency,
        });
        return next;
      });
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isEdit || !existingRfq || hydratedRef.current) return;
    if (existingRfq.status !== "DRAFT") {
      notify("error", {
        message: "Cannot edit",
        description: "Only DRAFT RFQs can be edited.",
      });
      navigate(BUYER_ROUTES.bidDetail(editId), { replace: true });
      return;
    }
    if (!canEditDraftRfq(user, existingRfq)) {
      notify("error", {
        message: "Permission denied",
        description: "You can only edit draft RFQs you created.",
      });
      navigate(BUYER_ROUTES.bidDetail(editId), { replace: true });
      return;
    }

    hydratedRef.current = true;
    skipDefaultVendorReqsRef.current = true;
    if (
      (existingRfq.vendorSelectionMode ?? "") === VendorSelectionMode.CATEGORY
    ) {
      skipCategoryAutoSelectRef.current = true;
      setVendorInviteCategory(existingRfq.category ?? "");
    }

    setForm({
      title: existingRfq.title ?? "",
      description: existingRfq.description ?? "",
      category: existingRfq.category ?? RFQ_CATEGORIES[0],
      requestingDept: existingRfq.requestingDept ?? "",
      projectReference: existingRfq.projectReference ?? "",
      currency: existingRfq.currency ?? "INR",
      budgetAmount:
        existingRfq.budgetAmount == null
          ? null
          : Number(existingRfq.budgetAmount),
      deliveryLocation: existingRfq.deliveryLocation ?? "",
      submissionDeadline: existingRfq.submissionDeadline
        ? dayjs(existingRfq.submissionDeadline)
        : null,
      expectedDelivery: existingRfq.expectedDelivery
        ? dayjs(existingRfq.expectedDelivery)
        : null,
      rfqType: existingRfq.rfqType ?? RfqType.PRIVATE,
      vendorSelectionMode:
        existingRfq.vendorSelectionMode ?? VendorSelectionMode.SPECIFIC,
      allowQuotationRevisions: existingRfq.allowQuotationRevisions ?? true,
      allowClarifications: existingRfq.allowClarifications ?? true,
      isBlindBidding: existingRfq.isBlindBidding ?? false,
      isMultiRoundNegotiation: existingRfq.isMultiRoundNegotiation ?? false,
      negotiationMaxRounds: existingRfq.negotiationMaxRounds ?? 3,
      requireTechnicalBid: existingRfq.requireTechnicalBid ?? false,
      leaderboardEnabled: existingRfq.leaderboardEnabled !== false,
      technicalScoreWeight: existingRfq.technicalScoreWeight ?? 40,
      commercialScoreWeight: existingRfq.commercialScoreWeight ?? 60,
      maxBidRounds: existingRfq.maxBidRounds ?? 3,
      commercialComparisonMode:
        existingRfq.commercialComparisonMode ?? "GRAND_TOTAL",
    });
    bidForm.setFieldsValue({
      title: existingRfq.title ?? "",
      description: existingRfq.description ?? "",
      category: existingRfq.category ?? RFQ_CATEGORIES[0],
      requestingDept: existingRfq.requestingDept ?? "",
      projectReference: existingRfq.projectReference ?? "",
      currency: existingRfq.currency ?? "INR",
      budgetAmount:
        existingRfq.budgetAmount == null
          ? null
          : Number(existingRfq.budgetAmount),
      deliveryLocation: existingRfq.deliveryLocation ?? "",
      submissionDeadline: existingRfq.submissionDeadline
        ? dayjs(existingRfq.submissionDeadline)
        : null,
      expectedDelivery: existingRfq.expectedDelivery
        ? dayjs(existingRfq.expectedDelivery)
        : null,
      rfqType: existingRfq.rfqType ?? RfqType.PRIVATE,
      vendorSelectionMode:
        existingRfq.vendorSelectionMode ?? VendorSelectionMode.SPECIFIC,
      allowQuotationRevisions: existingRfq.allowQuotationRevisions ?? true,
      allowClarifications: existingRfq.allowClarifications ?? true,
      isBlindBidding: existingRfq.isBlindBidding ?? false,
      isMultiRoundNegotiation: existingRfq.isMultiRoundNegotiation ?? false,
      negotiationMaxRounds: existingRfq.negotiationMaxRounds ?? 3,
      requireTechnicalBid: existingRfq.requireTechnicalBid ?? false,
      leaderboardEnabled: existingRfq.leaderboardEnabled !== false,
      technicalScoreWeight: existingRfq.technicalScoreWeight ?? 40,
      commercialScoreWeight: existingRfq.commercialScoreWeight ?? 60,
      maxBidRounds: existingRfq.maxBidRounds ?? 3,
      commercialComparisonMode:
        existingRfq.commercialComparisonMode ?? "GRAND_TOTAL",
    });

    const lines = (existingRfq.lineItems ?? []).map((item, index) => ({
      key: item.id ?? `line-${index}`,
      lineCode: item.lineCode ?? "",
      name: item.name ?? "",
      description: item.description ?? "",
      quantity: Number(item.quantity) || 1,
      uom: item.uom ?? "Unit",
    }));
    setLineItems(lines.length ? lines : [defaultLineItem()]);
    setSelectedVendorIds(
      (existingRfq.invitedVendors ?? []).map((row) => row.vendorId),
    );
    setDocuments(attachmentsToDocumentsValue(existingRfq.attachments ?? []));

    const buyerRequired = (existingRfq.documentRequirements ?? [])
      .filter((r) => r.audience === "BUYER_PACKAGE" && r.isRequired)
      .map((r) => r.documentType);
    if (buyerRequired.length) setBuyerRequiredTypes(buyerRequired);

    const vendorReqs = (existingRfq.documentRequirements ?? [])
      .filter((r) => r.audience === "VENDOR_SUBMISSION")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((r) => ({
        documentType: r.documentType,
        enabled: true,
        isRequired: Boolean(r.isRequired),
        isTechnical: Boolean(r.isTechnical),
      }));
    if (vendorReqs.length) setVendorDocRequirements(vendorReqs);
  }, [isEdit, existingRfq, editId, navigate, notify, user]);

  useEffect(() => {
    let active = true;
    (async () => {
      const modes = await vendorOptionsAPI.getSelectionModes(form.rfqType);
      if (!active) return;
      setSelectionModes(modes);
      if (!modes.some((mode) => mode.value === form.vendorSelectionMode)) {
        setField("vendorSelectionMode", modes[0]?.value ?? VendorSelectionMode.SPECIFIC);
        setSelectedVendorIds([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [form.rfqType]);

  useEffect(() => {
    const mode = form.vendorSelectionMode;
    if (
      mode !== VendorSelectionMode.SPECIFIC &&
      mode !== VendorSelectionMode.SEALED
    ) {
      return;
    }
    let active = true;
    setVendorsLoading(true);
    vendorOptionsAPI
      .getAllVendors(debouncedVendorSearch)
      .then((rows) => {
        if (active) setVendorList(rows);
      })
      .finally(() => {
        if (active) setVendorsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [form.vendorSelectionMode, debouncedVendorSearch]);

  useEffect(() => {
    if (form.vendorSelectionMode !== VendorSelectionMode.CATEGORY) return;
    if (!vendorInviteCategory) {
      setVendorList([]);
      return;
    }
    let active = true;
    setVendorsLoading(true);
    vendorOptionsAPI
      .getVendorsByCategory(vendorInviteCategory)
      .then((rows) => {
        if (!active) return;
        setVendorList(rows);
        if (skipCategoryAutoSelectRef.current) {
          skipCategoryAutoSelectRef.current = false;
          setSelectedVendorIds((prev) =>
            prev.filter((id) => rows.some((vendor) => vendor.id === id)),
          );
          return;
        }
        setSelectedVendorIds(rows.map((vendor) => vendor.id));
      })
      .finally(() => {
        if (active) setVendorsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [form.vendorSelectionMode, vendorInviteCategory]);

  useEffect(() => {
    if (form.vendorSelectionMode === VendorSelectionMode.SEALED) {
      setField("isBlindBidding", true);
    }
    if (
      form.vendorSelectionMode === VendorSelectionMode.OPEN &&
      form.rfqType === RfqType.PUBLIC
    ) {
      setSelectedVendorIds([]);
    }
  }, [form.vendorSelectionMode, form.rfqType]);

  const [documents, setDocuments] = useState([]);
  const [buyerRequiredTypes, setBuyerRequiredTypes] = useState(BUYER_REQUIRED_TYPES);
  const [vendorDocRequirements, setVendorDocRequirements] = useState([]);
  const buyerDocTypes = useMemo(
    () =>
      rfqOptions.buyerDocumentTypes?.length
        ? rfqOptions.buyerDocumentTypes.map((row) => row.value ?? row)
        : BUYER_DOC_TYPES,
    [rfqOptions.buyerDocumentTypes],
  );
  const vendorDocTypes = useMemo(
    () =>
      rfqOptions.vendorDocumentTypes?.length
        ? rfqOptions.vendorDocumentTypes.map((row) => row.value ?? row)
        : [],
    [rfqOptions.vendorDocumentTypes],
  );

  useEffect(() => {
    if (!rfqOptions.defaultBuyerRequired?.length) return;
    setBuyerRequiredTypes(rfqOptions.defaultBuyerRequired);
  }, [rfqOptions.defaultBuyerRequired]);

  useEffect(() => {
    if (!vendorDocTypes.length) return;
    if (isEdit && !hydratedRef.current) return;
    if (isEdit && skipDefaultVendorReqsRef.current) {
      skipDefaultVendorReqsRef.current = false;
      return;
    }
    setVendorDocRequirements(
      buildDefaultVendorRequirements(
        vendorDocTypes,
        form.requireTechnicalBid,
        rfqOptions.defaultVendorRequired ?? [],
      ),
    );
  }, [
    vendorDocTypes,
    form.requireTechnicalBid,
    rfqOptions.defaultVendorRequired,
    isEdit,
  ]);

  useEffect(() => {
    if (!form.requireTechnicalBid) return;
    setVendorDocRequirements((prev) =>
      prev.map((row) =>
        row.documentType === "Technical Proposal"
          ? { ...row, enabled: true, isRequired: true, isTechnical: true }
          : row,
      ),
    );
  }, [form.requireTechnicalBid]);

  const enabledVendorRequirements = useMemo(
    () => vendorDocRequirements.filter((row) => row.enabled !== false),
    [vendorDocRequirements],
  );

  const requiredVendorRequirements = useMemo(
    () => enabledVendorRequirements.filter((row) => row.isRequired),
    [enabledVendorRequirements],
  );

  const { missing: missingDocs } = validateDocuments(
    documents,
    buyerRequiredTypes,
  );

  const [createRfq, { isLoading: creating }] = useCreateRfqMutation();
  const [updateRfq, { isLoading: updating }] = useUpdateRfqMutation();
  const saving = creating || updating;

  const currentModeMeta = useMemo(
    () =>
      selectionModes.find((mode) => mode.value === form.vendorSelectionMode) ??
      getModesForRfqType(form.rfqType).find(
        (mode) => mode.value === form.vendorSelectionMode,
      ),
    [selectionModes, form.rfqType, form.vendorSelectionMode],
  );

  const vendors = vendorList;

  const departmentCategoryOptions = useMemo(
    () =>
      toSelectOptions(
        categoriesForDepartment(
          rfqOptions.departmentCategories,
          form.requestingDept,
        ),
      ),
    [rfqOptions.departmentCategories, form.requestingDept],
  );

  const setField = (key, value) => {
    bidForm.setFieldValue(key, value);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const toggleVendor = (id) => {
    setSelectedVendorIds((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  };

  const validationErrors = useMemo(
    () =>
      validateCreateRfqForm(
        form,
        lineItems.filter((item) => item.name?.trim()),
        selectedVendorIds,
      ),
    [form, lineItems, selectedVendorIds],
  );

  const stepValidators = useMemo(
    () => [
      () => form.title.trim().length >= 5 && form.submissionDeadline,
      () =>
        !currentModeMeta?.requiresVendorList || selectedVendorIds.length > 0,
      () =>
        lineItems.some(
          (item) => item.name?.trim() && item.name.trim().length >= 2,
        ),
      () =>
        Number(form.technicalScoreWeight) +
          Number(form.commercialScoreWeight) ===
          100 &&
        Number(form.maxBidRounds) >= 1 &&
        (!form.isMultiRoundNegotiation ||
          Number(form.negotiationMaxRounds) >= 1),
      () =>
        missingDocs.length === 0 &&
        enabledVendorRequirements.length > 0,
      () => validationErrors.length === 0,
    ],
    [
      form,
      selectedVendorIds,
      lineItems,
      validationErrors,
      missingDocs,
      currentModeMeta,
      enabledVendorRequirements.length,
    ],
  );

  const canProceed = stepValidators[step]();

  const STEP_FIELDS = [
    [
      "title",
      "requestingDept",
      "category",
      "budgetAmount",
      "submissionDeadline",
      "expectedDelivery",
    ],
    ["vendorSelectionMode"],
    [],
    [
      "technicalScoreWeight",
      "commercialScoreWeight",
      "maxBidRounds",
      "negotiationMaxRounds",
    ],
    [],
    [],
  ];

  const handleNext = async () => {
    const names = STEP_FIELDS[step];
    if (names.length) {
      try {
        await bidForm.validateFields(names);
      } catch {
        return;
      }
    }
    if (!canProceed) {
      notify("error", {
        message: "Complete this step",
        description: validationErrors[0] || "Fill the required fields before continuing.",
      });
      return;
    }
    setStep((s) => s + 1);
  };

  const handleCreate = async () => {
    if (!canSave) {
      notify("error", {
        message: "Permission denied",
        description: isEdit
          ? "Your account cannot edit RFQs."
          : "Your account cannot create RFQs.",
      });
      return;
    }

    try {
      await bidForm.validateFields();
    } catch {
      return;
    }

    if (validationErrors.length) {
      notify("error", {
        message: "Validation failed",
        description: validationErrors[0],
      });
      return;
    }

    try {
      const values = bidForm.getFieldsValue(true);
      const merged = { ...form, ...values };
      const payload = isEdit
        ? buildUpdateRfqPayload(
            merged,
            lineItems.filter((item) => item.name?.trim()),
            selectedVendorIds,
            documents,
            {
              buyerDocTypes,
              buyerRequiredTypes,
              vendorRequirements: vendorDocRequirements,
            },
          )
        : buildCreateRfqPayload(
            merged,
            lineItems.filter((item) => item.name?.trim()),
            selectedVendorIds,
            documents,
            {
              buyerDocTypes,
              buyerRequiredTypes,
              vendorRequirements: vendorDocRequirements,
            },
          );

      if (isEdit) {
        await updateRfq({ id: editId, ...payload }).unwrap();
        notify("success", {
          message: "RFQ Updated",
          description: `${existingRfq?.rfqCode ?? "Draft RFQ"} saved successfully.`,
        });
        navigate(BUYER_ROUTES.bidDetail(editId));
      } else {
        const result = await createRfq(payload).unwrap();
        notify("success", {
          message: "RFQ Created",
          description: `${result.rfqCode ?? "Draft RFQ"} saved successfully.`,
        });
        navigate(BUYER_ROUTES.bidDetail(result.id));
      }
    } catch (error) {
      notify("error", {
        message: isEdit ? "Update failed" : "Create failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  const renderBasicInfo = () => (
    <Card title="RFQ Details" style={{ borderRadius: 12 }}>
      <Form.Item label="RFQ Visibility" name="rfqType" style={{ marginBottom: 20 }}>
        <Segmented
          options={[
            { label: "Private", value: RfqType.PRIVATE },
            { label: "Public", value: RfqType.PUBLIC },
          ]}
        />
      </Form.Item>
      <Text type="secondary" style={{ display: "block", marginTop: -12, marginBottom: 16 }}>
        {form.rfqType === RfqType.PRIVATE
          ? "Only invited vendors will ever see this RFQ."
          : "All vendors can discover and respond to this RFQ."}
      </Text>
      <Row gutter={[16, 8]}>
        <Col span={24}>
          <Form.Item
            label="RFQ Title"
            name="title"
            rules={[
              { required: true, message: "Enter an RFQ title" },
              { min: 5, message: "Title must be at least 5 characters" },
            ]}
          >
            <Input
              placeholder="e.g. Server Hardware Procurement Q3 2026"
              size="large"
            />
          </Form.Item>
        </Col>
        <Col span={24}>
          <Form.Item label="Description" name="description">
            <TextArea rows={3} placeholder="Detailed requirements..." />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            label="Department"
            name="requestingDept"
            rules={[{ required: true, message: "Select a department" }]}
          >
            <Select
              options={rfqOptions.departments}
              onChange={(department) => {
                const cats = categoriesForDepartment(
                  rfqOptions.departmentCategories,
                  department,
                );
                const nextCategory = cats.includes(form.category)
                  ? form.category
                  : cats[0] || "";
                bidForm.setFieldsValue({
                  requestingDept: department,
                  category: nextCategory,
                });
              }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            label="Category"
            name="category"
            rules={[{ required: true, message: "Select a category" }]}
          >
            <Select
              options={departmentCategoryOptions}
              placeholder={
                form.requestingDept
                  ? "Select a category of this department"
                  : "Select a department first"
              }
              disabled={!form.requestingDept}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Currency" name="currency">
            <Select options={rfqOptions.currencies} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            label={`RFQ Budget (${form.currency})`}
            name="budgetAmount"
            rules={[{ required: true, message: "Enter the RFQ budget" }]}
          >
            <InputNumber min={0} style={{ width: "100%" }} placeholder="Enter budget" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Project Reference" name="projectReference">
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Delivery Location" name="deliveryLocation">
            <Input />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Submission Deadline"
            name="submissionDeadline"
            extra="Vendors must quote by this date. Opening bidding starts the countdown to this deadline."
            rules={[
              { required: true, message: "Set a submission deadline" },
              {
                validator: (_, value) => {
                  if (!value) return Promise.resolve();
                  if (dayjs(value).isBefore(dayjs())) {
                    return Promise.reject(
                      new Error("Deadline must be in the future"),
                    );
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <DatePicker
              style={{ width: "100%" }}
              showTime={{ format: "HH:mm" }}
              format="DD MMM YYYY, HH:mm"
              disabledDate={(d) => d && d < dayjs().startOf("day")}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Expected Delivery"
            name="expectedDelivery"
            rules={[
              {
                validator: (_, value) => {
                  if (!value) return Promise.resolve();
                  const deadline =
                    bidForm.getFieldValue("submissionDeadline") ||
                    form.submissionDeadline;
                  const min = deadline
                    ? dayjs(deadline).startOf("day")
                    : dayjs().startOf("day");
                  if (dayjs(value).startOf("day").isBefore(min)) {
                    return Promise.reject(
                      new Error(
                        "Expected delivery must be on or after the submission deadline",
                      ),
                    );
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <DatePicker
              style={{ width: "100%" }}
              format="DD MMM YYYY"
              disabledDate={(d) => {
                if (!d) return false;
                const min = form.submissionDeadline
                  ? dayjs(form.submissionDeadline).startOf("day")
                  : dayjs().startOf("day");
                return d < min;
              }}
            />
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );

  const renderVendors = () => (
    <Card
      title="Vendor Selection"
      loading={vendorsLoading}
      style={{ borderRadius: 12 }}
      extra={
        currentModeMeta?.requiresVendorList ? (
          <Text type="secondary">{selectedVendorIds.length} selected</Text>
        ) : (
          <Tag color="blue">Open to all vendors</Tag>
        )
      }
    >
      <Form.Item
        label="Selection mode"
        name="vendorSelectionMode"
        style={{ marginBottom: 16 }}
        rules={[{ required: true, message: "Select how vendors are invited" }]}
      >
        <Radio.Group
          onChange={(event) => {
            const nextMode = event.target.value;
            const meta = selectionModes.find((mode) => mode.value === nextMode);
            if (meta) bidForm.setFieldsValue({ rfqType: meta.rfqType });
            if (!meta?.requiresVendorList) setSelectedVendorIds([]);
          }}
        >
          <Space direction="vertical">
            {selectionModes.map((mode) => (
              <Radio key={mode.value} value={mode.value}>
                <Text strong>{mode.label}</Text>
                <br />
                <Text type="secondary">
                  {mode.description}
                </Text>
              </Radio>
            ))}
          </Space>
        </Radio.Group>
      </Form.Item>

      {form.vendorSelectionMode === VendorSelectionMode.CATEGORY && (
        <Form.Item label="Supply category" style={{ marginBottom: 16 }}>
          <Select
            placeholder="Select category to auto-invite vendors"
            value={vendorInviteCategory || undefined}
            onChange={setVendorInviteCategory}
            options={rfqOptions.categories}
          />
        </Form.Item>
      )}

      {form.vendorSelectionMode === VendorSelectionMode.OPEN && (
        <Alert
          type="info"
          showIcon
          title="This RFQ will appear in every vendor's Invitations tab once published."
          style={{ marginBottom: 16 }}
        />
      )}

      {form.vendorSelectionMode === VendorSelectionMode.SEALED && (
        <Alert
          type="warning"
          showIcon
          title="Sealed bidding enabled"
          description="Vendors cannot see competitor activity. Quote amounts stay hidden from the buyer until the RFQ closes."
          style={{ marginBottom: 16 }}
        />
      )}

      {(form.vendorSelectionMode === VendorSelectionMode.SPECIFIC ||
        form.vendorSelectionMode === VendorSelectionMode.SEALED) && (
        <>
          <Input.Search
            placeholder="Search vendors..."
            value={vendorSearch}
            onChange={(e) => setVendorSearch(e.target.value)}
            onSearch={setVendorSearch}
            style={{ marginBottom: 16 }}
            allowClear
          />
          <Space orientation="vertical" style={{ width: "100%" }} size={8}>
            {vendors.length === 0 ? (
              <Alert type="info" title="No active vendors found." showIcon />
            ) : (
              vendors.map((vendor) => (
                <Card
                  key={vendor.id}
                  size="small"
                  hoverable
                  onClick={() => toggleVendor(vendor.id)}
                  style={{
                    borderColor: selectedVendorIds.includes(vendor.id)
                      ? "var(--primary)"
                      : undefined,
                    background: selectedVendorIds.includes(vendor.id)
                      ? "rgba(122, 0, 60, 0.06)"
                      : undefined,
                  }}
                >
                  <Flex justify="space-between" align="center">
                    <Space>
                      <span onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selectedVendorIds.includes(vendor.id)}
                          onChange={() => toggleVendor(vendor.id)}
                        />
                      </span>
                      <div>
                        <Text strong>{vendor.tradingName ?? vendor.name}</Text>
                        <br />
                        <Text type="secondary">
                          {vendor.vendorCode} · {vendor.supplyCategory}
                          {vendor.city ? ` · ${vendor.city}` : ""}
                        </Text>
                      </div>
                    </Space>
                    <Text type="secondary">★ {vendor.rating ?? "—"}</Text>
                  </Flex>
                </Card>
              ))
            )}
          </Space>
        </>
      )}

      {form.vendorSelectionMode === VendorSelectionMode.CATEGORY &&
        vendorInviteCategory && (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title={`${selectedVendorIds.length} vendor(s) matched "${vendorInviteCategory}". Uncheck any you do not want to invite.`}
            />
            <Space orientation="vertical" style={{ width: "100%" }} size={8}>
              {vendors.map((vendor) => (
                <Card
                  key={vendor.id}
                  size="small"
                  hoverable
                  onClick={() => toggleVendor(vendor.id)}
                  style={{
                    borderColor: selectedVendorIds.includes(vendor.id)
                      ? "var(--primary)"
                      : undefined,
                  }}
                >
                  <Checkbox
                    checked={selectedVendorIds.includes(vendor.id)}
                    onChange={() => toggleVendor(vendor.id)}
                  >
                    {vendor.tradingName ?? vendor.name} · {vendor.vendorCode}
                  </Checkbox>
                </Card>
              ))}
            </Space>
          </>
        )}
    </Card>
  );

  const renderLineItems = () => (
    <Card title="Line Items" style={{ borderRadius: 12 }}>
      <Space orientation="vertical" style={{ width: "100%" }} size={12}>
        {lineItems.map((item, index) => (
          <Card key={item.key} size="small" style={{ background: "#fafafa" }}>
            <Flex justify="space-between" style={{ marginBottom: 12 }}>
              <Text strong>Item {index + 1}</Text>
              {lineItems.length > 1 && (
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={async () => {
                    const ok = await confirmDeleteSoft({
                      title: "Remove this line item?",
                      content: "This line will be removed from the RFQ draft.",
                      okText: "Remove",
                    });
                    if (!ok) return;
                    setLineItems((prev) =>
                      prev.filter((row) => row.key !== item.key),
                    );
                  }}
                />
              )}
            </Flex>
            <Row gutter={[12, 12]}>
              <Col xs={24} md={4}>
                <Form.Item label="Code" style={{ marginBottom: 0 }}>
                  <Input
                    placeholder="Code"
                    value={item.lineCode}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row) =>
                          row.key === item.key
                            ? { ...row, lineCode: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  label="Item name"
                  required
                  style={{ marginBottom: 0 }}
                  validateStatus={
                    item.name?.trim().length >= 2
                      ? undefined
                      : item.name
                        ? "error"
                        : undefined
                  }
                  help={
                    item.name && item.name.trim().length < 2
                      ? "At least 2 characters"
                      : undefined
                  }
                >
                  <Input
                    placeholder="Item name"
                    value={item.name}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row) =>
                          row.key === item.key
                            ? { ...row, name: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item
                  label="Quantity"
                  required
                  style={{ marginBottom: 0 }}
                  validateStatus={
                    Number(item.quantity) > 0 ? undefined : "error"
                  }
                >
                  <InputNumber
                    min={0.01}
                    style={{ width: "100%" }}
                    value={item.quantity}
                    onChange={(v) =>
                      setLineItems((prev) =>
                        prev.map((row) =>
                          row.key === item.key ? { ...row, quantity: v } : row,
                        ),
                      )
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={6}>
                <Form.Item label="UOM" required style={{ marginBottom: 0 }}>
                  <Select
                    style={{ width: "100%" }}
                    value={item.uom}
                    onChange={(v) =>
                      setLineItems((prev) =>
                        prev.map((row) =>
                          row.key === item.key ? { ...row, uom: v } : row,
                        ),
                      )
                    }
                    options={rfqOptions.uomOptions}
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <Form.Item label="Description" style={{ marginBottom: 0 }}>
                  <Input
                    placeholder="Description"
                    value={item.description}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row) =>
                          row.key === item.key
                            ? { ...row, description: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() => setLineItems((prev) => [...prev, defaultLineItem()])}
        >
          Add Line Item
        </Button>
      </Space>
    </Card>
  );

  const renderOptions = () => (
    <Card title="Procurement Options" style={{ borderRadius: 12 }}>
      <Row gutter={[16, 16]}>
        {[
          ["allowQuotationRevisions", "Allow vendor revisions"],
          ["allowClarifications", "Allow clarifications"],
          ...(form.vendorSelectionMode !== VendorSelectionMode.SEALED
            ? [["isBlindBidding", "Blind bidding"]]
            : []),
          ["isMultiRoundNegotiation", "Multi-round negotiation"],
          ["requireTechnicalBid", "Require technical bid"],
        ].map(([key, label]) => (
          <Col xs={24} md={12} key={key}>
            <Flex justify="space-between" align="center">
              <Text>{label}</Text>
              <Form.Item name={key} valuePropName="checked" noStyle>
                <Switch />
              </Form.Item>
            </Flex>
          </Col>
        ))}
        <Col xs={24}>
          <Flex justify="space-between" align="flex-start" gap={16} wrap="wrap">
            <div>
              <Text>Leaderboard</Text>
              <div>
                <Text type="secondary">
                  Buyers always see rankings. Vendors see the leaderboard only
                  when this is Active.
                </Text>
              </div>
            </div>
            <Form.Item name="leaderboardEnabled" valuePropName="checked" noStyle>
              <Switch
                checkedChildren="Active"
                unCheckedChildren="Not Active"
              />
            </Form.Item>
          </Flex>
        </Col>
        {form.isMultiRoundNegotiation && (
          <Col xs={24} md={12}>
            <Form.Item
              label="Max negotiation rounds"
              name="negotiationMaxRounds"
              tooltip="Required when multi-round negotiation is enabled"
              rules={[
                { required: true, message: "Enter negotiation rounds" },
                {
                  type: "number",
                  min: 1,
                  max: 10,
                  message: "Must be between 1 and 10",
                },
              ]}
            >
              <InputNumber min={1} max={10} style={{ width: "100%" }} />
            </Form.Item>
          </Col>
        )}
        <Col xs={24} md={12}>
          <Form.Item
            label="Technical score weight (%)"
            name="technicalScoreWeight"
            tooltip="Must sum to 100 with commercial weight"
            rules={[{ required: true, message: "Enter technical weight" }]}
          >
            <InputNumber
              min={0}
              max={100}
              style={{ width: "100%" }}
              onChange={(v) => {
                const tech = v ?? 40;
                bidForm.setFieldsValue({
                  technicalScoreWeight: tech,
                  commercialScoreWeight: 100 - tech,
                });
              }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Commercial score weight (%)"
            name="commercialScoreWeight"
            rules={[
              { required: true, message: "Enter commercial weight" },
              {
                validator: (_, value) => {
                  const tech = Number(
                    bidForm.getFieldValue("technicalScoreWeight") ?? 0,
                  );
                  if (Number(value) + tech !== 100) {
                    return Promise.reject(
                      new Error("Technical and commercial weights must sum to 100"),
                    );
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <InputNumber
              min={0}
              max={100}
              style={{ width: "100%" }}
              onChange={(v) => {
                const comm = v ?? 60;
                bidForm.setFieldsValue({
                  commercialScoreWeight: comm,
                  technicalScoreWeight: 100 - comm,
                });
              }}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Max bid rounds"
            name="maxBidRounds"
            tooltip="Cap on how many bidding rounds can be opened (including reopen)"
            rules={[
              { required: true, message: "Enter max bid rounds" },
              {
                type: "number",
                min: 1,
                max: 10,
                message: "Must be between 1 and 10",
              },
            ]}
          >
            <InputNumber min={1} max={10} style={{ width: "100%" }} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Commercial comparison"
            name="commercialComparisonMode"
            tooltip="How vendor quotes are ranked commercially during evaluation"
            rules={[{ required: true, message: "Select a comparison mode" }]}
          >
            <Select
              options={[
                { value: "GRAND_TOTAL", label: "Grand total (incl. GST)" },
                { value: "LANDED_COST", label: "Landed cost (ex-GST + freight)" },
              ]}
            />
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );

  const renderDocuments = () => (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card title="Buyer package documents" style={{ borderRadius: 12 }}>
        <Alert
          type="info"
          showIcon
          title={
            <Text>
              Mark which buyer package types are required before publish. Required
              types must have at least one file uploaded.
            </Text>
          }
          style={{ marginBottom: 16, borderRadius: 8 }}
        />
        <DocumentUploads
          value={documents}
          onChange={setDocuments}
          docTypes={buyerDocTypes}
          requiredDocTypes={buyerRequiredTypes}
          showRequiredToggle={true}
          label="RFQ Documents"
          entity="rfq"
        />
        <div style={{ marginTop: 16 }}>
          <Text strong style={{ display: "block", marginBottom: 8 }}>
            Required buyer document types
          </Text>
          <Space wrap>
            {buyerDocTypes.map((type) => (
              <Checkbox
                key={type}
                checked={buyerRequiredTypes.includes(type)}
                onChange={(e) => {
                  setBuyerRequiredTypes((prev) =>
                    e.target.checked
                      ? [...prev, type]
                      : prev.filter((item) => item !== type),
                  );
                }}
              >
                {type}
              </Checkbox>
            ))}
          </Space>
        </div>
      </Card>

      <Card title="Vendor submission requirements" style={{ borderRadius: 12 }}>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16, borderRadius: 8 }}
          title="Define what vendors must upload when quoting on this RFQ."
          description="Enable a document type and turn on Required to make it mandatory for every vendor quotation."
        />
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          {vendorDocRequirements.map((row, index) => (
            <Flex
              key={row.documentType}
              justify="space-between"
              align="center"
              wrap="wrap"
              gap={8}
              style={{
                padding: "10px 12px",
                border: "1px solid #e5e7eb",
                borderRadius: 8,
                background: row.enabled ? "#fff" : "#f9fafb",
              }}
            >
              <Space wrap>
                <Checkbox
                  checked={row.enabled !== false}
                  onChange={(e) => {
                    setVendorDocRequirements((prev) =>
                      prev.map((item, idx) =>
                        idx === index
                          ? { ...item, enabled: e.target.checked }
                          : item,
                      ),
                    );
                  }}
                >
                  {row.documentType}
                </Checkbox>
                {row.isTechnical && <Tag color="blue">Technical envelope</Tag>}
              </Space>
              <Space>
                <Text type="secondary">
                  Required
                </Text>
                <Switch
                  size="small"
                  checked={Boolean(row.isRequired)}
                  disabled={row.enabled === false}
                  onChange={(checked) => {
                    setVendorDocRequirements((prev) =>
                      prev.map((item, idx) =>
                        idx === index ? { ...item, isRequired: checked } : item,
                      ),
                    );
                  }}
                />
              </Space>
            </Flex>
          ))}
        </Space>
        {enabledVendorRequirements.length === 0 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 16 }}
            title="Enable at least one vendor document type"
            description="Vendors need to know which files to submit with their quotation."
          />
        )}
      </Card>
    </Space>
  );

  const renderReview = () => (
    <Space orientation="vertical" style={{ width: "100%" }} size={16}>
      {validationErrors.length > 0 && (
        <Alert
          type="error"
          showIcon
          title="Please fix the following before creating the RFQ."
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {validationErrors.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          }
        />
      )}
      <Card title="Summary" style={{ borderRadius: 12 }}>
        <Row gutter={[16, 8]}>
          <Col span={8}>
            <Text type="secondary">Title</Text>
            <div>{form.title}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Category</Text>
            <div>
              {form.category} · {form.requestingDept}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Visibility</Text>
            <div>
              {form.rfqType} · {form.vendorSelectionMode}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Currency</Text>
            <div>{form.currency}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">RFQ Budget</Text>
            <div>
              {form.budgetAmount == null
                ? "—"
                : formatCurrency(form.budgetAmount, form.currency)}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Vendors</Text>
            <div>
              {currentModeMeta?.requiresVendorList
                ? `${selectedVendorIds.length} invited`
                : "Open to all vendors"}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Line items</Text>
            <div>{lineItems.filter((i) => i.name?.trim()).length} items</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Leaderboard</Text>
            <div>{form.leaderboardEnabled ? "Active" : "Not Active"}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Vendor revisions</Text>
            <div>{form.allowQuotationRevisions ? "Allowed" : "Off"}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Clarifications</Text>
            <div>{form.allowClarifications ? "Allowed" : "Off"}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Blind bidding</Text>
            <div>
              {form.vendorSelectionMode === VendorSelectionMode.SEALED ||
              form.isBlindBidding
                ? "On"
                : "Off"}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Technical bid</Text>
            <div>{form.requireTechnicalBid ? "Required" : "Not required"}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Score weights</Text>
            <div>
              Technical {form.technicalScoreWeight}% · Commercial{" "}
              {form.commercialScoreWeight}%
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Max bid rounds</Text>
            <div>{form.maxBidRounds}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Commercial comparison</Text>
            <div>
              {form.commercialComparisonMode === "LANDED_COST"
                ? "Landed cost (ex-GST + freight)"
                : "Grand total (incl. GST)"}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Expected delivery</Text>
            <div>
              {form.expectedDelivery
                ? dayjs(form.expectedDelivery).format("DD MMM YYYY")
                : "—"}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Submission deadline</Text>
            <div>
              {form.submissionDeadline
                ? dayjs(form.submissionDeadline).format("DD MMM YYYY, HH:mm")
                : "—"}
            </div>
          </Col>
          {form.isMultiRoundNegotiation ? (
            <Col span={8}>
              <Text type="secondary">Negotiation rounds</Text>
              <div>{form.negotiationMaxRounds}</div>
            </Col>
          ) : null}
          <Col span={8}>
            <Text type="secondary">Documents</Text>
            <div>
              {documents.reduce((sum, d) => sum + (d.files?.length || 0), 0)}{" "}
              buyer file(s)
            </div>
          </Col>
          <Col span={24}>
            <Text type="secondary">Mandatory vendor documents</Text>
            <div style={{ marginTop: 4 }}>
              {requiredVendorRequirements.length ? (
                requiredVendorRequirements.map((row) => (
                  <Tag key={row.documentType} color="red" style={{ marginBottom: 4 }}>
                    {row.documentType}
                  </Tag>
                ))
              ) : (
                <Text type="secondary">None marked as required</Text>
              )}
            </div>
          </Col>
          {enabledVendorRequirements.filter((row) => !row.isRequired).length > 0 && (
            <Col span={24}>
              <Text type="secondary">Optional vendor documents</Text>
              <div style={{ marginTop: 4 }}>
                {enabledVendorRequirements
                  .filter((row) => !row.isRequired)
                  .map((row) => (
                    <Tag key={row.documentType} style={{ marginBottom: 4 }}>
                      {row.documentType}
                    </Tag>
                  ))}
              </div>
            </Col>
          )}
        </Row>
      </Card>
    </Space>
  );

  const stepContent = [
    renderBasicInfo,
    renderVendors,
    renderLineItems,
    renderOptions,
    renderDocuments,
    renderReview,
  ];
  if (profileLoading || (isEdit && rfqLoading)) {
    return (
      <AppLayout>
        <PageShell
          title={isEdit ? "Edit Bid" : "Create Bid"}
          subtitle="Loading…"
          backPath={BUYER_ROUTES.allBids}
        >
          <Flex justify="center" style={{ padding: 48 }}>
            <Spin size="large" />
          </Flex>
        </PageShell>
      </AppLayout>
    );
  }

  if (isEdit && rfqError) {
    return (
      <AppLayout>
        <PageShell
          title="Edit Bid"
          subtitle="RFQ could not be loaded"
          backPath={BUYER_ROUTES.allBids}
        >
          <Alert
            type="error"
            showIcon
            title="Failed to load this RFQ for editing."
          />
        </PageShell>
      </AppLayout>
    );
  }

  if (!canSave && !skipQuery) {
    return (
      <AppLayout>
        <PageShell
          title={isEdit ? "Edit Bid" : "Create Bid"}
          subtitle={
            isEdit
              ? "You do not have permission to edit RFQs"
              : "You do not have permission to create RFQs"
          }
          backPath={BUYER_ROUTES.allBids}
        >
          <Alert
            type="warning"
            showIcon
            title="Viewer accounts can browse bids but cannot create or edit RFQs."
          />
        </PageShell>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title={isEdit ? "Edit Bid" : "Create Bid"}
        subtitle={
          isEdit
            ? `Update draft ${existingRfq?.rfqCode ?? "RFQ"} before publishing`
            : "Create a new RFQ and invite vendors"
        }
        backPath={
          isEdit ? BUYER_ROUTES.bidDetail(editId) : BUYER_ROUTES.allBids
        }
      >
        <Form
          form={bidForm}
          layout="vertical"
          initialValues={form}
          onValuesChange={(_, all) => setForm((prev) => ({ ...prev, ...all }))}
          onFinish={() => {
            if (step === STEPS.length - 1) handleCreate();
          }}
        >
          <Steps
            current={step}
            items={STEPS}
            style={{ marginBottom: 24 }}
            onChange={(s) => s < step && setStep(s)}
          />

          {stepContent[step]()}

          <Flex justify="space-between" style={{ marginTop: 24 }}>
            <Button
              icon={<ArrowLeftOutlined />}
              disabled={step === 0}
              onClick={() => setStep((s) => s - 1)}
            >
              Previous
            </Button>
            {step < STEPS.length - 1 ? (
              <Button type="primary" onClick={handleNext}>
                Next
              </Button>
            ) : (
              <Button
                type="primary"
                htmlType="submit"
                icon={<CheckOutlined />}
                loading={saving}
              >
                {isEdit ? "Save Changes" : "Create RFQ"}
              </Button>
            )}
          </Flex>
        </Form>
      </PageShell>
    </AppLayout>
  );
}
