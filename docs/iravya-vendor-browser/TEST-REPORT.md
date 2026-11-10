# Iravya Vendor local browser test report

**Date:** 2026-10-24  
**Target:** Local Bidmi only; no production server or database was contacted.

## Browser automation diagnosis

- The Windows computer-use helper failed before its JavaScript ran with `failed to write kernel assets: The system cannot find the path specified`. Retrying and resetting its Node REPL did not resolve it. The error points to the helper's private kernel-assets bootstrap, not to the project directory or browser executable. Its private asset path and logs are not exposed to this workspace, so the helper itself remains unresolved.
- The configured Node and Codex app runtime executable paths exist. The project working directory is accessible and can write test artifacts and install dependencies.
- Google Chrome exists at `C:\Program Files\Google\Chrome\Application\chrome.exe`; Microsoft Edge exists at `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`.
- Playwright was not a Bidmi frontend dependency. Added `@playwright/test` 1.64.1 and a local test config. Existing Playwright Chromium cache was present; the tests successfully launched installed Chrome using its `chrome` channel.
- `npm audit fix` updated compatible local dependencies. The final frontend audit reports **0 vulnerabilities**. It emitted a non-fatal Windows `EPERM` cleanup warning for a loaded Rolldown native binary while the existing Vite dev server was running.

## Local app configuration

- Frontend dev server: `http://127.0.0.1:5173`
- Backend: `http://127.0.0.1:5000`
- The local frontend `VITE_BASE_URL` points to `http://localhost:5000/api/v1`; Vite proxies `/api`, `/uploads`, and `/socket.io` to the local backend.
- Health check: HTTP 200.
- Vendor sourcing API without a token: HTTP 401, both directly and through the local Vite proxy.

## Verified in Chrome

The E2E checks passed against both the dev server and a local production build served by Vite Preview. Each run passed **4/4** tests:

1. Iravya Vendor login renders at desktop (1440×900), tablet (820×1180), and mobile (390×844).
2. The tenant-specific login screen shows the correct title and email/password fields, validates empty credentials, and has no horizontal overflow at those sizes.
3. The protected sourcing route redirects unauthenticated users to vendor login.
4. The local vendor sourcing API rejects an unauthenticated request with HTTP 401.

The tested login pages had no JavaScript exceptions, console errors, failed network requests, or HTTP error responses. The missing favicon response found in the initial run was fixed by linking the existing logo mark.

Screenshots are saved alongside this report:

- [Desktop login screenshot](vendor-login-desktop.png)
- [Tablet login screenshot](vendor-login-tablet.png)
- [Mobile login screenshot](vendor-login-mobile.png)

## Defects fixed

- **Missing favicon:** the login page triggered a `/favicon.ico` 404. The app now declares its existing `/logo-mark.svg` as the favicon.
- **Production organization-slug validation:** production backend login requires the organization slug, while the generic vendor login form labeled it optional. The production form now requires it and shows a field-level error. Tenant-specific login links continue to prefill the organization context.
- **Iravya invite entry link:** Iravya vendor invites now use the vendor's tenant-specific login URL as the post-login entry. Successful login routes an Iravya-only vendor to Sourcing, while regular vendor invites still go to their standard home.
- **Sourcing history and invitation state:** the vendor list includes declined/closed sourcing rows; re-inviting a declined vendor clears their previous quote values; declining is rejected once the service request is no longer accepting quotes.
- **Quote field bounds:** unit price and lead-time controls match the backend validation limits.

## Build, lint, audit, and tests

- Frontend production build: passed (Vite 8.3.5).
- Targeted frontend ESLint: passed for the vendor login, sourcing page, Playwright spec, and Playwright config.
- Playwright dev E2E: 4 passed.
- Playwright local production-preview E2E: 4 passed.
- Backend TypeScript check: passed.
- Backend build: passed.
- Backend tests: 90 passed, 0 failed.
- Frontend `npm audit`: 0 vulnerabilities.
- `git diff --check` on touched source files: passed (Git printed only a line-ending notice for the existing procurement service file).

The build prints a non-fatal Vite config warning that `vite.config.js` uses `__dirname` with the native config loader. It did not prevent the build or browser tests.

## Remaining blocker

No authorized Iravya Vendor test credentials were configured in the local environment files or process environment. Therefore the signed-in sourcing table, quote form submission/update, decline action, cross-vendor authorization, and authenticated API success/error states were **not tested**. No credentials were inferred, generated, or exposed, and no database records were changed.

To complete the authenticated pass, provide an authorized local test vendor account and its organization slug through a secure local test environment; do not place credentials in source control or this report.
