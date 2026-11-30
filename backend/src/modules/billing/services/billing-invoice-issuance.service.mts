import { createHash, randomUUID } from "node:crypto";
import { splitInclusiveSubscriptionGst, type SubscriptionGstComponents } from "../domain/subscription-tax.mts";
import type { InvoiceDraftInput, InvoicePaymentContext } from "../repositories/billing-invoice-issuance.repository.mts";

export interface ApprovedBillingInvoicePolicy {
  tax: {
    approved: boolean;
    decisionRef: string | null;
    pricingMode: "INCLUSIVE" | "EXCLUSIVE" | "OTHER" | null;
    rateBasisPoints: number | null;
    taxRateSource: string | null;
    complianceReference: string | null;
  };
  invoice: {
    approved: boolean;
    decisionRef: string | null;
    issuer: string | null;
    authoritativeDocument: "APPLICATION" | "RAZORPAY" | "OTHER" | null;
    numberingPolicy: string | null;
    complianceReference: string | null;
    allowNonLegalTestDocuments?: boolean;
  };
  supplier: {
    legalName: string;
    address: string;
    stateCode: string;
    gstin: string;
  } | null;
}

export interface ApprovedInvoiceJurisdiction {
  applicable: boolean;
  approvalRef: string;
  classification: string;
  placeOfSupplyCode: string;
  treatment: "IGST" | "CGST_SGST";
}

export interface BillingInvoiceIssueRepository {
  findVerifiedPayment(organizationId: string, paymentId: string): Promise<InvoicePaymentContext | null>;
  findByPayment(organizationId: string, paymentId: string): Promise<{
    id: string; invoiceNumber: string | null; status: string; billingSnapshot: Record<string, unknown>;
    totalMinor: number; documentStorageKey: string | null; documentSha256: string | null;
  } | null>;
  createDraft(input: InvoiceDraftInput): Promise<{ id: string; invoiceNumber: string; status: string; billingSnapshot: Record<string, unknown>; totalMinor: number }>;
  claim(invoiceId: string, organizationId: string): Promise<
    | { kind: "CLAIMED"; token: string; invoice: { id: string; invoiceNumber: string; billingSnapshot: Record<string, unknown> } }
    | { kind: "ISSUED"; invoice: { invoiceNumber: string; documentStorageKey: string; documentSha256: string } }
    | { kind: "BUSY" }
    | { kind: "MISSING" }
  >;
  markIssued(input: { invoiceId: string; organizationId: string; leaseToken: string; storageKey: string; sha256: string; issuedAt: Date }): Promise<boolean>;
  markFailed(input: { invoiceId: string; organizationId: string; leaseToken: string; errorCode: string }): Promise<void>;
}

export interface BillingInvoiceDocumentRenderer {
  render(snapshot: Record<string, unknown>): Promise<Buffer>;
}

export interface BillingInvoiceDocumentStore {
  putIfAbsent(storageKey: string, contents: Buffer): Promise<{ sha256: string }>;
}

export interface InvoiceNumberAllocator {
  allocate(input: { context: InvoicePaymentContext; issuedAt: Date; approvedNumberingReference: string }): Promise<string>;
}

export class BillingInvoiceIssuanceError extends Error {
  constructor(readonly statusCode: number, readonly code: string, message: string) { super(message); this.name = "BillingInvoiceIssuanceError"; }
}

function requiredRef(value: string | null | undefined): value is string { return Boolean(value?.trim()); }

function assertInvoicePolicy(policy: ApprovedBillingInvoicePolicy): asserts policy is ApprovedBillingInvoicePolicy & {
  tax: { decisionRef: string; rateBasisPoints: number; taxRateSource: string; complianceReference: string };
  invoice: { decisionRef: string; numberingPolicy: string; complianceReference: string; authoritativeDocument: "APPLICATION" };
  supplier: NonNullable<ApprovedBillingInvoicePolicy["supplier"]>;
} {
  if (!policy.tax.approved || !requiredRef(policy.tax.decisionRef) || policy.tax.pricingMode !== "INCLUSIVE" ||
    policy.tax.rateBasisPoints == null || !requiredRef(policy.tax.taxRateSource) || !requiredRef(policy.tax.complianceReference)) {
    throw new BillingInvoiceIssuanceError(503, "TAX_POLICY_PENDING", "An approved inclusive tax policy is required before invoice issuance");
  }
  if (!policy.invoice.approved || !requiredRef(policy.invoice.decisionRef) || policy.invoice.authoritativeDocument !== "APPLICATION" ||
    !requiredRef(policy.invoice.numberingPolicy) || !requiredRef(policy.invoice.complianceReference)) {
    throw new BillingInvoiceIssuanceError(503, "INVOICE_POLICY_PENDING", "An approved BID MI invoice issuer and numbering policy are required");
  }
  if (!policy.supplier?.legalName.trim() || !policy.supplier.address.trim() || !policy.supplier.stateCode.trim() || !policy.supplier.gstin.trim()) {
    throw new BillingInvoiceIssuanceError(503, "SUPPLIER_TAX_IDENTITY_PENDING", "Approved supplier legal and GST details are required");
  }
}

function buildSnapshot(input: {
  context: InvoicePaymentContext;
  invoiceNumber: string;
  issuedAt: Date;
  policy: ApprovedBillingInvoicePolicy;
  jurisdiction: ApprovedInvoiceJurisdiction;
}) {
  const { context, policy, jurisdiction } = input;
  if (!jurisdiction.applicable || !jurisdiction.approvalRef.trim() || !jurisdiction.classification.trim() || !jurisdiction.placeOfSupplyCode.trim()) {
    throw new BillingInvoiceIssuanceError(503, "TAX_JURISDICTION_PENDING", "An approved applicable-tax and place-of-supply decision is required");
  }
  if (!context.customer.legalName.trim() || !context.customer.address.trim() || !context.customer.state.trim()) {
    throw new BillingInvoiceIssuanceError(409, "CUSTOMER_BILLING_PROFILE_INCOMPLETE", "Customer billing identity and state are required for tax resolution");
  }
  if (context.priceAmountMinor !== context.paymentAmountMinor || context.currency !== context.priceCurrency) {
    throw new BillingInvoiceIssuanceError(409, "PAYMENT_PRICE_MISMATCH", "Verified payment does not match its immutable approved price");
  }
  const totals: SubscriptionGstComponents & ReturnType<typeof splitInclusiveSubscriptionGst> = splitInclusiveSubscriptionGst({
    grossAmountMinor: context.paymentAmountMinor,
    rateBasisPoints: policy.tax.rateBasisPoints!,
    currency: context.currency,
    applicable: jurisdiction.applicable,
    policyApproved: policy.tax.approved,
    taxPolicyRef: policy.tax.decisionRef!,
    taxClassification: jurisdiction.classification,
    treatment: jurisdiction.treatment,
  });
  if (totals.totalPayableMinor !== context.paymentAmountMinor) throw new BillingInvoiceIssuanceError(409, "INVOICE_TOTAL_MISMATCH", "Invoice total must equal the verified provider charge");
  return {
    application: "BIDMI_CORE",
    invoice: {
      number: input.invoiceNumber,
      date: input.issuedAt.toISOString(),
      issuer: policy.invoice.issuer,
      authority: "APPLICATION",
      ...(context.providerInvoiceId ? { providerInvoiceId: context.providerInvoiceId } : {}),
      ...(context.providerInvoiceStatus ? { providerInvoiceStatus: context.providerInvoiceStatus } : {}),
      ...(context.providerInvoiceUrl ? { providerInvoiceUrl: context.providerInvoiceUrl, razorpayUrl: context.providerInvoiceUrl } : {}),
    },
    supplier: policy.supplier,
    customer: { organizationId: context.organizationId, ...context.customer },
    subscription: {
      id: context.subscriptionId,
      providerSubscriptionId: context.providerSubscriptionId,
      planPriceId: context.planPriceId,
      planCode: context.planCode,
      ...(context.planName ? { planName: context.planName } : {}),
      interval: context.interval,
      priceVersion: context.priceVersion,
      ...(context.servicePeriodStart ? { currentPeriodStart: context.servicePeriodStart.toISOString() } : {}),
      ...(context.servicePeriodEnd ? { currentPeriodEnd: context.servicePeriodEnd.toISOString() } : {}),
    },
    paymentContext: {
      purpose: context.paymentPurpose,
      executionClass: context.executionClass,
      providerOrderId: context.providerOrderId ?? null,
      taxApprovalRef: jurisdiction.approvalRef,
      upgrade: context.upgradeContext ?? null,
    },
    payment: {
      id: context.paymentId,
      providerPaymentId: context.providerPaymentId,
      ...(context.providerInvoiceId ? { providerInvoiceId: context.providerInvoiceId } : {}),
      status: "SUCCEEDED",
      currency: context.currency,
      amountPaidMinor: context.paymentAmountMinor,
    },
    tax: {
      policyRef: policy.tax.decisionRef,
      policyComplianceRef: policy.tax.complianceReference,
      jurisdictionApprovalRef: jurisdiction.approvalRef,
      rateSource: policy.tax.taxRateSource,
      rateBasisPoints: policy.tax.rateBasisPoints,
      classification: jurisdiction.classification,
      placeOfSupplyCode: jurisdiction.placeOfSupplyCode,
      treatment: totals.treatment,
      taxableBaseMinor: totals.baseAmountMinor,
      taxMinor: totals.taxAmountMinor,
      igstMinor: totals.igstMinor,
      cgstMinor: totals.cgstMinor,
      sgstMinor: totals.sgstMinor,
      totalPaidMinor: totals.totalPayableMinor,
    },
    invoicePolicy: { decisionRef: policy.invoice.decisionRef, complianceRef: policy.invoice.complianceReference, numberingPolicy: policy.invoice.numberingPolicy },
  };
}

export class BillingInvoiceIssuanceService {
  constructor(
    private readonly repository: BillingInvoiceIssueRepository,
    private readonly policy: ApprovedBillingInvoicePolicy,
    private readonly resolveJurisdiction: (context: InvoicePaymentContext, policy: ApprovedBillingInvoicePolicy) => Promise<ApprovedInvoiceJurisdiction>,
    private readonly numbering: InvoiceNumberAllocator,
    private readonly renderer: BillingInvoiceDocumentRenderer,
    private readonly documentStore: BillingInvoiceDocumentStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async issue(organizationId: string, paymentId: string) {
    assertInvoicePolicy(this.policy);
    const prior = await this.repository.findByPayment(organizationId, paymentId);
    if (prior && ["ISSUED", "PAID"].includes(prior.status) && prior.invoiceNumber && prior.documentStorageKey && prior.documentSha256) {
      return { status: "ALREADY_ISSUED" as const, invoiceId: prior.id, invoiceNumber: prior.invoiceNumber };
    }
    const context = await this.repository.findVerifiedPayment(organizationId, paymentId);
    if (!context) throw new BillingInvoiceIssuanceError(409, "VERIFIED_PAYMENT_REQUIRED", "Only a tenant-owned, successful, approved-price BID MI payment can be invoiced");
    if (context.paymentPurpose === "UPGRADE") throw new BillingInvoiceIssuanceError(409, "UPGRADE_INVOICE_WORKFLOW_REQUIRED", "Upgrade differential payments require their dedicated upgrade invoice workflow");
    if (!context.customer.historicalProfileVerified) throw new BillingInvoiceIssuanceError(409, "HISTORICAL_PAYMENT_CONTEXT_PENDING", "The payment-time customer billing profile has not been verified");
    const nonLiveExecution = context.executionClass !== "RAZORPAY_LIVE";
    if (nonLiveExecution && !this.policy.invoice.allowNonLegalTestDocuments) {
      throw new BillingInvoiceIssuanceError(409, "NON_LIVE_PAYMENT_LEGAL_INVOICE_BLOCKED", "Test, mock, and synthetic payments cannot produce a legal invoice");
    }
    const existingSnapshot = prior?.billingSnapshot;
    let snapshot: Record<string, unknown>;
    let draft: { id: string; invoiceNumber: string; status: string; billingSnapshot: Record<string, unknown>; totalMinor: number };
    if (prior) {
      if (!prior.invoiceNumber || prior.totalMinor !== context.paymentAmountMinor) throw new BillingInvoiceIssuanceError(409, "IMMUTABLE_INVOICE_CONFLICT", "Existing invoice draft does not match the verified payment");
      snapshot = existingSnapshot!;
      draft = { id: prior.id, invoiceNumber: prior.invoiceNumber, status: prior.status, billingSnapshot: snapshot, totalMinor: prior.totalMinor };
    } else {
      const jurisdiction = await this.resolveJurisdiction(context, this.policy);
      const issuedAt = this.now();
      const invoiceNumber = await this.numbering.allocate({ context, issuedAt, approvedNumberingReference: this.policy.invoice.numberingPolicy! });
      if (!invoiceNumber.trim() || invoiceNumber.length > 100) throw new BillingInvoiceIssuanceError(503, "INVOICE_NUMBER_UNAVAILABLE", "Approved invoice numbering did not produce a valid number");
      snapshot = buildSnapshot({ context, invoiceNumber, issuedAt, policy: this.policy, jurisdiction });
      const totals = snapshot.tax as Record<string, number>;
      draft = await this.repository.createDraft({
        context,
        invoiceNumber,
        billingSnapshot: snapshot,
        taxBreakdown: totals,
        subtotalMinor: totals.taxableBaseMinor!,
        taxMinor: totals.taxMinor!,
        totalMinor: totals.totalPaidMinor!,
      });
      snapshot = draft.billingSnapshot;
    }

    const claim = await this.repository.claim(draft.id, organizationId);
    if (claim.kind === "ISSUED") return { status: "ALREADY_ISSUED" as const, invoiceNumber: claim.invoice.invoiceNumber };
    if (claim.kind === "BUSY") return { status: "ISSUANCE_IN_PROGRESS" as const, invoiceNumber: draft.invoiceNumber };
    if (claim.kind === "MISSING") throw new BillingInvoiceIssuanceError(404, "INVOICE_DRAFT_NOT_FOUND", "Invoice draft was not found for this organization");

    const storageKey = `billing-invoices/${organizationId}/${draft.id}.pdf`;
    try {
      const pdf = await this.renderer.render(claim.invoice.billingSnapshot);
      if (!Buffer.isBuffer(pdf) || pdf.length < 5 || pdf.subarray(0, 4).toString("ascii") !== "%PDF") throw new Error("PDF_RENDER_FAILED");
      const stored = await this.documentStore.putIfAbsent(storageKey, pdf);
      const finalized = await this.repository.markIssued({
        invoiceId: draft.id, organizationId, leaseToken: claim.token, storageKey,
        sha256: stored.sha256, issuedAt: new Date(String((claim.invoice.billingSnapshot.invoice as Record<string, unknown>).date)),
      });
      if (!finalized) throw new Error("ISSUANCE_LEASE_LOST");
      return { status: "ISSUED" as const, invoiceId: draft.id, invoiceNumber: draft.invoiceNumber };
    } catch (error) {
      const message = error instanceof Error ? error.message : "ISSUANCE_FAILED";
      const code = message === "ISSUANCE_LEASE_LOST" ? message : message === "PDF_RENDER_FAILED" ? message : "DOCUMENT_OR_FINALIZATION_FAILED";
      await this.repository.markFailed({ invoiceId: draft.id, organizationId, leaseToken: claim.token, errorCode: code });
      throw new BillingInvoiceIssuanceError(503, code, "Invoice issuance did not complete; the draft is retained for safe retry");
    }
  }
}

export function sha256InvoiceDocument(contents: Buffer): string { return createHash("sha256").update(contents).digest("hex"); }
