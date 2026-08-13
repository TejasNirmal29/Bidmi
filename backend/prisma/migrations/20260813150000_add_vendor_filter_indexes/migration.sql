-- Indexes for vendor dashboard filters (Negotiation / Clarification / Vendor)
CREATE INDEX IF NOT EXISTS "negotiations_vendorId_idx" ON "negotiations"("vendorId");
CREATE INDEX IF NOT EXISTS "clarifications_vendorId_idx" ON "clarifications"("vendorId");
CREATE INDEX IF NOT EXISTS "vendors_verificationStatus_idx" ON "vendors"("verificationStatus");
