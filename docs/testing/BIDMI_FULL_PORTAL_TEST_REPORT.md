# BIDMI Buyer and Vendor Portal Test Report

**Run date:** 2026-10-25 (local; Phase 2 update)  
**Environment:** local development only; no production systems or commercial records were used.  
**Assessment:** **NO-GO for production release based on this verification.** Authenticated business workflows remain unverified, and the backend dependency audit still reports one high-severity advisory.

## Environment and tools

- Frontend development URL: `http://localhost:5173`
- Backend URL: `http://localhost:5000`
- Production-mode frontend preview: `http://127.0.0.1:4173`
- Browser automation: project Playwright 1.64.1 with visible Chrome 155.0.8059.85. The Windows computer-use bridge failed to initialize its kernel assets, so it was not retried.
- Frontend framework: React/Vite. Backend: Node.js/TypeScript/Express. Data access: Prisma/PostgreSQL.
- Local API health returned HTTP 200 with `API & Database healthy`.
- No account passwords or MFA material are recorded in these reports.

## Results

| Check | Result |
|---|---:|
| Production-mode browser cases | 16/16 passed on the final run |
| Frontend lint | Passed |
| Frontend production build | Passed |
| Backend typecheck | Passed |
| Backend unit tests | 94 passed, 0 failed after Phase 2 mail-header guard |
| Backend production build | Passed |
| Frontend dependency audit | 0 vulnerabilities |
| Backend dependency audit after non-breaking fixes | 22 remaining: 21 moderate, 1 high, 0 critical |
| Authenticated Buyer/Vendor sessions | 0 established; manual sign-in remains blocked |
| Authenticated business workflows | Blocked; not run |

The initial production browser run exposed two test-harness issues: an accessible-name query did not match Ant Design's input, and a UI assertion was timing-sensitive. The test now targets the visible placeholder, allows up to 12 seconds for the lazy-loaded heading, and clears persisted local auth before route-guard checks. The rerun passed. No application defect was confirmed from these failures.

## Browser coverage

- Buyer, standard vendor, and Iravya vendor login screens at 1440×900, 1366×768, 768×1024, and 390×844.
- Required-field validation, visible headings and inputs, no horizontal document overflow, and page-console/network errors on login checks.
- Buyer and vendor protected route redirects, generic production login tenant context, direct local health/API checks, and Vite dev proxy boundaries.
- Public login screenshots: [`screenshots/`](screenshots/).

## Not verified

No authenticated buyer or vendor session was established. Dashboard data, RFQ creation/edit/publication, vendor invitations, quotation submission/review, purchase orders, procurement sourcing, uploads, messages, role/tenant isolation under authenticated identities, logout/session expiry, and persistence across both portals were not verified. The local database was read only through its health endpoint; no test records were created.

The user supplied account passwords in chat. They are intentionally omitted here and should be rotated because they were exposed in conversation history. No password or MFA code was entered into the browser automation.

## Phase 2 update — 2026-10-25

- Opened three independent visible Chrome contexts for Buyer, Vendor, and Iravya Vendor on the local frontend. At the last status check, all three remained at their login forms; no authenticated session was established.
- Read-only database inspection verified the target was local `bidmi_dev`. The supplier portal has one local tenant context. No user emails, passwords, or database secrets were emitted.
- Local SMTP is configured and does not appear to point to a local test sink. No RFQ, invitation, quote, PO, email, or other business record was created or sent.
- Added a guard before Nodemailer parses mail headers. It bounds per-part address text, aggregate header text, recipient count, and nesting depth. Focused regression tests pass. The npm audit still reports the high Nodemailer advisory, so this is an application mitigation, not a package-level resolution.
- The remaining backend advisories and affected dependency paths, exploitability notes, and residual risk are documented in [`BIDMI_SECURITY_TEST_REPORT.md`](BIDMI_SECURITY_TEST_REPORT.md). Current count is 21 moderate and 1 high; no major upgrades were forced.
- Backend typecheck, 94 unit tests, and production build pass. The previous 16 production-mode browser tests were not repeated.

After the requested sign-in retry, all three isolated visible browser contexts still reported their Buyer, Vendor, and Iravya Vendor login routes. Authenticated modules, role/tenant checks under authenticated identities, and cross-portal data consistency remain blocked until fresh manual logins complete in the open Chrome contexts. No credentials from chat were reused.

## Browser-control diagnosis

The project fallback is working: Chrome is present at `C:\Program Files\Google\Chrome\Application\chrome.exe`, the local temp directory exists, and project Playwright 1.64.1 plus installed browser runtimes launched successfully. The Codex Windows computer-use bridge returned `failed to write kernel assets: The system cannot find the path specified` through its Node REPL integration. This appears to be a bridge/runtime asset-path issue rather than a missing project browser; it was not modified. The Vite `__dirname` native-config warning is non-fatal.

## Release recommendation

Do not treat this run as a production sign-off. First provision dedicated local QA credentials through an ignored local secret store or manual browser entry, complete authenticated buyer/vendor and cross-portal workflows with synthetic records, and resolve or explicitly accept the remaining high dependency advisory after compatibility review. Then repeat the production-mode browser suite and review resulting evidence.
