import type { RazorpaySubscriptionProvider, RazorpaySubscriptionSnapshot } from "../../ports/billing-ports.mts";
import type { RazorpayConfig } from "./config.mts";
import { isRetryableProviderStatus } from "./status-mapping.mts";

type JsonObject = Record<string, unknown>;
type FetchLike = typeof fetch;

export class RazorpayProviderError extends Error {
  readonly statusCode?: number;
  readonly providerCode?: string;
  readonly providerDescription?: string;
  readonly retryable: boolean;
  readonly correlationId?: string;

  constructor(
    message: string,
    statusCode?: number,
    providerCode?: string,
    retryable = false,
    correlationId?: string,
    providerDescription?: string,
  ) {
    super(message);
    this.name = "RazorpayProviderError";
    this.statusCode = statusCode;
    this.providerCode = providerCode;
    this.providerDescription = providerDescription;
    this.retryable = retryable;
    this.correlationId = correlationId;
  }
}

export interface RazorpayCustomer {
  id: string;
  name?: string;
  email?: string;
  contact?: string;
}

export interface RazorpayPlan {
  id: string;
  amount: number;
  currency: string;
  period: "monthly" | "yearly";
  interval: 1;
}

export interface RazorpayPayment {
  id: string;
  status: string;
  amount: number;
  currency: string;
  order_id?: string;
  subscription_id?: string;
  invoice_id?: string;
  method?: string;
  captured?: boolean;
  createdAt?: Date | null;
  /**
   * Optional capture timestamp. Note that the documented Razorpay Payment Entity
   * (GET /payments/:id) provides `created_at` and `status: "captured"`, but does NOT
   * include an official `captured_at` field. This property is parsed if present
   * (e.g. from webhook payloads or provider extensions), but must never be assumed.
   */
  capturedAt?: Date | null;
  refund_status?: string | null;
  amount_refunded?: number;
}

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string | null;
  notes?: Record<string, string>;
}

export interface RazorpayOrderPayment {
  id: string;
  orderId: string | null;
  status: string;
  amount: number;
  currency: string;
  captured: boolean;
  amountRefunded: number;
  createdAt: Date | null;
  capturedAt: Date | null;
}

export interface RazorpaySubscriptionInvoice {
  id: string;
  subscriptionId: string;
  status: string;
  paymentId: string | null;
  amount: number;
  amountPaid: number;
  currency: string;
  taxAmount?: number | null;
  invoiceNumber?: string | null;
  shortUrl?: string | null;
  billingStart?: Date | null;
  billingEnd?: Date | null;
  createdAt?: Date | null;
  paidAt: Date | null;
  lineItems?: Array<{ type: string; amount: number; quantity: number }>;
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  return value;
}

function providerDate(value: unknown, field: string): Date | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  }
  const result = new Date(value * 1000);
  if (!Number.isFinite(result.getTime())) throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  return result;
}

/** Razorpay subscription period fields are Unix timestamps with whole-second precision. */
export function normalizeRazorpayTimestampToUnixSeconds(value: Date | null | undefined): number | null {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) return null;
  const seconds = Math.floor(value.getTime() / 1000);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

function subscriptionSnapshot(body: JsonObject): RazorpaySubscriptionSnapshot {
  if (body.has_scheduled_changes != null && typeof body.has_scheduled_changes !== "boolean") {
    throw new RazorpayProviderError("Malformed provider response: subscription.has_scheduled_changes");
  }
  for (const field of ["paid_count", "total_count"] as const) {
    if (body[field] != null && (!Number.isSafeInteger(body[field]) || Number(body[field]) < 0)) {
      throw new RazorpayProviderError(`Malformed provider response: subscription.${field}`);
    }
  }
  if (body.paid_count != null && body.total_count != null && Number(body.paid_count) > Number(body.total_count)) {
    throw new RazorpayProviderError("Malformed provider response: subscription.paid_count exceeds total_count");
  }
  return {
    subscriptionId: requiredString(body.id, "subscription.id"),
    status: requiredString(body.status, "subscription.status"),
    planId: requiredString(body.plan_id, "subscription.plan_id"),
    ...(body.customer_id == null ? {} : { providerCustomerId: requiredString(body.customer_id, "subscription.customer_id") }),
    currentPeriodStart: providerDate(body.current_start, "subscription.current_start"),
    currentPeriodEnd: providerDate(body.current_end, "subscription.current_end"),
    ...(body.paid_count == null ? {} : { paidCount: Number(body.paid_count) }),
    ...(body.total_count == null ? {} : { totalCount: Number(body.total_count) }),
    ...(body.charge_at == null ? {} : { chargeAt: providerDate(body.charge_at, "subscription.charge_at") }),
    ...(body.start_at == null ? {} : { startAt: providerDate(body.start_at, "subscription.start_at") }),
    ...(body.ended_at == null ? {} : { endedAt: providerDate(body.ended_at, "subscription.ended_at") }),
    hasScheduledChanges: body.has_scheduled_changes === true,
    changeScheduledAt: providerDate(body.change_scheduled_at, "subscription.change_scheduled_at"),
    ...(typeof body.cancel_at_cycle_end === "boolean" ? { cancelAtCycleEnd: body.cancel_at_cycle_end } : {}),
  };
}

export class RazorpayHttpProvider implements RazorpaySubscriptionProvider {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: RazorpayConfig, options: { fetch?: FetchLike; timeoutMs?: number; baseUrl?: string } = {}) {
    if (!config.enabled || !config.keyId || !config.keySecret) throw new Error("Razorpay provider is disabled or missing credentials");
    if (config.mode === "razorpay_live" && !config.liveAuthorized) throw new Error("Razorpay live mode is not explicitly authorized");
    this.baseUrl = options.baseUrl ?? "https://api.razorpay.com/v1";
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.authorization = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;
  }

  private readonly authorization: string;

  async createCustomer(input: { name: string; email?: string; contact?: string; referenceId: string; idempotencyKey: string }): Promise<RazorpayCustomer> {
    if (!input.idempotencyKey.trim()) throw new TypeError("A durable internal idempotency key is required");
    const body = await this.request("POST", "/customers", {
      name: input.name,
      ...(input.email ? { email: input.email } : {}),
      ...(input.contact ? { contact: input.contact } : {}),
      notes: { bidmi_reference_id: input.referenceId, bidmi_idempotency_key: input.idempotencyKey },
    }, false, input.idempotencyKey);
    return this.customer(body);
  }

  async findCustomer(customerId: string): Promise<RazorpayCustomer> {
    return this.customer(await this.request("GET", `/customers/${encodeURIComponent(customerId)}`));
  }

  async fetchPlan(planId: string): Promise<JsonObject> {
    return this.request("GET", `/plans/${encodeURIComponent(planId)}`);
  }

  async findPlanByPriceVersion(priceVersionId: string): Promise<JsonObject | null> {
    if (!priceVersionId.trim()) throw new TypeError("A price version ID is required");
    for (let skip = 0; skip < 500; skip += 100) {
      const page = await this.request("GET", `/plans?count=100&skip=${skip}`);
      const items = Array.isArray(page.items) ? page.items.filter(isObject) : [];
      const match = items.find((item) => isObject(item.notes) && item.notes.bidmi_plan_price_version_id === priceVersionId);
      if (match) return match;
      if (items.length < 100) return null;
    }
    return null;
  }

  async createPlan(input: { name: string; amountMinor: number; currency: "INR"; period: "monthly" | "yearly"; interval: 1; idempotencyKey: string }): Promise<RazorpayPlan> {
    if (!input.idempotencyKey.trim()) throw new TypeError("A durable internal idempotency key is required");
    if (!input.name.trim() || input.name.length > 100) throw new TypeError("Plan name must contain 1-100 characters");
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) throw new TypeError("Plan amount must be positive integer paise");
    const body = await this.request("POST", "/plans", {
      period: input.period,
      interval: input.interval,
      item: { name: input.name, amount: input.amountMinor, currency: input.currency },
      notes: { bidmi_plan_price_version_id: input.idempotencyKey },
    }, false, input.idempotencyKey);
    const item = isObject(body.item) ? body.item : {};
    const plan = {
      id: requiredString(body.id, "plan.id"),
      amount: typeof item.amount === "number" ? item.amount : NaN,
      currency: requiredString(item.currency, "plan.item.currency"),
      period: body.period,
      interval: body.interval,
    };
    if (!/^plan_[A-Za-z0-9]+$/.test(plan.id) || plan.amount !== input.amountMinor || plan.currency !== input.currency ||
        plan.period !== input.period || plan.interval !== input.interval) {
      throw new RazorpayProviderError("Razorpay plan response did not match the requested experiment plan");
    }
    return plan as RazorpayPlan;
  }

  async createSubscription(input: {
    razorpayPlanId: string;
    totalCount: number;
    idempotencyKey: string;
    startAt?: Date;
    upfrontAmountMinor?: number;
    upfrontDescription?: string;
    notes?: Record<string, string>;
  }): Promise<{ subscriptionId: string; status: string; shortUrl: string | null; planId: string; startAt: Date | null }> {
    if (!input.idempotencyKey.trim()) throw new TypeError("A durable internal idempotency key is required");
    if (!Number.isInteger(input.totalCount) || input.totalCount < 1 || input.totalCount > 1200) throw new TypeError("totalCount must be an approved integer between 1 and 1200");
    // Razorpay does not document an idempotency header for subscription creation. Do not retry POST;
    // persist the pending internal subscription before this call and reconcile ambiguous timeouts.
    const startAtSeconds = input.startAt ? Math.floor(input.startAt.getTime() / 1000) : undefined;
    if (input.startAt && (!Number.isFinite(input.startAt.getTime()) || !Number.isSafeInteger(startAtSeconds) || startAtSeconds! <= Math.floor(Date.now() / 1000))) {
      throw new TypeError("startAt must be a valid future timestamp");
    }
    if (input.upfrontAmountMinor != null && (!Number.isSafeInteger(input.upfrontAmountMinor) || input.upfrontAmountMinor < 0)) {
      throw new TypeError("upfrontAmountMinor must be a non-negative integer amount in paise");
    }
    const body = await this.request("POST", "/subscriptions", {
      plan_id: input.razorpayPlanId,
      total_count: input.totalCount,
      customer_notify: true,
      ...(startAtSeconds ? { start_at: startAtSeconds } : {}),
      ...(input.upfrontAmountMinor ? { addons: [{ item: {
        name: input.upfrontDescription?.trim() || "One-time prorated plan upgrade",
        amount: input.upfrontAmountMinor,
        currency: "INR",
      } }] } : {}),
      notes: { ...(input.notes ?? {}), bidmi_idempotency_key: input.idempotencyKey },
    }, false, input.idempotencyKey);
    return {
      subscriptionId: requiredString(body.id, "subscription.id"),
      status: requiredString(body.status, "subscription.status"),
      shortUrl: safeHttpsUrl(body.short_url),
      planId: requiredString(body.plan_id, "subscription.plan_id"),
      startAt: providerDate(body.start_at, "subscription.start_at"),
    };
  }

  async fetchSubscription(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    return subscriptionSnapshot(body);
  }

  async cancelSubscription(subscriptionId: string, atPeriodEnd: boolean): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, { cancel_at_cycle_end: atPeriodEnd }, false);
    const snapshot = subscriptionSnapshot(body);
    if (atPeriodEnd && snapshot.cancelAtCycleEnd === undefined && snapshot.status.toLowerCase() === "active") {
      return { ...snapshot, cancelAtCycleEnd: true };
    }
    return snapshot;
  }

  async cancelScheduledSubscriptionChanges(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel_scheduled_changes`, {}, false);
    return subscriptionSnapshot(body);
  }

  async fetchScheduledSubscriptionChanges(subscriptionId: string): Promise<JsonObject> {
    return this.request("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}/retrieve_scheduled_changes`);
  }

  async updateSubscription(subscriptionId: string, input: { planId: string; scheduleChangeAt?: "now" | "cycle_end" }): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("PATCH", `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      plan_id: input.planId,
      schedule_change_at: input.scheduleChangeAt ?? "now",
      customer_notify: true,
    }, false);
    return subscriptionSnapshot(body);
  }

  async createOrder(input: {
    amount: number;
    currency: string;
    receipt: string;
    notes?: Record<string, string>;
    idempotencyKey?: string;
  }): Promise<RazorpayOrder> {
    const body = await this.request("POST", "/orders", {
      amount: input.amount,
      currency: input.currency,
      receipt: input.receipt,
      ...(input.notes ? { notes: input.notes } : {}),
    }, false, input.idempotencyKey);
    return {
      id: requiredString(body.id, "order.id"),
      amount: typeof body.amount === "number" ? body.amount : input.amount,
      currency: requiredString(body.currency, "order.currency"),
      status: requiredString(body.status, "order.status"),
      receipt: typeof body.receipt === "string" ? body.receipt : null,
    };
  }

  async fetchOrder(orderId: string): Promise<RazorpayOrder> {
    const body = await this.request("GET", `/orders/${encodeURIComponent(orderId)}`);
    return {
      id: requiredString(body.id, "order.id"),
      amount: typeof body.amount === "number" ? body.amount : NaN,
      currency: requiredString(body.currency, "order.currency"),
      status: requiredString(body.status, "order.status"),
      receipt: typeof body.receipt === "string" ? body.receipt : null,
      ...(isObject(body.notes) ? { notes: Object.fromEntries(Object.entries(body.notes).filter((entry): entry is [string, string] => typeof entry[1] === "string")) } : {}),
    };
  }

  async fetchOrderPayments(orderId: string): Promise<RazorpayOrderPayment[]> {
    if (!/^order_[A-Za-z0-9]+$/.test(orderId)) throw new TypeError("A valid Razorpay order ID is required");
    const body = await this.request("GET", `/orders/${encodeURIComponent(orderId)}/payments`);
    if (!Array.isArray(body.items)) throw new RazorpayProviderError("Malformed provider response: order payments.items");
    return body.items.filter(isObject).map((payment) => ({
      id: requiredString(payment.id, "payment.id"),
      orderId: typeof payment.order_id === "string" ? payment.order_id : null,
      status: requiredString(payment.status, "payment.status"),
      amount: typeof payment.amount === "number" ? payment.amount : NaN,
      currency: requiredString(payment.currency, "payment.currency"),
      captured: typeof payment.captured === "boolean" ? payment.captured : payment.status === "captured",
      amountRefunded: typeof payment.amount_refunded === "number" ? payment.amount_refunded : 0,
      createdAt: providerDate(payment.created_at, "payment.created_at"),
      capturedAt: payment.captured_at == null ? null : providerDate(payment.captured_at, "payment.captured_at"),
    }));
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    const body = await this.request("GET", `/payments/${encodeURIComponent(paymentId)}`);
    return {
      id: requiredString(body.id, "payment.id"), status: requiredString(body.status, "payment.status"),
      amount: typeof body.amount === "number" ? body.amount : NaN,
      currency: requiredString(body.currency, "payment.currency"),
      captured: typeof body.captured === "boolean" ? body.captured : body.status === "captured",
      ...(typeof body.order_id === "string" ? { order_id: body.order_id } : {}),
      ...(typeof body.subscription_id === "string" ? { subscription_id: body.subscription_id } : {}),
      ...(typeof body.invoice_id === "string" && /^inv_[A-Za-z0-9]+$/.test(body.invoice_id) ? { invoice_id: body.invoice_id } : {}),
      ...(typeof body.method === "string" ? { method: body.method } : {}),
      createdAt: providerDate(body.created_at, "payment.created_at"),
      capturedAt: body.captured_at != null ? providerDate(body.captured_at, "payment.captured_at") : null,
      ...(typeof body.refund_status === "string" ? { refund_status: body.refund_status } : {}),
      ...(typeof body.amount_refunded === "number" ? { amount_refunded: body.amount_refunded } : {}),
    };
  }

  async fetchInvoice(invoiceId: string): Promise<RazorpaySubscriptionInvoice> {
    if (!/^inv_[A-Za-z0-9]+$/.test(invoiceId)) throw new TypeError("A valid Razorpay invoice ID is required");
    const invoice = await this.request("GET", `/invoices/${encodeURIComponent(invoiceId)}`);
    const subscriptionId = requiredString(invoice.subscription_id, "invoice.subscription_id");
    return {
      id: requiredString(invoice.id, "invoice.id"),
      subscriptionId,
      status: requiredString(invoice.status, "invoice.status"),
      paymentId: typeof invoice.payment_id === "string" && /^pay_[A-Za-z0-9]+$/.test(invoice.payment_id) ? invoice.payment_id : null,
      amount: typeof invoice.amount === "number" ? invoice.amount : NaN,
      amountPaid: typeof invoice.amount_paid === "number" ? invoice.amount_paid : NaN,
      currency: requiredString(invoice.currency, "invoice.currency"),
      taxAmount: typeof invoice.tax_amount === "number" ? invoice.tax_amount : null,
      invoiceNumber: typeof invoice.invoice_number === "string" && invoice.invoice_number.trim() ? invoice.invoice_number.trim() : null,
      shortUrl: safeHttpsUrl(invoice.short_url),
      billingStart: providerDate(invoice.billing_start, "invoice.billing_start"),
      billingEnd: providerDate(invoice.billing_end, "invoice.billing_end"),
      paidAt: providerDate(invoice.paid_at, "invoice.paid_at"),
      lineItems: Array.isArray(invoice.line_items) ? invoice.line_items.filter(isObject).map((item) => ({
        type: typeof item.type === "string" ? item.type : "",
        amount: typeof item.amount === "number" ? item.amount : NaN,
        quantity: typeof item.quantity === "number" ? item.quantity : 1,
      })) : [],
    };
  }

  async fetchSubscriptionPayments(subscriptionId: string, count = 100): Promise<RazorpayPayment[]> {
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("count must be between 1 and 100");
    const invoices = await this.fetchSubscriptionInvoices(subscriptionId, count);
    const payments: RazorpayPayment[] = [];
    for (const invoice of invoices) if (invoice.paymentId) payments.push(await this.fetchPayment(invoice.paymentId));
    return payments;
  }

  async fetchSubscriptionInvoices(subscriptionId: string, count = 100, skip = 0): Promise<RazorpaySubscriptionInvoice[]> {
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new TypeError("A valid Razorpay subscription ID is required");
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("count must be between 1 and 100");
    if (!Number.isSafeInteger(skip) || skip < 0 || skip > 10_000) throw new RangeError("skip must be between 0 and 10000");
    // Razorpay exposes subscription-associated payments through the documented
    // invoice collection endpoint; `/subscriptions/:id/transactions` is not supported.
    const body = await this.request("GET", `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=${count}&skip=${skip}`);
    if (!Array.isArray(body.items)) throw new RazorpayProviderError("Malformed provider response: invoices.items");
    return body.items.filter(isObject).filter((invoice) => invoice.subscription_id === subscriptionId).map((invoice) => ({
      id: requiredString(invoice.id, "invoice.id"), subscriptionId,
      status: requiredString(invoice.status, "invoice.status"),
      paymentId: typeof invoice.payment_id === "string" && /^pay_[A-Za-z0-9]+$/.test(invoice.payment_id) ? invoice.payment_id : null,
      amount: typeof invoice.amount === "number" ? invoice.amount : NaN,
      amountPaid: typeof invoice.amount_paid === "number" ? invoice.amount_paid : NaN,
      currency: requiredString(invoice.currency, "invoice.currency"),
      taxAmount: typeof invoice.tax_amount === "number" ? invoice.tax_amount : null,
      invoiceNumber: typeof invoice.invoice_number === "string" && invoice.invoice_number.trim() ? invoice.invoice_number.trim() : null,
      shortUrl: safeHttpsUrl(invoice.short_url),
      billingStart: providerDate(invoice.billing_start, "invoice.billing_start"),
      billingEnd: providerDate(invoice.billing_end, "invoice.billing_end"),
      createdAt: providerDate(invoice.created_at, "invoice.created_at"),
      paidAt: providerDate(invoice.paid_at, "invoice.paid_at"),
      lineItems: Array.isArray(invoice.line_items) ? invoice.line_items.filter(isObject).map((item) => ({
        type: typeof item.type === "string" ? item.type : "",
        amount: typeof item.amount === "number" ? item.amount : NaN,
        quantity: typeof item.quantity === "number" ? item.quantity : 1,
      })) : [],
    }));
  }

  private customer(value: JsonObject): RazorpayCustomer {
    return {
      id: requiredString(value.id, "customer.id"),
      ...(typeof value.name === "string" ? { name: value.name } : {}),
      ...(typeof value.email === "string" ? { email: value.email } : {}),
      ...(typeof value.contact === "string" ? { contact: value.contact } : {}),
    };
  }

  private async request(method: "GET" | "POST" | "PATCH", path: string, payload?: JsonObject, retrySafe = method === "GET", correlationId?: string): Promise<JsonObject> {
    const attempts = retrySafe ? 3 : 1;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers: {
            Authorization: this.authorization,
            Accept: "application/json",
            ...(payload ? { "Content-Type": "application/json" } : {}),
            ...(correlationId ? { "X-Bidmi-Correlation-Id": correlationId.slice(0, 80) } : {}),
          },
          ...(payload ? { body: JSON.stringify(payload) } : {}),
          signal: controller.signal,
        });
        const responseText = await response.text();
        let parsed: unknown;
        try { parsed = responseText ? JSON.parse(responseText) : {}; } catch { throw new RazorpayProviderError("Provider returned an invalid response", response.status, undefined, false, correlationId); }
        if (!response.ok) {
          const error = isObject(parsed) && isObject(parsed.error) ? parsed.error : {};
          const providerDescription = typeof error.description === "string"
            ? error.description.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240)
            : undefined;
          const normalized = new RazorpayProviderError(
            "Razorpay request failed",
            response.status,
            typeof error.code === "string" ? error.code : undefined,
            isRetryableProviderStatus(response.status),
            response.headers.get("x-razorpay-request-id") ?? correlationId,
            providerDescription,
          );
          if (retrySafe && normalized.retryable && attempt + 1 < attempts) {
            await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
            continue;
          }
          throw normalized;
        }
        if (!isObject(parsed)) throw new RazorpayProviderError("Provider returned an invalid response", response.status);
        return parsed;
      } catch (error) {
        lastError = error;
        if (error instanceof RazorpayProviderError) throw error;
        if (retrySafe && attempt + 1 < attempts) {
          await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
          continue;
        }
        throw new RazorpayProviderError(error instanceof Error && error.name === "AbortError" ? "Razorpay request timed out" : "Razorpay network request failed", undefined, undefined, retrySafe, correlationId);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }
}
