# BID MI Email Template Catalog

The source audit found **9 producer modules**, **16 unique email variants** (14 previously implemented plus the trial and non-trial onboarding welcomes), and **16 variants registered with strict input schemas**. All sends use the shared BID MI branded renderer through `MailService`; the outbox worker uses the same service. The registry is in `backend/src/modules/notification/email-template-system.mts`. The separate legacy `backend/src/lib/nodeMailerService.mts` has no imports or call sites and is not an active delivery path.

| Event / registry ID | Trigger and source | Recipient | Subject | Dynamic data / action | Delivery / attachments |
|---|---|---|---|---|---|
| `PASSWORD_RESET` | Valid forgot-password request; `auth/password-reset.mts` | Matching buyer/vendor account | Reset your BID MI password | Name, actual expiry minutes, portal label; single-use reset URL and optional login URL | Direct central SMTP; no attachment |
| `REGISTRATION_VERIFICATION` | Registration and resend; `auth/customer-registration.mts` | Registration email | Verify your email address \| BID MI | Name, actual 24-hour verification expiry; signed verification URL | Durable outbox; no attachment |
| `ACCOUNT_ACTIVATED` | Successful verification where no Basic trial was persisted; `auth/customer-registration.mts` | Verified organization owner | Welcome to BID MI — Your account is ready | Organization name and account activation; Billing setup link, explicitly says no trial is active and no charge occurred | Durable outbox; idempotent per organization |
| `BASIC_TRIAL_WELCOME` | Successful verified activation creates a persisted Basic trial; `auth/customer-registration.mts` | Verified organization owner | Welcome to BID MI — Let's get started | Organization, persisted start/end, 30 days, configured plan entitlements, INR 0/no payment/no charges; Buyer Billing URL | Durable outbox; idempotent per subscription |
| `TRIAL_EXPIRY_REMINDER` | Trial expiry scheduler at 7, 3, and 1 days; `jobs/billingTrialExpiry.job.mts` | Billing contact, then organization billing email | Your BID MI free trial ends in N days | Remaining days and persisted start/end; no paid availability promise | Durable outbox; idempotent per trial and threshold |
| `TRIAL_EXPIRED` | Successful `TRIALING` to `EXPIRED` transition; `billing.repository.mts` | Billing contact, then organization billing email / active Buyer | Your BID MI free trial has ended | Persisted trial start/end where available; states no conversion or charge | Durable outbox; idempotent per transition |
| `SUBSCRIPTION_ACTIVATED` | Verified paid billing activation; webhook synchronizer or lifecycle transition | Organization billing contact | Your BID MI subscription is active | Verified subscription state; Billing details | Durable outbox; no attachment |
| `RENEWAL_SUCCEEDED` | Verified captured renewal; webhook synchronizer | Organization billing contact | BID MI subscription renewal recorded | Verified payment/renewal state; Billing history | Durable outbox; no attachment |
| `PAYMENT_FAILED` | Verified provider failure; webhook synchronizer | Organization billing contact | Payment needs attention \| BID MI | Current billing status; Billing details | Durable outbox; no attachment |
| `SUBSCRIPTION_CANCELED` | Persisted cancellation transition or verified provider event | Organization billing contact | Your BID MI subscription was cancelled | Cancellation status; Billing details | Durable outbox; no attachment |
| `SUBSCRIPTION_EXPIRED` | Paid subscription expiration transition or provider event | Organization billing contact | Your BID MI subscription has ended | Current status; Billing details | Durable outbox; no attachment |
| `ENTERPRISE_INQUIRY_RECEIVED` | Enterprise inquiry transaction; `enterprise-sales/repository.mts` | Configured Platform Admin sales mailbox | Enterprise inquiry {id} \| BID MI | Inquiry ID, organization/contact/plan/interval/date; authenticated Platform Billing list URL | Durable outbox; no attachment |
| `VENDOR_INVITE` | Vendor account invitation or resend; `auth/password-reset.mts`, `vendor/service.mts` | Invited vendor contact | You're invited to join {organization} on BID MI | Vendor/org identity, vendor code, login, actual password setup expiry, inviter; one-time set-password URL | Direct central SMTP; no attachment |
| `PURCHASE_ORDER_ISSUED` | PO issuance; `purchase-order/repository.mts` | Vendor primary email and configured CC | Purchase Order {code} \| BID MI | PO/RFQ details, actual amount, authorized portal URL | Durable outbox; Iravya POs retain PDF attachment |
| `RFQ_INVITATION` | RFQ invite/publication; `shared/lib/code-generators.mts` | Assigned vendor recipients | New RFQ invitation — {reference} \| BID MI | Vendor/org, RFQ reference/title/deadline; vendor portal URL | Direct central SMTP; no attachment |
| `RFQ_CLOSING_SOON` | Scheduled reminder for eligible invited vendors without a quotation; `jobs/closingReminder.job.mts` | Invited vendor recipients | RFQ closing soon — {reference} \| BID MI | RFQ reference/title/deadline/time left; vendor portal URL | Direct central SMTP; no attachment |

## Before and after

| Before | After |
|---|---|
| Shared helper existed, but used a different maroon, “Bidmi” naming, no standard logo, no company footer, and no typed template registry. | One consistent BID MI / Powered by Iravya layout, logo fallback, Racca Infotech footer, preheader, safe shared layout, and plain-text alternative. |
| Variables were escaped in individual mailer calls and action URL trust was not centrally checked. | Strict schemas, subject header validation, HTML escaping helper, and configured-origin action-link validation. |
| Successful Basic trial activation had no welcome email; non-trial activation had no welcome message. | The verification transaction queues the trial welcome only after the actual trial subscription and audit history are persisted, or a distinct account-ready message when no trial exists. Neither path claims a trial the database does not show. |
| Trial reminder and expiry email lacked the persisted trial dates. | Reminder and expiry payloads include actual start/end dates where available, without changing expiry rules or payment behavior. |

## Implemented vs absent events

The source audit found no current producer/template for password-changed notices, security/MFA/OTP notices, a distinct employee-invitation template (Buyer team invites currently use the password-reset/set-password flow), vendor approval/rejection/status notifications, bid submission/received/revised/accepted/rejected, negotiation notices, PO approval-request/approved/rejected/revised/cancelled events, Iravya procurement request/offer/order lifecycle notices beyond the issued PO email, successful payment/refund/invoice-available messages, support response/resolution, organization suspension/reactivation, or Platform operational alerts. They are **not implemented in the current source** and were not fabricated as producers in this redesign. Business events that do not currently send email remain in-app/API behavior unless separately approved.

## Subject inventory

Exact subjects are centralized in `backend/src/modules/notification/email-template-system.mts`: reset, verification, account activation, trial welcome, seven billing lifecycle variants, enterprise inquiry, vendor invitation, PO issued, RFQ invitation, and RFQ closing reminder. Reminder subjects interpolate only the validated 1/3/7-day value; other interpolated subject fields are validated against their per-template length/schema and then checked for header control characters.
