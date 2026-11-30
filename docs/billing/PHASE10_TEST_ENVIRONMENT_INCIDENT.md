# Phase 10 Test Environment Incident Review

## Scope

This review covers the temporary backend launch described in the Phase 9 test report. It separates captured evidence from facts that cannot be reconstructed after the initial process environment and connection target were not recorded. No credentials are reproduced here.

## Confirmed facts

| Question | Finding | Evidence |
|---|---|---|
| Which environment file was selected? | The backend entrypoint selects `.env.${NODE_ENV || "development"}`. The earlier startup log showed development CORS configuration and SMTP verification, consistent with `.env.development` being loaded. | `backend/src/index.mts`; Phase 9 startup observation. |
| SMTP host contacted? | `smtps.netcore.co.in`. | Captured startup line reported successful `MailService.transporter.verify()`. The host is configuration, not a credential. |
| Was a message sent? | No application email send is evidenced. The observed operation was Nodemailer's `transporter.verify()`, which checks transport/authentication and does not send a message. | `backend/src/utils/mailer.mts`; captured startup line; no send route was exercised. |
| Did backend code attempt a database connection? | Yes. After the HTTP listener started, startup called `platformConfigRepository.ensureRow()`, which executes `prisma.organization.count()`. | `backend/src/app.mts`; `backend/src/modules/shared/repositories/platform-config.repository.mts`. |
| Did startup itself contain a database write? | `ensureRow()` is read-only. | Source review of `ensureRow()`. |
| Could scheduled jobs write? | Potentially. Startup schedules bidding-timer, price-revision-expiry and closing-reminder jobs. If the initial process stayed up until a job ran and its target had eligible records, those jobs may update records. | `backend/src/app.mts` and `backend/src/jobs/*`. |
| Did the SMTP password appear literally in available logs? | No credential value was found in the saved Phase 9 backend logs during a redacted pattern scan. The initial launch's captured output was not retained as a separate file, so a complete historical log scan is impossible. | Saved `.phase9-api.*.log` metadata and redacted scan; Phase 9 output record. |

## Unresolved facts

- `.env.development` currently contains a fallback database target at `localhost:5432`, database `bidmi_dev`. The exact URL used by the initial process cannot be proven: `dotenv.config()` does not override an inherited `DATABASE_URL`, and the process environment was not snapshotted at launch.
- A database connection was attempted by application startup, but its effective target and success state are not present in retained logs. No database audit log or before/after snapshot was collected. Therefore, absence of database writes cannot be asserted; scheduled job effects remain possible.
- The Phase 9 disposable PostgreSQL log belongs to the test-only cluster on port 55453. It does not establish what the initial backend process connected to.
- The saved Phase 9 API logs are from later test starts and are not treated as complete logs for the incident process.

## Required response

The successful SMTP verification means the configured SMTP credential may have been used unexpectedly for authentication. Rotate that credential through the authorized secret-management process and review the provider's authentication/audit history. This rotation and review were not performed by this code task; the incident is **not resolved** until that evidence is recorded. Review `bidmi_dev` activity around the startup window through an authorized read-only database audit process; this task did not connect to it.

No real customer account or Razorpay call was used in the Phase 10 test runs. No migration was applied to a shared database in this phase.
