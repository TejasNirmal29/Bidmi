# BID MI Email Delivery Testing

## Local preview gallery

From `backend`, install the checked-in lockfile dependencies and run:

```powershell
$env:NODE_ENV = 'development'
npm run email:preview
```

Open `http://127.0.0.1:4177`. The gallery binds only to IPv4 loopback, serves GET `/` and `/health`, renders 16 registered variants with synthetic data, shows subject/source/required variables/HTML/plain text, and provides desktop/mobile viewport frames. It has no SMTP sender, uses no database, and refuses `NODE_ENV=production`. Set `EMAIL_PREVIEW_PORT` to a free unprivileged port if needed.

The gallery is a representative safe layout preview, not a substitute for triggering each application producer: production event copy and eligibility remain in the actual mailer methods and source triggers.

## Mailpit workflow

Use a disposable PostgreSQL database and a local Mailpit SMTP listener only. Configure the isolated backend with `SMTP_HOST=127.0.0.1`, Mailpit's SMTP port, `SMTP_SECURE=false`, synthetic SMTP username/password values, `FRONTEND_URL` and `VENDOR_PORTAL_URL` set to the local HTTPS/loopback application origins supported by the test harness, and `EMAIL_OUTBOX_ENABLED=true`. Do not load production SMTP credentials or route email to a real recipient.

Exercise the source workflow and verify the matching outbox row or captured SMTP message:

1. Create a synthetic customer registration and confirm one verification outbox item; request resend and verify the resend is idempotent per token, not an accidental duplicate delivery.
2. Verify an account with an approved active trial policy through the local controlled link. Confirm a `TRIALING` Basic subscription exists and one `BASIC_TRIAL_WELCOME` row carries its actual dates/entitlements. In a separate trial-disabled fixture, confirm `ACCOUNT_ACTIVATED` is queued and does not claim trial access. Process the worker and inspect Mailpit HTML and text parts.
3. Send synthetic vendor invite, RFQ invitation, closing reminder, PO-issued email (including an Iravya PDF fixture), and an enterprise inquiry through their existing application workflows. Confirm authorized recipients, URLs, subjects, text/html, attachment bytes, and outbox status where applicable.
4. In a disposable billing fixture, queue 7/3/1-day reminders and an expiry transition. Confirm idempotency keys, persisted dates, actual Mailpit delivery, and absence of paid conversion/payment events.
5. Test retry with Mailpit stopped and restarted. Confirm existing worker retry status and no duplicate outbox row. Do not replay historical production messages.

## Automated checks

From `backend`:

```powershell
node --import tsx --test src/modules/notification/email-template-system.test.mts src/modules/notification/email-outbox-transport.test.mts
```

The tests cover registry schemas, content escaping, subject and URL rules, Basic trial variables, lifecycle date mapping, and PO attachment transport. Broader email-outbox/registration tests should run with the repository's isolated disposable PostgreSQL harness; no live SMTP is used by those tests.

## Compatibility limits

Static source and the loopback gallery do not prove Gmail, Outlook, or Apple Mail client rendering. Verify actual received messages with supported client accounts before production release. This change does not alter SMTP credentials, email worker settings, retry policy, or historical queued messages.
