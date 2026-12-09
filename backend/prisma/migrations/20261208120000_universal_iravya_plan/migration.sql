-- Add the current non-tiered Iravya entitlement label. Keep historic enum
-- values and subscription rows intact for audit and compatibility.
ALTER TYPE "IravyaProcurementTier" ADD VALUE IF NOT EXISTS 'UNIVERSAL';
