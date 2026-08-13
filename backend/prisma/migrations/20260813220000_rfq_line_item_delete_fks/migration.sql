-- Allow hard-deleting RFQs that have quotation/PO lines referencing RFQ line items.
ALTER TABLE "quotation_lines" DROP CONSTRAINT IF EXISTS "quotation_lines_rfqLineItemId_fkey";
ALTER TABLE "quotation_lines"
  ADD CONSTRAINT "quotation_lines_rfqLineItemId_fkey"
  FOREIGN KEY ("rfqLineItemId") REFERENCES "rfq_line_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "purchase_order_lines" DROP CONSTRAINT IF EXISTS "purchase_order_lines_rfqLineItemId_fkey";
ALTER TABLE "purchase_order_lines"
  ADD CONSTRAINT "purchase_order_lines_rfqLineItemId_fkey"
  FOREIGN KEY ("rfqLineItemId") REFERENCES "rfq_line_items"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
