# BID MI Phase 27 Browser Test Results

Date: 2026-10-28

## Executed

Command from `frontend/`:

```powershell
$env:BIDMI_E2E_BACKEND_URL='http://127.0.0.1:51002'
$env:BIDMI_E2E_PORT='51517'
npm.cmd run test:e2e -- e2e/customer-registration.spec.js --reporter=list
```

Vite reached `http://127.0.0.1:51517/`. The Playwright process did not report test discovery or results and was stopped after bounded waiting. The configured Playwright Chromium executable was absent; the config requests the Chrome channel. No browser installation or machine-level change was attempted.

The selected registration spec contains three mocked-API browser scenarios: registration confirmation, successful verification, and expired-link resend. These cases did not complete in this environment and are not counted as passed.

## Coverage status

| Scenario | Phase 27 browser result |
|---|---|
| Registration and generic verification response | Not run to completion |
| Email verification and resend UI | Not run to completion |
| Billing Settings and plan selection | Not run; authenticated synthetic storage state unavailable |
| Checkout, renewal, failed payment, cancellation | Not run in browser; covered only by mocked/unit/integration tests where present |
| Organization switching and tenant isolation | Not run in browser |
| Platform Admin organization listing | Not run in browser |
| Mobile/accessibility assertions in registration spec | Not run to completion |

No browser scenario is claimed as passed. The backend test runner used a fresh disposable PostgreSQL cluster and removed it after completing 220 passing tests. `bidmi_dev` was not used by the browser command.

## To unblock

Provide/restore a browser executable accepted by the local Playwright configuration (or approve a project-local browser setup), then run the authenticated suites with disposable DB identity-guarded fixtures. Do not point fixtures or tests at `bidmi_dev` and do not relax MFA, rate limits, or tenant authorization.
