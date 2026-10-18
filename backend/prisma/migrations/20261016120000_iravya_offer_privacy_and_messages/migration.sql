ALTER TABLE "iravya_service_offers"
  ADD COLUMN "public_name" TEXT;

CREATE TABLE "iravya_service_messages" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "sender_role" TEXT NOT NULL,
  "sender_name" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_service_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_service_messages_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "iravya_service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "iravya_service_messages_request_id_created_at_idx"
  ON "iravya_service_messages"("request_id", "created_at");

CREATE TABLE "iravya_service_offer_attachments" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "tier" "IravyaOfferTier" NOT NULL,
  "display_name" TEXT NOT NULL,
  "stored_path" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "file_size_bytes" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_service_offer_attachments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_service_offer_attachments_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "iravya_service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "iravya_service_offer_attachments_request_id_tier_idx"
  ON "iravya_service_offer_attachments"("request_id", "tier");
