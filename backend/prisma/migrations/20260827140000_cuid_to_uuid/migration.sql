-- Remap hardcoded seed IDs and legacy CUID primary keys to UUIDs.
-- FK columns use ON UPDATE CASCADE; denormalized audit_logs.entityId is remapped explicitly.

-- Deterministic UUIDs for seeded plan/org rows (version 7 + RFC variant).
DO $$
DECLARE
  old_id text;
  new_business constant text := '01900000-0000-7000-8000-000000000001';
  new_enterprise constant text := '01900000-0000-7000-8000-000000000002';
  new_default_org constant text := '01900000-0000-7000-8000-000000000010';
BEGIN
  -- BUSINESS plan (by hardcoded id or code)
  SELECT id INTO old_id FROM plans
  WHERE id = 'plan_business'
     OR (code = 'BUSINESS' AND id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
  LIMIT 1;
  IF old_id IS NOT NULL AND old_id IS DISTINCT FROM new_business THEN
    UPDATE plans SET id = new_business WHERE id = old_id;
    UPDATE audit_logs SET "entityId" = new_business
    WHERE "entityType" = 'Plan' AND "entityId" = old_id;
  END IF;

  -- ENTERPRISE plan
  old_id := NULL;
  SELECT id INTO old_id FROM plans
  WHERE id = 'plan_enterprise'
     OR (code = 'ENTERPRISE' AND id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
  LIMIT 1;
  IF old_id IS NOT NULL AND old_id IS DISTINCT FROM new_enterprise THEN
    UPDATE plans SET id = new_enterprise WHERE id = old_id;
    UPDATE audit_logs SET "entityId" = new_enterprise
    WHERE "entityType" = 'Plan' AND "entityId" = old_id;
  END IF;

  -- Default organization
  old_id := NULL;
  SELECT id INTO old_id FROM organizations
  WHERE id = 'org_default_bidmi'
     OR (slug = 'default' AND id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
  LIMIT 1;
  IF old_id IS NOT NULL AND old_id IS DISTINCT FROM new_default_org THEN
    UPDATE organizations SET id = new_default_org WHERE id = old_id;
    UPDATE audit_logs SET "entityId" = new_default_org
    WHERE "entityType" = 'Organization' AND "entityId" = old_id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION bidmi_is_uuid(p_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
$$;

CREATE OR REPLACE FUNCTION bidmi_remap_pk_table(p_table text, p_entity_type text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  r RECORD;
  new_id text;
BEGIN
  FOR r IN EXECUTE format(
    'SELECT id FROM %I WHERE NOT bidmi_is_uuid(id)',
    p_table
  )
  LOOP
    new_id := gen_random_uuid()::text;
    EXECUTE format('UPDATE %I SET id = $1 WHERE id = $2', p_table)
      USING new_id, r.id;

    IF p_entity_type IS NOT NULL THEN
      UPDATE audit_logs
      SET "entityId" = new_id
      WHERE "entityType" = p_entity_type
        AND "entityId" = r.id;
    END IF;
  END LOOP;
END;
$$;

-- Remap entity PKs (CASCADE updates FK columns). Pass audit entityType when denormalized entityId must move.
SELECT bidmi_remap_pk_table('plans', 'Plan');
SELECT bidmi_remap_pk_table('organizations', 'Organization');
SELECT bidmi_remap_pk_table('users', 'User');
SELECT bidmi_remap_pk_table('user_sessions', NULL);
SELECT bidmi_remap_pk_table('vendors', 'Vendor');
SELECT bidmi_remap_pk_table('vendor_members', NULL);
SELECT bidmi_remap_pk_table('vendor_documents', 'VendorDocument');
SELECT bidmi_remap_pk_table('vendor_addresses', NULL);
SELECT bidmi_remap_pk_table('vendor_contacts', NULL);
SELECT bidmi_remap_pk_table('rfqs', 'Rfq');
SELECT bidmi_remap_pk_table('rfq_line_items', NULL);
SELECT bidmi_remap_pk_table('rfq_attachments', NULL);
SELECT bidmi_remap_pk_table('rfq_document_requirements', NULL);
SELECT bidmi_remap_pk_table('quotations', 'Quotation');
SELECT bidmi_remap_pk_table('quotation_lines', NULL);
SELECT bidmi_remap_pk_table('quotation_snapshots', NULL);
SELECT bidmi_remap_pk_table('quotation_documents', 'QuotationDocument');
SELECT bidmi_remap_pk_table('negotiations', 'Negotiation');
SELECT bidmi_remap_pk_table('negotiation_messages', 'NegotiationMessage');
SELECT bidmi_remap_pk_table('price_revisions', 'PriceRevision');
SELECT bidmi_remap_pk_table('bid_rankings', 'BidRanking');
SELECT bidmi_remap_pk_table('bidding_timers', NULL);
SELECT bidmi_remap_pk_table('purchase_orders', 'PurchaseOrder');
SELECT bidmi_remap_pk_table('purchase_order_lines', NULL);
SELECT bidmi_remap_pk_table('purchase_order_documents', NULL);
SELECT bidmi_remap_pk_table('audit_logs', NULL);
SELECT bidmi_remap_pk_table('rfq_activity_events', NULL);
SELECT bidmi_remap_pk_table('notifications', NULL);
SELECT bidmi_remap_pk_table('department_budgets', 'DepartmentBudget');
SELECT bidmi_remap_pk_table('department_budget_lines', NULL);
SELECT bidmi_remap_pk_table('budget_transactions', 'BudgetTransaction');

-- Safety: any remaining non-UUID audit entityIds that still match a known table row
-- were handled above. Leave sentinel values (e.g. PlatformConfig entityId = '1') unchanged.

DROP FUNCTION bidmi_remap_pk_table(text, text);
DROP FUNCTION bidmi_is_uuid(text);
