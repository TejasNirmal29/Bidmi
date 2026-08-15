-- Snapshot RFQ item copy onto PO lines so PDFs stay stable if the RFQ changes.
ALTER TABLE "purchase_order_lines"
  ADD COLUMN IF NOT EXISTS "itemDescription" TEXT;

UPDATE "purchase_order_lines" AS pol
SET "itemDescription" = rli.description
FROM "rfq_line_items" AS rli
WHERE pol."rfqLineItemId" = rli.id
  AND pol."itemDescription" IS NULL
  AND rli.description IS NOT NULL
  AND btrim(rli.description) <> '';

-- One active LIVE root PO per RFQ. Revisions keep parentPoId and are excluded.
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_one_active_live_root_per_rfq"
ON "purchase_orders" ("rfqId")
WHERE origin = 'LIVE'::"PurchaseOrderOrigin"
  AND "rfqId" IS NOT NULL
  AND "parentPoId" IS NULL
  AND status NOT IN (
    'CANCELLED'::"PurchaseOrderStatus",
    'SUPERSEDED'::"PurchaseOrderStatus"
  );

-- At most one open revision per parent PO.
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_one_open_revision_per_parent"
ON "purchase_orders" ("parentPoId")
WHERE "parentPoId" IS NOT NULL
  AND status NOT IN (
    'CANCELLED'::"PurchaseOrderStatus",
    'SUPERSEDED'::"PurchaseOrderStatus"
  );
