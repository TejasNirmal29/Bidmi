-- Keep the historic Procurement tiers intact while adding the canonical
-- Enterprise bundle tier used by BID MI's plan catalog.
ALTER TYPE "IravyaProcurementTier" ADD VALUE IF NOT EXISTS 'DIAMOND';
