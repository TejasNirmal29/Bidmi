import { AppError } from "@/middlewares/error.middleware.mts";
import { enterpriseInquiryRepository } from "./repository.mts";
import { canTransitionEnterpriseInquiry, type EnterpriseInquiryStatus } from "./state.mts";

type CreateInquiry = {
  idempotencyKey: string;
  organization: string;
  contactName: string;
  email: string;
  phone?: string;
  selectedPlan?: "BASIC" | "BUSINESS" | "ENTERPRISE";
  interval?: "MONTH" | "YEAR";
  message: string;
};

export class EnterpriseSalesService {
  constructor(private readonly repository = enterpriseInquiryRepository) {}

  async createInquiry(input: CreateInquiry) {
    const existing = await this.repository.findByIdempotencyKey(input.idempotencyKey);
    if (existing) return { id: existing.id, status: existing.status, replayed: true };
    try {
      const created = await this.repository.create({
        idempotencyKey: input.idempotencyKey,
        organization: input.organization,
        contactName: input.contactName,
        email: input.email,
        phone: input.phone ?? null,
        selectedPlan: input.selectedPlan ?? "ENTERPRISE",
        interval: input.interval ?? "MONTH",
        message: `[Selected plan: ${input.selectedPlan ?? "ENTERPRISE"} ${input.interval ?? "MONTH"}] ${input.message}`,
      });
      return { id: created.id, status: created.status, replayed: false };
    } catch (error) {
      // Concurrent retries can race the pre-read; resolve only the unique-key case.
      if ((error as { code?: string })?.code !== "P2002") throw error;
      const replay = await this.repository.findByIdempotencyKey(input.idempotencyKey);
      if (!replay) throw error;
      return { id: replay.id, status: replay.status, replayed: true };
    }
  }

  list(input: { status?: EnterpriseInquiryStatus; limit: number; cursor?: string }) {
    return this.repository.list(input);
  }

  async updateStatus(id: string, next: Exclude<EnterpriseInquiryStatus, "NEW">) {
    const current = await this.repository.findById(id);
    if (!current) throw new AppError("Enterprise inquiry not found", 404);
    if (!canTransitionEnterpriseInquiry(current.status, next)) {
      throw new AppError("Enterprise inquiry cannot move to the requested status", 409);
    }
    const updated = await this.repository.updateStatus(id, current.status, next);
    if (!updated) throw new AppError("Enterprise inquiry changed; reload and try again", 409);
    return updated;
  }
}

export const enterpriseSalesService = new EnterpriseSalesService();
