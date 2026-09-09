-- Dedupe duplicate SPEND rows per PO, then ensure the partial unique index exists.
-- (Index may already exist from 20260903120000; CREATE IF NOT EXISTS keeps this idempotent.)

DELETE FROM "budget_transactions" bt
USING "budget_transactions" newer
WHERE bt.type = 'SPEND'
  AND newer.type = 'SPEND'
  AND bt."purchaseOrderId" IS NOT NULL
  AND bt."purchaseOrderId" = newer."purchaseOrderId"
  AND bt.id <> newer.id
  AND (
    bt."occurredAt" < newer."occurredAt"
    OR (bt."occurredAt" = newer."occurredAt" AND bt.id < newer.id)
  );

CREATE UNIQUE INDEX IF NOT EXISTS "budget_transactions_po_spend_unique"
  ON "budget_transactions"("purchaseOrderId")
  WHERE type = 'SPEND' AND "purchaseOrderId" IS NOT NULL;
