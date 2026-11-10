# Iravya Procurement in Bidmi Platform

Bidmi is the source of truth for company requests, approvals, offers, customer files, and clarification messages. Racca no longer hosts a duplicate request inbox or communicates with Bidmi over a procurement webhook.

## Workflow

1. A Bidmi Platform administrator enables the Iravya Procurement add-on and selects one industry catalog for the company.
2. Company procurement users create a request from that catalog and submit it through the company's approval flow.
3. An approved request appears in the Platform home page under **Iravya Procurement**.
4. Platform procurement assigns each item to one or more active vendors. The invitation contains only the item, specification, quantity, and delivery details needed for a quote.
5. Each vendor signs into its own Bidmi vendor portal and submits a private item quote with unit price, currency, product details, lead time, validity, and a procurement-only note.
6. Platform procurement reviews submitted vendor quotes, chooses a vendor quote for each item, and builds the customer-facing L1/L2/L3 per-item prices. The selected subscription controls which tiers can be offered. Every item in an offered tier must have both a customer price and a linked submitted vendor quote.
7. The company sees only the customer-facing description, tier prices, totals, and published quote files. It cannot see vendor quote notes or vendor identities while comparing offers.
8. When the company accepts a tier, Bidmi creates draft purchase orders grouped by vendor, using the accepted source quotes. The drafts are visible to the buyer and Platform procurement; they are not visible to vendors yet.
9. The buyer completes required purchase order details and approvals, then issues the PO. The assigned vendor can then see and acknowledge it in its existing purchase order portal. The buyer and vendor use their existing role-specific PO pages and PDF export; Platform procurement can track PO number, status, and value from the request.
10. The company and Platform team exchange clarifications on the shared request. Platform administrators update delivery progress from that record.

Existing request-wide quotes remain available for older requests until a complete item-by-item quote is saved. Saving the new quote replaces the older offer records and preserves tier attachments.

## Visibility and access

- Company users are restricted to their own organization and see only customer-visible offers, published offer files, and their own purchase orders.
- Vendor sourcing invitations and quotes are restricted to the authenticated vendor account. One vendor cannot see another vendor's assignments or prices.
- Platform procurement routes expose vendor identities, vendor notes, and supplier costs only to Platform administrators.
- Product details and item prices are scoped to each requested item. An offer cannot be shared until every tier price is linked to a submitted vendor quote for that same item.
- Purchase orders are created as buyer-owned drafts. Vendor access remains governed by the existing PO issue state: only issued/acknowledged/delivered orders appear in the vendor portal.
- Platform requests, offer changes, status changes, and messages are stored in Bidmi. No Racca secret, callback URL, or duplicate inbox is needed.
- Existing Bidmi company requests and their files remain in place during the transition. The Racca duplicate inbox and replay records are removed by its forward database migration.
