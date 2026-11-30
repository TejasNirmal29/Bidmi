# BID MI Subscription Finance, Tax and Invoice Approval

**Status:** PENDING Finance / Tax approval  
**Scope:** Isolated Razorpay Test Mode; this document does not authorize Live Mode, production billing, or invoice issuance.  
**Approval reference:** Not supplied. Do not populate approval fields until Finance provides a traceable written decision.

## Finance decision matrix

Every row remains **PENDING**. Finance should give a written answer for each item, with the approver, date, and traceable reference. The owner-approved prices and cycle policy are commercial inputs; this document does not change them.

| Finance decision | Current implementation behavior | Risk while unresolved | Exact Finance decision required |
|---|---|---|---|
| GST applicability and exclusions | No tax policy is approved in the canonical policy; checkout and invoice issuance fail closed. | A charge may be taxed, exempt, or treated differently by customer/transaction class. | Define when subscription charges are taxable, exempt, zero-rated, or otherwise treated; identify excluded customer/transaction classes and evidence. |
| Tax treatment of the six amounts | Provider amounts are the owner-approved amounts in the table below. The invoice path currently accepts inclusive pricing only. No inclusive/exclusive treatment is approved. | Treating an amount as a taxable base versus a gross payable amount changes the customer charge and tax breakdown. | For each of the six amounts, state inclusive or exclusive, whether tax is additional, and the taxable base. Any change to customer-facing/provider charge amounts also needs owner approval. |
| Rate, source and effective date | Runtime implementation currently supports 18% (1,800 basis points) for this candidate path; the code constant and runtime constraint are not approval. | An unsupported rate or effective-date change cannot be represented safely by this invoice path. | Provide the applicable rate(s), legal/tax source, effective dates, and any variation rules. If not 18%, implementation work is required before enabling the path. |
| Jurisdiction, classification and tax split | The service requires an approved jurisdiction result; it does not infer place of supply. It can represent IGST or CGST/SGST once the approved resolver supplies the treatment. | Incorrect customer location/classification can produce an incorrect tax split or taxability result. | Specify customer-location evidence, place-of-supply rule/code, supply classification, exemption handling, and conditions for IGST versus CGST/SGST. |
| Supplier identity | Invoice issuance requires supplier identity and GSTIN configuration; no Finance-approved identity is present. | A document may identify the wrong legal supplier or tax registration. | Supply the legal entity name, registered address, state code, GSTIN, and approval reference for this use. |
| Authoritative issuer and issue event | Current issuance service supports the application as authoritative. It issues only for a verified successful payment under an approved policy; no invoice is issued for a failed or amount-mismatched payment. | Provider receipts and application tax invoices could be duplicated or the wrong document could be issued. | Select the authoritative issuer (BID MI, Razorpay, or another named issuer); identify provider documents as receipts or tax invoices; approve the invoice trigger/event and required content. A non-application issuer requires an adapter change. |
| Invoice numbering | Number allocation/snapshots exist technically, but the approved series and numbering policy are absent. | Issued numbers may violate the required sequence, scope, or effective-date policy. | Approve the series/prefix, format, scope, sequence/uniqueness rules, effective date, and reference. |
| Customer billing profile and place-of-supply inputs | Organization name/address/state/postal-code/GSTIN fields are available and snapshotted. The system requires legal name/address/state for invoice creation; GSTIN policy is not approved. | Current fields may be insufficient, or a required GSTIN/location check may be omitted. | Specify mandatory customer fields, GSTIN required/optional rules and validation, address evidence, and required place-of-supply inputs. Identify any missing data fields. |
| Invoice retention | No numeric duration is inferred; policy can refer to a separate retention policy. | Documents may be retained or deleted contrary to the approved records policy. | Provide the existing approved retention-policy reference and its applicable rules; do not supply an arbitrary duration. |
| Failed, pending, cancelled, and expired subscriptions | Owner-approved behavior: unverified/failed payment does not activate paid entitlement; no custom retry/grace scheduler; cancellation is period-end; expiry requires fresh Buyer authorization and does not auto-extend. A captured renewal payment is retained, but past-due recovery remains blocked until tax/invoice approval and invoice-path readiness pass; no invoice or “renewal succeeded” notice is created while blocked. | Accounting treatment of authorization-only, failed, cancelled, or completed terms could be confused with a successful charge or refund; a captured payment may need reconciliation while access remains unchanged. | Confirm Finance/document treatment for authorization-only or failed attempts (currently no tax invoice), captured payment during pending Finance approval, cancellation at paid-period end, and finite-term expiry. Confirm no invoice or tax liability is represented absent a successful captured and verified charge under approved policy. |
| Refunds and tax reversals | No complete refund/credit-note ledger or issuance workflow exists; owner has not approved refund terms. | Refunds could be unlinked from the original payment/invoice or tax could be reversed incorrectly. | Define partial/full refund eligibility, calculation, timing, approval authority, tax reversal and reconciliation rules. Identify any existing refund workflow that must be integrated. |
| Credit notes | No authoritative credit-note model/numbering workflow exists. | A refund may require a tax adjustment document that the application cannot safely issue or reconcile. | Approve issuer, numbering series, required fields, original invoice/payment linkage, tax adjustment, issuance timing and reconciliation rules. Implementation is required before issuing credit notes. |

## Provider amounts under review

These are the owner-approved Test Mode provider amounts; this table does not decide their GST treatment or approve production prices.

| Plan | Interval | Provider amount (INR) | Provider amount (paise) | Tax treatment |
|---|---|---:|---:|---|
| BASIC | MONTH | 11,800 | 1,180,000 | Pending Finance decision |
| BASIC | YEAR | 141,600 | 14,160,000 | Pending Finance decision |
| BUSINESS | MONTH | 23,600 | 2,360,000 | Pending Finance decision |
| BUSINESS | YEAR | 283,200 | 28,320,000 | Pending Finance decision |
| ENTERPRISE | MONTH | 35,400 | 3,540,000 | Pending Finance decision |
| ENTERPRISE | YEAR | 424,800 | 42,480,000 | Pending Finance decision |

## Schema and implementation fit

- Commercial policy can record approved tax pricing mode, place-of-supply rule, rate source and compliance reference. The jurisdiction-policy table can record classification, place-of-supply code, applicability and `IGST` versus `CGST_SGST`; invoice snapshots preserve the resolved breakdown.
- The current invoice runtime accepts only **GST-inclusive pricing at 18% (1,800 basis points)** for these gross provider amounts and currently issues the application invoice as authoritative. These are implementation constraints, not Finance decisions. If Finance approves another rate, exclusive pricing, or Razorpay/another authoritative issuer, keep checkout blocked and make the smallest compatible provider/tax/invoice adapter change before use; do not silently alter amounts or calculate tax twice.
- Organization records have company name/address/city/state/postal code/GST number fields, and invoice records preserve an immutable billing snapshot. Finance should confirm these fields satisfy customer billing requirements. If Finance requires additional data, add only the missing fields and snapshot them at issuance.
- Invoice numbering series and invoice tax snapshots exist. No separate refund or credit-note ledger/model currently represents original-invoice linkage, refund amounts, tax adjustments, credit-note numbering, and idempotent provider references. After Finance approves the rules, the minimum safe extension is an organization-scoped refund/credit-note ledger linked to the payment and original invoice, with unique provider/event references, immutable monetary/tax snapshots, and an approved numbering-series reference. Do not issue credit notes before that is implemented and approved.
- No numeric retention duration is inferred. The owner/operator must supply the real existing retention policy reference if the invoice or webhook retention gate requires it.

### Gate check and implementation boundary

- Focused tests confirm the default commercial policy is non-chargeable; Core checkout blocks before persistence/provider calls when tax/invoice policy is pending; the invoice runtime is disabled with missing approvals; and invoice issuance rejects missing/unapproved tax policy, non-applicable tax without a supported policy, and a non-application authoritative issuer.
- Initial paid activation requires both verified provider authorization and a complete approved commercial policy. A browser callback alone cannot grant paid access. Failed or amount-mismatched payments cannot produce invoices. These controls prevent an *unapproved configured GST assumption* from enabling the initial checkout/invoice path.
- Past-due recovery now additionally requires approved tax and invoice policy plus a ready invoice path. If blocked, the verified payment remains persisted and audited, but the prior paid-period snapshot is retained, paid access is not restored from the new period, no invoice job is queued, and no renewal-success notice is sent. A later provider event or authorized reconciliation is needed after policy approval; no retry schedule is invented.
- The policy schema represents revocation through `approved=false` or a missing decision reference. It has no approval-expiry field, so expiry cannot currently be enforced automatically. If Finance decisions need an expiry, that requires a schema/runtime change before they are relied on.
- The invoice runtime currently accepts only inclusive 18% pricing and the application as authoritative issuer. Those constraints are fail-closed compatibility limits, not defaults Finance has approved. Any different Finance decision must remain blocked until the policy and implementation support it.
- Automated tests use synthetic approval fixtures to exercise allowed paths. They are not operational approvals and must never be copied into the isolated operational database as genuine Finance decisions.

## Finance approval record

- Finance approver name/title: **Pending**
- Decision date: **Pending**
- Traceable Finance ticket or signed decision document reference: **Pending**
- Approved scope/environment: **Pending**
- Exceptions or conditions: **Pending**

## Finance sign-off checklist

Finance approver: ____________________  Title/authority: ____________________

Decision reference (ticket or signed record): ____________________  Decision timestamp/timezone: ____________________

Approved scope/environment: ____________________

- [ ] Answer every row in the Finance decision matrix, including each of the six plan amounts.
- [ ] Attach the legal/tax source and effective dates for each approved rate/treatment.
- [ ] Provide approved supplier identity and customer billing/place-of-supply requirements.
- [ ] Select the authoritative invoice issuer and approve issue timing and numbering policy.
- [ ] Provide the existing retention-policy reference (no invented duration).
- [ ] Define refund, tax-reversal, and credit-note policy, or explicitly state these operations remain unavailable pending a later decision.
- [ ] State whether the Finance approval is time-limited. The current policy schema has no approval expiry field; if expiry is required, implementation must add and enforce it before use.
- [ ] Confirm the Finance decision applies to isolated Razorpay Test Mode only, if that is the intended scope.
- [ ] Keep all fields marked Pending until the written decision is received and independently recorded through the authorized policy workflow.

## Exact Finance-owned configuration fields still blank

These fields must be populated from Finance's written decision; do not set them from this template alone.

| Policy/runtime field | Decision or evidence still required |
|---|---|
| `tax.approved`, `tax.decisionRef` / `BILLING_INVOICE_TAX_APPROVED`, `BILLING_INVOICE_TAX_APPROVAL_REF` | Finance approval and actual traceable reference |
| `tax.pricingMode` / `BILLING_INVOICE_PRICING_MODE` | Inclusive/exclusive decision for the six provider amounts |
| `tax.rateBasisPoints` / `BILLING_INVOICE_TAX_RATE_BPS` | Approved numeric rate; current code accepts only 1,800 for these gross candidates |
| `tax.taxRateSource` / `BILLING_INVOICE_TAX_RATE_SOURCE` | Approved legal/tax source and effective date |
| `tax.placeOfSupplyRule`, jurisdiction `classification`, `placeOfSupplyCode`, `treatment` | Approved applicability, customer-location evidence, classification, state/place rule, and `IGST` or `CGST_SGST` selection; include exemptions/zero-rated treatment if applicable |
| `tax.complianceReference` / `BILLING_INVOICE_TAX_COMPLIANCE_REF` | Actual approved compliance reference |
| `invoice.approved`, `invoice.decisionRef` / `BILLING_INVOICE_APPROVED`, `BILLING_INVOICE_APPROVAL_REF` | Invoice-policy approval and actual reference |
| `invoice.issuer`, `invoice.authoritativeDocument` / `BILLING_INVOICE_ISSUER_LEGAL_NAME`, `BILLING_INVOICE_AUTHORITATIVE_DOCUMENT` | Legal issuer and authoritative document decision; current issuance service supports `APPLICATION` only |
| `invoice.numberingPolicy` / `BILLING_INVOICE_NUMBERING_APPROVAL_REF` | Approved series, format, sequence rules, effective date and reference |
| `invoice.complianceReference` / `BILLING_INVOICE_COMPLIANCE_REF` | Actual approved invoice compliance reference |
| Supplier / `BILLING_INVOICE_SUPPLIER_APPROVED`, `BILLING_INVOICE_SUPPLIER_LEGAL_NAME`, `BILLING_INVOICE_SUPPLIER_ADDRESS`, `BILLING_INVOICE_SUPPLIER_STATE_CODE`, `BILLING_INVOICE_SUPPLIER_GSTIN` | Approved supplier legal identity, registered address, state code, GSTIN and approval reference |
| Customer billing profile | Finance's required legal name, address, city/state/postal code, GSTIN-required rule and validation evidence. Current organization fields exist; add fields only if Finance requires something they cannot represent. |
| Invoice retention reference | Existing approved retention-policy document/reference and retention requirements; no duration is assumed. |
| Refund / credit-note policy | Actual approved policy/reference for partial/full refunds, tax reversals, credit-note issuer and numbering. No complete refund/credit-note model currently exists. |

`BILLING_INVOICE_STORAGE_DIR` is an operator/infrastructure setting for private durable storage, not a Finance decision. It must point to an isolated private location for local testing and must not be populated with production paths in this Test Mode configuration.

