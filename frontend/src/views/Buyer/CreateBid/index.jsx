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
  Space,
  Steps,
  Switch,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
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
import {
  clearCreateBidDraft,
  readCreateBidDraft,
  restoreFormDates,
  serializeCreateBidDraft,
  writeCreateBidDraft,
  draftHasProgress,
} from "@utils/buyer/createBidDraft";
import { canEditRfq, canCreateRfq } from "@utils/auth/roles";
import { validateCreateRfqForm } from "@utils/buyer/validation";
import { negotiationMaxThreadsFromRfq } from "@utils/negotiation";
import { categoriesForDepartment, toSelectOptions } from "@utils/buyer/rfqLists";
import Helpers from "@helpers/common";
import DocumentUploads, {
  BUYER_DOC_TYPES,
  VENDOR_COMMERCIAL_TYPES,
  validateDocuments,
} from "@components/common/DocumentUploads";
import DocumentTypeAdder from "@components/common/DocumentTypeAdder";
import VendorSelect from "@components/common/VendorSelect";
import SearchableSelect from "@components/common/SearchableSelect";
import TermsClausesEditor from "@components/common/TermsClausesEditor";
import {
  clausesFromDefaultTemplate,
  serializeTermsPlain,
} from "@utils/termsClauses";
import { buildDirectoryVendorOptions } from "@utils/buyer/vendorSelect";
import {
  DEFAULT_LEADERBOARD_VISIBILITY,
  describeLeaderboardVisibility,
  validateLeaderboardVisibility,
} from "@utils/rfq/leaderboard";
import {
  COMMERCIAL_COMPARISON_OPTIONS,
  describeCommercialComparisonMode,
  describeVendorQuoteRequirements,
} from "@utils/rfq/commercial-comparison";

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

const INITIAL_FORM = {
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
  isBlindBidding: false,
  allowNegotiations: true,
  negotiationMaxThreads: 1,
  leaderboardEnabled: true,
  ...DEFAULT_LEADERBOARD_VISIBILITY,
  termsAndConditions: serializeTermsPlain(clausesFromDefaultTemplate("rfq")),
  commercialComparisonMode: "GRAND_TOTAL",
};

function OptionRow({ title, description, hint, control }) {
  return (
    <Flex
      justify="space-between"
      align="flex-start"
      gap={24}
      style={{
        width: "100%",
        padding: "14px 16px",
        border: "1px solid #e5e7eb",
        borderRadius: 10,
        background: "#fff",
        minHeight: 64,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <Text strong style={{ display: "block", lineHeight: "22px" }}>
          {title}
          {hint ? (
            <Tooltip title={hint}>
              <InfoCircleOutlined
                style={{ marginLeft: 6, color: "#8c8c8c", fontSize: 13 }}
              />
            </Tooltip>
          ) : null}
        </Text>
        {description ? (
          <Text type="secondary" style={{ display: "block", marginTop: 4 }}>
            {description}
          </Text>
        ) : null}
      </div>
      <div
        style={{
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          minHeight: 22,
        }}
      >
        {control}
      </div>
    </Flex>
  );
}

function HintCheckbox({ label, hint, ...checkboxProps }) {
  return (
    <Checkbox {...checkboxProps}>
      <Space size={4} align="center">
        <span>{label}</span>
        <Tooltip title={hint}>
          <InfoCircleOutlined
            style={{ color: "#8c8c8c", fontSize: 13, cursor: "help" }}
            onClick={(e) => e.preventDefault()}
          />
        </Tooltip>
      </Space>
    </Checkbox>
  );
}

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
  const [resumedDraft, setResumedDraft] = useState(false);
  const hydratedRef = useRef(false);
  const skipCategoryAutoSelectRef = useRef(false);
  const wizardRestoredRef = useRef(false);
  const allowPersistRef = useRef(false);
  const createSubmissionInFlightRef = useRef(false);
  const [submissionCompleted, setSubmissionCompleted] = useState(false);
  const [vendorSearch, setVendorSearch] = useState("");
  const debouncedVendorSearch = useDebouncedValue(vendorSearch);
  const [selectedVendorIds, setSelectedVendorIds] = useState([]);
  const [lineItems, setLineItems] = useState([defaultLineItem()]);
  const [vendorList, setVendorList] = useState([]);
  const [vendorPagination, setVendorPagination] = useState(null);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [vendorLoadError, setVendorLoadError] = useState(false);
  const [vendorReload, setVendorReload] = useState(0);
  const [optionsLoadError, setOptionsLoadError] = useState(false);
  const [optionsReload, setOptionsReload] = useState(0);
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
  const [form, setForm] = useState(() => ({ ...INITIAL_FORM }));

  const {
    data: existingRfq,
    isLoading: rfqLoading,
    error: rfqError,
  } = useGetRfqQuery(editId, { skip: !isEdit || skipQuery });

  const canEditThisRfq =
    isEdit && existingRfq ? canEditRfq(user, existingRfq) : false;
  const canSave = isEdit ? canEditThisRfq : canCreateRfq;

  useEffect(() => {
    let active = true;
    setOptionsLoadError(false);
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
      const currentForm = bidForm.getFieldsValue(true);
      const department =
        currentForm.requestingDept || departments[0]?.value || currentForm.requestingDept;
      const deptCategories = categoriesForDepartment(
        departmentCategories,
        department,
      );
      const category = deptCategories.includes(currentForm.category)
        ? currentForm.category
        : deptCategories[0] || currentForm.category;
      const currency = currentForm.currency || currencies[0]?.value || currentForm.currency;
      const optionDefaults = { requestingDept: department, category, currency };
      // Keep Ant Design's form update outside the React state updater. Calling
      // setFieldsValue from inside setForm's updater runs during render in
      // concurrent mode and produced React render-phase update warnings.
      bidForm.setFieldsValue(optionDefaults);
      setForm((prev) => ({ ...prev, ...optionDefaults }));
    })().catch(() => {
      if (active) setOptionsLoadError(true);
    });
    return () => {
      active = false;
    };
  }, [optionsReload]);

  useEffect(() => {
    if (!isEdit || !existingRfq || hydratedRef.current) return;
    if (!canEditRfq(user, existingRfq)) {
      notify("error", {
        message: "Cannot edit",
        description:
          existingRfq.status === "CANCELLED"
            ? "You do not have permission to restore this cancelled RFQ."
            : "Only draft or cancelled RFQs can be edited.",
      });
      navigate(BUYER_ROUTES.bidDetail(editId), { replace: true });
      return;
    }

    hydratedRef.current = true;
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
      isBlindBidding: existingRfq.isBlindBidding ?? false,
      allowNegotiations: existingRfq.allowNegotiations !== false,
      negotiationMaxThreads: negotiationMaxThreadsFromRfq(existingRfq),
      leaderboardEnabled: existingRfq.leaderboardEnabled !== false,
      leaderboardShowRank: existingRfq.leaderboardShowRank !== false,
      leaderboardShowNames: existingRfq.leaderboardShowNames === true,
      leaderboardShowPrices: existingRfq.leaderboardShowPrices !== false,
      leaderboardOwnRankOnly: existingRfq.leaderboardOwnRankOnly === true,
      termsAndConditions: existingRfq.termsAndConditions ?? "",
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
      isBlindBidding: existingRfq.isBlindBidding ?? false,
      allowNegotiations: existingRfq.allowNegotiations !== false,
      negotiationMaxThreads: negotiationMaxThreadsFromRfq(existingRfq),
      leaderboardEnabled: existingRfq.leaderboardEnabled !== false,
      leaderboardShowRank: existingRfq.leaderboardShowRank !== false,
      leaderboardShowNames: existingRfq.leaderboardShowNames === true,
      leaderboardShowPrices: existingRfq.leaderboardShowPrices !== false,
      leaderboardOwnRankOnly: existingRfq.leaderboardOwnRankOnly === true,
      termsAndConditions: existingRfq.termsAndConditions ?? "",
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
    const docsValue = attachmentsToDocumentsValue(existingRfq.attachments ?? []);
    setDocuments(docsValue);

    const buyerReqs = (existingRfq.documentRequirements ?? [])
      .filter((r) => r.audience === "BUYER_PACKAGE")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    setAddedBuyerTypes([
      ...new Set([
        ...buyerReqs.map((r) => r.documentType),
        ...docsValue.map((d) => d.type).filter(Boolean),
      ]),
    ]);
    setBuyerRequiredTypes(
      buyerReqs.filter((r) => r.isRequired).map((r) => r.documentType),
    );

    const vendorReqs = (existingRfq.documentRequirements ?? [])
      .filter((r) => r.audience === "VENDOR_SUBMISSION")
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((r) => ({
        documentType: r.documentType,
        enabled: true,
        isRequired: Boolean(r.isRequired),
        isTechnical: Boolean(r.isTechnical),
      }));
    setVendorDocRequirements(vendorReqs);

    const saved = user?.id ? readCreateBidDraft(user.id, editId) : null;
    if (typeof saved?.step === "number") {
      setStep(Math.min(Math.max(saved.step, 0), STEPS.length - 1));
    }
    allowPersistRef.current = true;
  }, [isEdit, existingRfq, editId, navigate, notify, user]);

  useEffect(() => {
    if (isEdit || wizardRestoredRef.current || profileLoading) return;
    wizardRestoredRef.current = true;
    const draft = user?.id ? readCreateBidDraft(user.id) : null;
    if (draft && draftHasProgress(draft)) {
      if (typeof draft.step === "number") {
        setStep(Math.min(Math.max(draft.step, 0), STEPS.length - 1));
      }
      if (draft.form) {
        const restored = restoreFormDates(draft.form);
        setForm((prev) => ({
          ...prev,
          ...restored,
          requestingDept: restored.requestingDept || prev.requestingDept,
          category: restored.category || prev.category,
          currency: restored.currency || prev.currency,
        }));
        bidForm.setFieldsValue(restored);
      }
      if (Array.isArray(draft.lineItems) && draft.lineItems.length) {
        setLineItems(draft.lineItems);
      }
      if (Array.isArray(draft.selectedVendorIds)) {
        setSelectedVendorIds(draft.selectedVendorIds);
      }
      if (Array.isArray(draft.documents)) setDocuments(draft.documents);
      if (Array.isArray(draft.addedBuyerTypes)) {
        setAddedBuyerTypes(draft.addedBuyerTypes);
      }
      if (Array.isArray(draft.buyerRequiredTypes)) {
        setBuyerRequiredTypes(draft.buyerRequiredTypes);
      }
      if (Array.isArray(draft.vendorDocRequirements)) {
        setVendorDocRequirements(draft.vendorDocRequirements);
      }
      if (typeof draft.vendorInviteCategory === "string") {
        setVendorInviteCategory(draft.vendorInviteCategory);
      }
      setResumedDraft(true);
    }
    allowPersistRef.current = true;
  }, [isEdit, profileLoading, user?.id, bidForm]);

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
    })().catch(() => {
      if (active) setOptionsLoadError(true);
    });
    return () => {
      active = false;
    };
  }, [form.rfqType, optionsReload]);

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
    setVendorLoadError(false);
    setVendorPagination(null);
    vendorOptionsAPI
      .getAllVendors(debouncedVendorSearch)
      .then((result) => {
        if (active) {
          setVendorList(result.vendors);
          setVendorPagination(result.pagination);
        }
      })
      .catch(() => {
        if (active) {
          setVendorList([]);
          setVendorLoadError(true);
        }
      })
      .finally(() => {
        if (active) setVendorsLoading(false);
      });
    return () => {
      active = false;
      setVendorsLoading(false);
    };
  }, [form.vendorSelectionMode, debouncedVendorSearch, vendorReload]);

  useEffect(() => {
    if (form.vendorSelectionMode !== VendorSelectionMode.CATEGORY) return;
    if (!vendorInviteCategory) {
      setVendorList([]);
      setVendorPagination(null);
      setVendorsLoading(false);
      return;
    }
    let active = true;
    setVendorsLoading(true);
    setVendorLoadError(false);
    setVendorPagination(null);
    vendorOptionsAPI
      .getVendorsByCategory(vendorInviteCategory)
      .then((result) => {
        if (!active) return;
        setVendorList(result.vendors);
        setVendorPagination(result.pagination);
        if (skipCategoryAutoSelectRef.current) {
          skipCategoryAutoSelectRef.current = false;
          setSelectedVendorIds((prev) =>
            prev.filter((id) => result.vendors.some((vendor) => vendor.id === id)),
          );
          return;
        }
        setSelectedVendorIds(result.vendors.map((vendor) => vendor.id));
      })
      .catch(() => {
        if (active) {
          setVendorList([]);
          setVendorLoadError(true);
        }
      })
      .finally(() => {
        if (active) setVendorsLoading(false);
      });
    return () => {
      active = false;
      setVendorsLoading(false);
    };
  }, [form.vendorSelectionMode, vendorInviteCategory, vendorReload]);

  const loadMoreVendors = async () => {
    if (!vendorPagination || vendorPagination.page >= vendorPagination.totalPages) return;
    const nextPage = vendorPagination.page + 1;
    setVendorsLoading(true);
    setVendorLoadError(false);
    try {
      const result = form.vendorSelectionMode === VendorSelectionMode.CATEGORY
        ? await vendorOptionsAPI.getVendorsByCategory(vendorInviteCategory, nextPage)
        : await vendorOptionsAPI.getAllVendors(debouncedVendorSearch, nextPage);
      setVendorList((current) => {
        const existingIds = new Set(current.map((vendor) => vendor.id));
        return [...current, ...result.vendors.filter((vendor) => !existingIds.has(vendor.id))];
      });
      if (form.vendorSelectionMode === VendorSelectionMode.CATEGORY) {
        setSelectedVendorIds((current) => [
          ...new Set([...current, ...result.vendors.map((vendor) => vendor.id)]),
        ]);
      }
      setVendorPagination(result.pagination);
    } catch {
      setVendorLoadError(true);
    } finally {
      setVendorsLoading(false);
    }
  };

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
  const [addedBuyerTypes, setAddedBuyerTypes] = useState([]);
  const [buyerRequiredTypes, setBuyerRequiredTypes] = useState([]);
  const [vendorDocRequirements, setVendorDocRequirements] = useState([]);
  const buyerDocCatalog = useMemo(
    () =>
      rfqOptions.buyerDocumentTypes?.length
        ? rfqOptions.buyerDocumentTypes.map((row) => row.value ?? row)
        : BUYER_DOC_TYPES,
    [rfqOptions.buyerDocumentTypes],
  );
  const vendorDocCatalog = useMemo(
    () =>
      rfqOptions.vendorDocumentTypes?.length
        ? rfqOptions.vendorDocumentTypes.map((row) => row.value ?? row)
        : VENDOR_COMMERCIAL_TYPES,
    [rfqOptions.vendorDocumentTypes],
  );
  const buyerDocTypes = useMemo(() => {
    const fromDocs = documents.map((row) => row.type).filter(Boolean);
    return [...new Set([...addedBuyerTypes, ...fromDocs])];
  }, [addedBuyerTypes, documents]);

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
  const saving = creating || updating || submissionCompleted;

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
      () => {
        const negotiationOk =
          !form.allowNegotiations ||
          (Number(form.negotiationMaxThreads) >= 1 &&
            Number(form.negotiationMaxThreads) <= 10);
        const leaderboardOk =
          form.leaderboardEnabled === false ||
          validateLeaderboardVisibility(form).length === 0;
        return negotiationOk && leaderboardOk;
      },
      () => missingDocs.length === 0,
      () => validationErrors.length === 0,
    ],
    [
      form,
      selectedVendorIds,
      lineItems,
      validationErrors,
      missingDocs,
      currentModeMeta,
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
      "negotiationMaxThreads",
    ],
    [],
    [],
  ];

  const persistLocalWizard = (nextStep = step) => {
    if (!user?.id) return;
    writeCreateBidDraft(
      user.id,
      isEdit ? editId : null,
      serializeCreateBidDraft({
        step: nextStep,
        form: { ...form, ...bidForm.getFieldsValue(true) },
        lineItems,
        selectedVendorIds,
        documents,
        addedBuyerTypes,
        buyerRequiredTypes,
        vendorDocRequirements,
        vendorInviteCategory,
      }),
    );
  };

  const wizardSnapshot = useMemo(
    () => ({
      step,
      form,
      lineItems,
      selectedVendorIds,
      documents,
      addedBuyerTypes,
      buyerRequiredTypes,
      vendorDocRequirements,
      vendorInviteCategory,
    }),
    [
      step,
      form,
      lineItems,
      selectedVendorIds,
      documents,
      addedBuyerTypes,
      buyerRequiredTypes,
      vendorDocRequirements,
      vendorInviteCategory,
    ],
  );
  const debouncedWizard = useDebouncedValue(wizardSnapshot, 800);

  useEffect(() => {
    if (!allowPersistRef.current || !user?.id) return;
    writeCreateBidDraft(
      user.id,
      isEdit ? editId : null,
      serializeCreateBidDraft(debouncedWizard),
    );
  }, [debouncedWizard, user?.id, isEdit, editId]);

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
    const nextStep = Math.min(step + 1, STEPS.length - 1);
    persistLocalWizard(nextStep);
    setStep(nextStep);
  };

  const handlePrevious = () => {
    const nextStep = Math.max(step - 1, 0);
    persistLocalWizard(nextStep);
    setStep(nextStep);
  };

  const startOver = () => {
    allowPersistRef.current = false;
    if (user?.id) clearCreateBidDraft(user.id, isEdit ? editId : null);
    setResumedDraft(false);
    setStep(0);
    setForm({ ...INITIAL_FORM });
    bidForm.setFieldsValue({ ...INITIAL_FORM });
    setLineItems([defaultLineItem()]);
    setSelectedVendorIds([]);
    setDocuments([]);
    setAddedBuyerTypes([]);
    setBuyerRequiredTypes([]);
    setVendorDocRequirements([]);
    setVendorInviteCategory("");
    window.setTimeout(() => {
      allowPersistRef.current = true;
    }, 900);
  };

  const handleCreate = async () => {
    // Lock synchronously before validation. React state and mutation loading
    // flags update after the event loop, so rapid duplicate submits can reach
    // the create endpoint before the button becomes disabled.
    if (createSubmissionInFlightRef.current) return;
    createSubmissionInFlightRef.current = true;
    let submittedSuccessfully = false;

    try {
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
        submittedSuccessfully = true;
        setSubmissionCompleted(true);
        if (user?.id) clearCreateBidDraft(user.id, editId);
        notify("success", {
          message: "RFQ Updated",
          description: `${existingRfq?.rfqCode ?? "Draft RFQ"} saved successfully.`,
        });
        navigate(BUYER_ROUTES.bidDetail(editId));
      } else {
        const result = await createRfq(payload).unwrap();
        submittedSuccessfully = true;
        setSubmissionCompleted(true);
        if (user?.id) clearCreateBidDraft(user.id);
        notify("success", {
          message: "RFQ Created",
          description: `${result.rfqCode ?? "Draft RFQ"} saved. Publish from Bid Detail when you are ready.`,
        });
        navigate(`${BUYER_ROUTES.bidDetail(result.id)}?publish=1`);
      }
    } catch (error) {
      notify("error", {
        message: isEdit ? "Update failed" : "Create failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      // Keep the lock after success until navigation unmounts this form.
      // A second click can arrive after the first request resolves but before
      // the SPA route change finishes, so unlocking here can create a second RFQ.
      if (!submittedSuccessfully) createSubmissionInFlightRef.current = false;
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
              maxLength={300}
              showCount
            />
          </Form.Item>
        </Col>
        <Col span={24}>
          <Form.Item label="Description" name="description">
            <TextArea rows={3} maxLength={2000} showCount placeholder="Detailed requirements..." />
          </Form.Item>
        </Col>
        <Col span={24}>
          <Form.Item
            label="Terms and conditions"
            name="termsAndConditions"
          >
            <Input.TextArea
              rows={7}
              maxLength={5000}
              showCount
              placeholder="Enter RFQ terms and conditions..."
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            label="Department"
            name="requestingDept"
            rules={[{ required: true, message: "Select a department" }]}
          >
            <SearchableSelect
              data-testid="rfq-requesting-department"
              options={rfqOptions.departments}
              placeholder="Search department"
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
            <SearchableSelect
              options={departmentCategoryOptions}
              placeholder={
                form.requestingDept
                  ? "Search category"
                  : "Select a department first"
              }
              disabled={!form.requestingDept}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Currency" name="currency">
            <SearchableSelect
              options={rfqOptions.currencies}
              placeholder="Search currency"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            label={`RFQ Budget (${form.currency})`}
            name="budgetAmount"
            rules={[{ required: true, message: "Enter the RFQ budget" }]}
          >
            <InputNumber min={0} max={1_000_000_000_000} style={{ width: "100%" }} placeholder="Enter budget" />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Project Reference" name="projectReference">
            <Input maxLength={200} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Delivery Location" name="deliveryLocation">
            <Input maxLength={200} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            label="Submission Deadline"
            name="submissionDeadline"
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
      {vendorLoadError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
          title="Could not load vendors"
          description={
            <Button type="link" onClick={() => setVendorReload((value) => value + 1)}>
              Try again
            </Button>
          }
        />
      )}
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
          <SearchableSelect
            placeholder="Search category to auto-invite vendors"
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
          title="Public discovery — no mass email"
          description="Once published, this RFQ appears in every vendor's Invitations tab. Bidmi does not email all vendors automatically. Add specific invites only if you want targeted invitation emails."
          style={{ marginBottom: 16 }}
        />
      )}

      {form.vendorSelectionMode === VendorSelectionMode.SEALED && (
        <Alert
          type="warning"
          showIcon
          title="Sealed bidding enabled"
          description="Vendors cannot see competitor activity. Quote amounts stay hidden from the buyer until the RFQ closes. Publish emails go only to the vendors you select below."
          style={{ marginBottom: 16 }}
        />
      )}

      {(form.vendorSelectionMode === VendorSelectionMode.SPECIFIC ||
        form.vendorSelectionMode === VendorSelectionMode.SEALED) && (
        <>

          <VendorSelect
            placeholder="Search and add by name, code, category, or city"
            options={buildDirectoryVendorOptions(vendors, selectedVendorIds)}
            value={undefined}
            onSearch={setVendorSearch}
            onSelect={(id) => {
              if (id && !selectedVendorIds.includes(id)) toggleVendor(id);
            }}
            style={{ width: "100%", marginBottom: 16 }}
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
                          {vendor.vendorCode} ·{" "}
                          {(vendor.supplyCategories ?? vendor.categories)?.length
                            ? (vendor.supplyCategories ?? vendor.categories).join(", ")
                            : vendor.category || "—"}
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
              title={`${vendorPagination?.total ?? vendors.length} active vendor(s) match "${vendorInviteCategory}"; ${selectedVendorIds.length} selected.`}
              description="Review the matching vendors and uncheck anyone you do not want. Load more to include the next group. On publish, only selected vendors receive an invitation."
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
            {vendorPagination && vendorPagination.page < vendorPagination.totalPages && (
              <Flex justify="space-between" align="center" style={{ marginTop: 12 }}>
                <Text type="secondary">
                  Showing {vendorList.length} of {vendorPagination.total} matching vendors
                </Text>
                <Button onClick={loadMoreVendors} loading={vendorsLoading}>
                  Load more and select next 50
                </Button>
              </Flex>
            )}
          </>
        )}
      {(form.vendorSelectionMode === VendorSelectionMode.SPECIFIC ||
        form.vendorSelectionMode === VendorSelectionMode.SEALED) &&
        vendorPagination && vendorPagination.page < vendorPagination.totalPages && (
          <Flex justify="space-between" align="center" style={{ marginTop: 12 }}>
            <Text type="secondary">
              Showing {vendorList.length} of {vendorPagination.total} matching vendors
            </Text>
            <Button onClick={loadMoreVendors} loading={vendorsLoading}>
              Load more vendors
            </Button>
          </Flex>
        )}
    </Card>
  );

  const renderLineItems = () => (
    <Card title="Line Items" style={{ borderRadius: 12 }}>
      <Space orientation="vertical" style={{ width: "100%" }} size={12}>
        {lineItems.map((item, index) => (
          <Card key={item.key} size="small" style={{ background: "#fafafa" }}>
            <Flex justify="space-between" align="center" style={{ marginBottom: 12 }}>
              <Space size={8} align="center">
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: 28,
                    height: 28,
                    padding: "0 8px",
                    borderRadius: 8,
                    background: "rgba(122, 0, 60, 0.08)",
                    color: "#7a003c",
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  {index + 1}
                </span>
                <Text type="secondary" style={{ fontSize: 12 }}>Sr. No.</Text>
              </Space>
              <Space size={4}>
                {lineItems.length > 1 && (
                  <>
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Move item ${index + 1} up`}
                      icon={<ArrowUpOutlined />}
                      disabled={index === 0}
                      onClick={() =>
                        setLineItems((prev) => {
                          if (index <= 0) return prev;
                          const next = [...prev];
                          [next[index - 1], next[index]] = [next[index], next[index - 1]];
                          return next;
                        })
                      }
                    />
                    <Button
                      type="text"
                      size="small"
                      aria-label={`Move item ${index + 1} down`}
                      icon={<ArrowDownOutlined />}
                      disabled={index === lineItems.length - 1}
                      onClick={() =>
                        setLineItems((prev) => {
                          if (index >= prev.length - 1) return prev;
                          const next = [...prev];
                          [next[index], next[index + 1]] = [next[index + 1], next[index]];
                          return next;
                        })
                      }
                    />
                  </>
                )}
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
              </Space>
            </Flex>
            <Row gutter={[12, 12]}>
              <Col xs={24} md={4}>
                <Form.Item label="Code" style={{ marginBottom: 0 }}>
                  <Input
                    placeholder="Code"
                    maxLength={20}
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
                    maxLength={200}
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
                    aria-label="Quantity"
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
                  <SearchableSelect
                    style={{ width: "100%" }}
                    placeholder="Search UOM"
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
                    maxLength={500}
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
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <OptionRow
          title="Allow vendor revisions"
          description="Vendors can update their quotation while bidding is open."
          control={
            <Form.Item name="allowQuotationRevisions" valuePropName="checked" noStyle>
              <Switch />
            </Form.Item>
          }
        />
        {form.vendorSelectionMode !== VendorSelectionMode.SEALED && (
          <OptionRow
            title="Blind bidding"
            description="Vendors cannot see competing quotes while bidding is open."
            control={
              <Form.Item name="isBlindBidding" valuePropName="checked" noStyle>
                <Switch />
              </Form.Item>
            }
          />
        )}
        <OptionRow
          title="Allow Negotiations"
          description="Buyer and vendor can start a private thread while bidding is open. Same for both sides."
          control={
            <Form.Item name="allowNegotiations" valuePropName="checked" noStyle>
              <Switch checkedChildren="Active" unCheckedChildren="Not Active" />
            </Form.Item>
          }
        />
        {form.allowNegotiations !== false && (
          <OptionRow
            title="Max threads per vendor"
            description="How many separate private chats each vendor can have on this RFQ. Use 1 for a single conversation; use 2–10 when you may need follow-up threads after closing one."
            control={
              <Form.Item
                name="negotiationMaxThreads"
                rules={[
                  { required: true, message: "Enter max threads" },
                  {
                    type: "number",
                    min: 1,
                    max: 10,
                    message: "1–10",
                  },
                ]}
                style={{ marginBottom: 0 }}
              >
                <InputNumber min={1} max={10} style={{ width: 88 }} />
              </Form.Item>
            }
          />
        )}
        <OptionRow
          title="Leaderboard"
          description="When active, choose what vendors see on the live and published leaderboard. Buyers always see the full ranking table."
          hint="Vendors only see what you enable below. Use own rank only for a private reverse-auction feel; add names or prices when you want more transparency."
          control={
            <Tooltip title="Turn on to let vendors see live or published rankings (based on your visibility choices below).">
              <Form.Item name="leaderboardEnabled" valuePropName="checked" noStyle>
                <Switch checkedChildren="Active" unCheckedChildren="Not Active" />
              </Form.Item>
            </Tooltip>
          }
        />
        {form.leaderboardEnabled !== false && (
          <Card
            size="small"
            style={{
              borderRadius: 10,
              border: "1px solid #e5e7eb",
              background: "#fafafa",
            }}
          >
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Text type="secondary">
                Required when leaderboard is active — pick at least one option.
                <Tooltip title="Hover the info icons beside each option for details.">
                  <InfoCircleOutlined
                    style={{ marginLeft: 6, color: "#8c8c8c", fontSize: 13 }}
                  />
                </Tooltip>
              </Text>
              <HintCheckbox
                label="Own rank only (hide other vendors)"
                hint="Vendors see only their position — not a table of competitors. Good for blind or low-disclosure bidding."
                checked={form.leaderboardOwnRankOnly === true}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setField("leaderboardOwnRankOnly", checked);
                  if (checked) {
                    setField("leaderboardShowRank", true);
                  }
                }}
              />
              {!form.leaderboardOwnRankOnly && (
                <Space wrap size={[16, 8]}>
                  <HintCheckbox
                    label="Show ranks (L1, L2…)"
                    hint="Display rank labels on the vendor leaderboard. Lowest quote is L1."
                    checked={form.leaderboardShowRank !== false}
                    onChange={(e) =>
                      setField("leaderboardShowRank", e.target.checked)
                    }
                  />
                  <HintCheckbox
                    label="Show vendor names"
                    hint="Reveal competitor trading names on the board. Leave off to keep vendors anonymous."
                    checked={form.leaderboardShowNames === true}
                    onChange={(e) =>
                      setField("leaderboardShowNames", e.target.checked)
                    }
                  />
                  <HintCheckbox
                    label="Show quoted prices"
                    hint="Show each rank’s quoted amount so vendors can see how competitive they are."
                    checked={form.leaderboardShowPrices !== false}
                    onChange={(e) =>
                      setField("leaderboardShowPrices", e.target.checked)
                    }
                  />
                </Space>
              )}
              {form.leaderboardOwnRankOnly && (
                <Space wrap size={[16, 8]}>
                  <HintCheckbox
                    label="Show my rank"
                    hint="Tell the vendor their L-rank (e.g. L1, L2) without showing other vendors."
                    checked={form.leaderboardShowRank !== false}
                    onChange={(e) =>
                      setField("leaderboardShowRank", e.target.checked)
                    }
                  />
                  <HintCheckbox
                    label="Show my quoted price"
                    hint="Show the vendor their best quoted amount alongside their rank."
                    checked={form.leaderboardShowPrices !== false}
                    onChange={(e) =>
                      setField("leaderboardShowPrices", e.target.checked)
                    }
                  />
                </Space>
              )}
              {validateLeaderboardVisibility(form).map((message) => (
                <Text key={message} type="danger">
                  {message}
                </Text>
              ))}
            </Space>
          </Card>
        )}
        <OptionRow
          title="Commercial comparison"
          description="How vendor quotes are ranked commercially during evaluation. Freight is only requested from vendors when a pricing option that includes freight is selected."
          control={
            <Form.Item
              name="commercialComparisonMode"
              rules={[{ required: true, message: "Select a comparison mode" }]}
              style={{ marginBottom: 0 }}
            >
              <SearchableSelect
                style={{ width: 280 }}
                placeholder="Select pricing basis"
                options={COMMERCIAL_COMPARISON_OPTIONS.map((row) => ({
                  value: row.value,
                  label: row.label,
                }))}
              />
            </Form.Item>
          }
        />

      </Space>
    </Card>
  );

  const addBuyerDocumentType = ({ type, required }) => {
    setAddedBuyerTypes((prev) =>
      prev.includes(type) ? prev : [...prev, type],
    );
    setDocuments((prev) =>
      prev.some((row) => row.type === type)
        ? prev
        : [...prev, { type, files: [] }],
    );
    if (required) {
      setBuyerRequiredTypes((prev) =>
        prev.includes(type) ? prev : [...prev, type],
      );
    }
  };

  const removeBuyerDocumentType = async (type) => {
    const entry = documents.find((row) => row.type === type);
    const hasFiles = (entry?.files ?? []).some(
      (file) => file.fileUrl || file.uploading,
    );
    if (hasFiles) {
      const ok = await confirmDeleteSoft({
        title: "Remove this document type?",
        content: `This also removes uploaded files for “${type}”.`,
        okText: "Remove",
      });
      if (!ok) return;
    }
    setAddedBuyerTypes((prev) => prev.filter((item) => item !== type));
    setBuyerRequiredTypes((prev) => prev.filter((item) => item !== type));
    setDocuments((prev) => prev.filter((row) => row.type !== type));
  };

  const addVendorDocumentType = ({ type, required }) => {
    setVendorDocRequirements((prev) =>
      prev.some((row) => row.documentType === type)
        ? prev
        : [
            ...prev,
            {
              documentType: type,
              enabled: true,
              isRequired: required,
              isTechnical: type === "Technical Proposal",
            },
          ],
    );
  };

  const renderDocuments = () => (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card title="Buyer package documents" style={{ borderRadius: 12 }}>
        <DocumentTypeAdder
          catalog={buyerDocCatalog}
          added={buyerDocTypes}
          onAdd={addBuyerDocumentType}
          placeholder="Select buyer document type"
          addLabel="Add"
        />
        {buyerDocTypes.length === 0 ? (
          <Text type="secondary" style={{ display: "block", marginTop: 12 }}>
            No buyer documents added.
          </Text>
        ) : (
          <div style={{ marginTop: 16 }}>
            <DocumentUploads
              value={documents}
              onChange={setDocuments}
              docTypes={buyerDocTypes}
              requiredDocTypes={buyerRequiredTypes}
              strictDocTypes
              allowCustomTypes={false}
              showRequiredToggle={false}
              hideHeader
              onToggleRequired={(type, checked) => {
                setBuyerRequiredTypes((prev) =>
                  checked
                    ? prev.includes(type)
                      ? prev
                      : [...prev, type]
                    : prev.filter((item) => item !== type),
                );
              }}
              onRemoveType={removeBuyerDocumentType}
              label="RFQ Documents"
              entity="rfq"
            />
          </div>
        )}
        {missingDocs.length > 0 && (
          <Alert
            type="error"
            showIcon
            style={{ marginTop: 16, borderRadius: 8 }}
            title="Required files missing"
            description={`Upload at least one file for: ${missingDocs.join(", ")}`}
          />
        )}
      </Card>

      <Card title="Vendor submission requirements" style={{ borderRadius: 12 }}>
        <DocumentTypeAdder
          catalog={vendorDocCatalog}
          added={vendorDocRequirements.map((row) => row.documentType)}
          onAdd={addVendorDocumentType}
          placeholder="Select vendor document type"
          addLabel="Add"
        />
        {vendorDocRequirements.length > 0 && (
          <Space
            direction="vertical"
            size={10}
            style={{ width: "100%", marginTop: 16 }}
          >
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
                  background: "#fff",
                }}
              >
                <Text strong>{row.documentType}</Text>
                <Space>
                  <Text type="secondary">Required</Text>
                  <Switch
                    size="small"
                    checked={Boolean(row.isRequired)}
                    onChange={(checked) => {
                      setVendorDocRequirements((prev) =>
                        prev.map((item, idx) =>
                          idx === index
                            ? { ...item, isRequired: checked }
                            : item,
                        ),
                      );
                    }}
                  />
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => {
                      setVendorDocRequirements((prev) =>
                        prev.filter((item) => item.documentType !== row.documentType),
                      );
                    }}
                  />
                </Space>
              </Flex>
            ))}
          </Space>
        )}
        {vendorDocRequirements.length === 0 && (
          <Text type="secondary" style={{ display: "block", marginTop: 12 }}>
            No vendor documents requested.
          </Text>
        )}
      </Card>
    </Space>
  );

  const renderReview = () => (
    <Space orientation="vertical" style={{ width: "100%" }} size={16}>
      <Alert
        type="info"
        showIcon
        title={isEdit ? "Review this RFQ, then save your changes." : "Review this RFQ, then create it."}
        description={
          isEdit
            ? "Check the summary below, then save. Publish from Bid Detail when you are ready — invitation emails go to the invite list, with a closing-soon reminder before the deadline."
            : "Check the summary below. Create RFQ saves a draft with your invite list. Publish from Bid Detail to email those vendors; they also get a closing-soon reminder before the deadline."
        }
      />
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
                ? `${selectedVendorIds.length} invited (email on publish)`
                : "Open discovery (no mass email)"}
            </div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Line items</Text>
            <div>{lineItems.filter((i) => i.name?.trim()).length} items</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Leaderboard</Text>
            <div>{describeLeaderboardVisibility(form)}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Negotiations</Text>
            <div>{form.allowNegotiations ? "Active" : "Not Active"}</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">Vendor revisions</Text>
            <div>{form.allowQuotationRevisions ? "Allowed" : "Off"}</div>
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
            <Text type="secondary">Commercial comparison</Text>
            <div>{describeCommercialComparisonMode(form.commercialComparisonMode)}</div>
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
          {form.allowNegotiations !== false ? (
            <Col span={8}>
              <Text type="secondary">Negotiation threads</Text>
              <div>
                {Number(form.negotiationMaxThreads) <= 1
                  ? "One private chat per vendor"
                  : `Up to ${form.negotiationMaxThreads} per vendor`}
              </div>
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
            ? existingRfq?.status === "CANCELLED"
              ? `Restore ${existingRfq?.rfqCode ?? "RFQ"} to draft — save then publish again`
              : `Update draft ${existingRfq?.rfqCode ?? "RFQ"} before publishing`
            : "Create a new RFQ and invite vendors"
        }
        backPath={
          isEdit ? BUYER_ROUTES.bidDetail(editId) : BUYER_ROUTES.allBids
        }
      >
        {optionsLoadError && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            title="Some RFQ options could not be loaded"
            description={
              <Button type="link" onClick={() => setOptionsReload((value) => value + 1)}>
                Try again
              </Button>
            }
          />
        )}
        {isEdit && existingRfq?.status === "CANCELLED" ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Cancelled bid"
            description="Saving changes restores this RFQ to draft. Publish again when you are ready to reopen bidding."
          />
        ) : null}
        <Form
          form={bidForm}
          layout="vertical"
          initialValues={form}
          onValuesChange={(changed, all) => {
            const next = { ...all };
            if (changed.allowNegotiations === false) {
              next.negotiationMaxThreads = 1;
            }
            setForm((prev) => ({ ...prev, ...next }));
          }}
          onFinish={() => {
            if (step === STEPS.length - 1) handleCreate();
          }}
        >
          <Steps
            current={step}
            items={STEPS}
            style={{ marginBottom: 24 }}
            onChange={(target) => {
              if (target >= step) return;
              persistLocalWizard(target);
              setStep(target);
            }}
          />

          {resumedDraft && !isEdit && (
            <Alert
              type="info"
              showIcon
              closable
              onClose={() => setResumedDraft(false)}
              style={{ marginBottom: 16, borderRadius: 8 }}
              title={`Resumed from ${STEPS[step]?.title ?? "your last step"}.`}
              description="Your progress was saved. Continue, or start over."
              action={
                <Button size="small" onClick={startOver}>
                  Start over
                </Button>
              }
            />
          )}

          {stepContent[step]()}

          <Flex justify="space-between" style={{ marginTop: 24 }}>
            <Button
              htmlType="button"
              icon={<ArrowLeftOutlined />}
              disabled={step === 0}
              onClick={handlePrevious}
            >
              Previous
            </Button>
            {step < STEPS.length - 1 ? (
              <Button
                type="primary"
                htmlType="button"
                onClick={handleNext}
              >
                {step === STEPS.length - 2 ? "Review" : "Next"}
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
