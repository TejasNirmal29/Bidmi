# External Integrations Audit — 2026-10-27

| Integration | Source/configuration found | Failure/safety evidence | Current state |
|---|---|---|---|
| Razorpay Subscriptions/Checkout | Billing REST adapter, browser Checkout.js, raw webhook ingress, durable inbox/worker, reconciliation code | Mocked signature/idempotency/retry/amount checks; required `total_count` contract and tenant-scoped post-authorization customer mapping covered. No external calls | Disabled by default; NO-GO pending commercial policy and test-mode approval |
| SMTP/email | Nodemailer transport and mail utilities | Address-size guard tests; delivery/retry/provider activity not verified | SMTP disabled in isolated local harness; historical credential exposure requires rotation/audit |
| Iravya Procurement/RIPL | Procurement API/integration and webhook/outbox code; error redaction exists in UI/API | Selected payload/validation tests; authenticated end-to-end delivery not established | External callback and operational retry behavior unverified |
| PostgreSQL | Prisma adapter and explicit SQL repositories | Fresh disposable cluster/migrations and integration tests; two populated rehearsal reruns blocked by loopback EACCES | Local-only tests; production identity/backups unknown |
| Redis/queue | No Redis or BullMQ dependency found in backend/frontend manifests | In-process jobs and durable billing inbox are present; no shared external queue confirmed | Not configured as a shared service |
| File/object storage | Multer and local filesystem `UPLOAD_BASE_DIR` | Unit/security helpers exist; production persistence/permissions/backup not checked | Local filesystem implementation; object storage absent in current source inventory |
| Realtime | Socket.IO server/client | Source present; multi-node adapter/redis coordination not found | Single-process behavior only; production delivery unverified |

Credential material was not printed or used. No live provider, SMTP, RIPL, cloud storage or production service was contacted.
