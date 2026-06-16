-- CreateEnum
CREATE TYPE "DocumentRequirementAudience" AS ENUM ('BUYER_PACKAGE', 'VENDOR_SUBMISSION');

-- AlterTable
ALTER TABLE "rfqs" ADD COLUMN "commercialUnsealedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "rfq_document_requirements" (
    "id" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "audience" "DocumentRequirementAudience" NOT NULL,
    "documentType" TEXT NOT NULL,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "isTechnical" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rfq_document_requirements_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "quotation_documents" ADD COLUMN "uploadedByUserId" TEXT,
ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "replacedById" TEXT,
ADD COLUMN "checksum" TEXT;

-- CreateIndex
CREATE INDEX "rfq_document_requirements_rfqId_idx" ON "rfq_document_requirements"("rfqId");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_document_requirements_rfqId_audience_documentType_key" ON "rfq_document_requirements"("rfqId", "audience", "documentType");

-- CreateIndex
CREATE INDEX "quotation_documents_uploadedByUserId_idx" ON "quotation_documents"("uploadedByUserId");

-- AddForeignKey
ALTER TABLE "rfq_document_requirements" ADD CONSTRAINT "rfq_document_requirements_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed default vendor submission requirements for existing non-terminal RFQs
INSERT INTO "rfq_document_requirements" ("id", "rfqId", "audience", "documentType", "isRequired", "isTechnical", "sortOrder")
SELECT
  md5(r."id" || v."documentType" || 'vendor')::text,
  r."id",
  'VENDOR_SUBMISSION'::"DocumentRequirementAudience",
  v."documentType",
  true,
  v."isTechnical",
  v."sortOrder"
FROM "rfqs" r
CROSS JOIN (
  VALUES
    ('Commercial Proposal', false, 1),
    ('Compliance Certificate', false, 2)
) AS v("documentType", "isTechnical", "sortOrder")
WHERE r."status" IN ('DRAFT', 'PUBLISHED', 'OPEN', 'EVALUATION')
ON CONFLICT ("rfqId", "audience", "documentType") DO NOTHING;

INSERT INTO "rfq_document_requirements" ("id", "rfqId", "audience", "documentType", "isRequired", "isTechnical", "sortOrder")
SELECT
  md5(r."id" || 'Technical Proposal' || 'vendor')::text,
  r."id",
  'VENDOR_SUBMISSION'::"DocumentRequirementAudience",
  'Technical Proposal',
  true,
  true,
  0
FROM "rfqs" r
WHERE r."requireTechnicalBid" = true
  AND r."status" IN ('DRAFT', 'PUBLISHED', 'OPEN', 'EVALUATION')
ON CONFLICT ("rfqId", "audience", "documentType") DO NOTHING;

INSERT INTO "rfq_document_requirements" ("id", "rfqId", "audience", "documentType", "isRequired", "isTechnical", "sortOrder")
SELECT
  md5(r."id" || v."documentType" || 'buyer')::text,
  r."id",
  'BUYER_PACKAGE'::"DocumentRequirementAudience",
  v."documentType",
  true,
  false,
  v."sortOrder"
FROM "rfqs" r
CROSS JOIN (
  VALUES
    ('BOQ (Bill of Quantities)', 1),
    ('Technical Specifications', 2)
) AS v("documentType", "sortOrder")
WHERE r."status" IN ('DRAFT', 'PUBLISHED', 'OPEN', 'EVALUATION')
ON CONFLICT ("rfqId", "audience", "documentType") DO NOTHING;
