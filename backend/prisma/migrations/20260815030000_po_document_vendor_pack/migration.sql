ALTER TABLE "purchase_order_documents"
  ADD COLUMN IF NOT EXISTS "sendToVendor" BOOLEAN NOT NULL DEFAULT false;

UPDATE "purchase_order_documents"
SET "sendToVendor" = true
WHERE "documentType" IN (
  'Generated PO',
  'Original PO',
  'PO Copy',
  'Annexure',
  'Signed PO',
  'Delivery Challan',
  'Invoice'
);
