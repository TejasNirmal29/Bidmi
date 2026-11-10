# BID MI Phase 28 Browser E2E

Date: 2026-10-28

## Results

Final independent browser groups: **38 passed, 0 failed, 2 skipped**.

| Group | Passed | Failed | Skipped | Coverage |
|---|---:|---:|---:|---|
| Registration and runtime smoke | 4 | 0 | 0 | Mocked registration/verification, expired resend, bundled Chromium startup |
| Guarded authenticated suite | 7 | 0 | 0 | Buyer billing catalog/history and blocked checkout, settings, role denial, Iravya sourcing, Platform Admin/MFA billing, draft price flow |
| Billing management | 4 | 0 | 1 | Buyer/Admin billing, unconfigured plan blocked, permission and cross-tenant denial |
| Vendor portal | 19 | 0 | 1 | Vendor portal workflows and tenant behavior |
| Public plan and responsive | 4 | 0 | 0 | Pricing, Enterprise inquiry (mock), 375/768/1024/1440/1920 responsive checks |
| **Total** | **38** | **0** | **2** | Separate runs; not a single combined invocation |

The two skips remain declared gaps: billing/legacy procurement separation lacks the required active legacy subscription fixture; a vendor generic-login case lacks its tenant context fixture. They were not counted as passes. Registration browser network calls are mocked; the real persistence path is covered by the backend disposable-DB integration test using a fake mail sender.

## Reproduction

Use the isolated guarded Phase14 runtime and fixtures, not `bidmi_dev`. Example environment for authenticated groups:

```powershell
$env:PLAYWRIGHT_NO_WEB_SERVER='1'
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:5175'
$env:BIDMI_E2E_BACKEND_URL='http://127.0.0.1:51001'
$env:PHASE14_API_BASE='http://127.0.0.1:51001/api/v1'
$env:PHASE14_FIXTURE_FILE='J:\Iravya\Bidmi\.phase14-local\phase14-test-accounts.json'
$env:PLAYWRIGHT_BROWSERS_PATH="$env:LOCALAPPDATA\ms-playwright"
```

Then run the repository's corresponding Playwright projects/spec groups with `npx playwright test --config=playwright.config.js <spec>`. Public registration/runtime specs use `playwright.phase28.config.js`. Browser was run through the approved local execution boundary because sandboxed Chromium could not navigate loopback. The Phase14 runtime started for testing was stopped afterward; unrelated PID 31188 and PostgreSQL 5432 were left untouched.

The public plan/responsive group checked five widths. Keyboard, screen-reader, focus trapping/restoration, and full contrast audits were not completed in this run. Mocked inquiry/checkout behavior is not provider proof.
