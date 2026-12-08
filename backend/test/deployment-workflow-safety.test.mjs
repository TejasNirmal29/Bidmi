import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const backendTestDir = path.dirname(fileURLToPath(import.meta.url));
const workflowPath = path.resolve(backendTestDir, "../../.github/workflows/deploy.yml");
const rendererPath = path.resolve(backendTestDir, "../../infra/scripts/render-deploy-env.sh");

const approvalReferences = {
  trial: "synthetic-test-trial-approval",
  entitlement: "synthetic-test-entitlement-approval",
  catalog: "synthetic-test-catalog-approval",
  decoupling: "synthetic-test-decoupling-approval",
};

function trialPolicy(overrides = {}) {
  return {
    checkoutEnabled: false,
    prices: [],
    intervals: { approved: false, decisionRef: null },
    subscriptionTerm: { approved: false, decisionRef: null, cycleCounts: { MONTH: null, YEAR: null } },
    trial: {
      approved: true, decisionRef: approvalReferences.trial, policyVersion: "BASIC_FREE_TRIAL_V1",
      enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false,
      postExpiryBehavior: "SUSPEND",
    },
    trialCatalog: {
      approved: true, decisionRef: approvalReferences.catalog, enabled: true, code: "BASIC_FREE_TRIAL",
      version: 1, planCode: "BASIC", decoupledFromPaidPricing: true,
      decouplingDecisionRef: approvalReferences.decoupling,
    },
    renewal: { approved: false, decisionRef: null, retryAfterDays: null, gracePeriodDays: null, restriction: null },
    cancellation: { approved: false, decisionRef: null, effectiveTiming: null, reactivationAllowed: null, retentionDays: null, retentionMode: null, retentionPolicyRef: null },
    tax: { approved: false, decisionRef: null, pricingMode: null, placeOfSupplyRule: null, taxRateSource: null, complianceReference: null },
    invoice: { approved: false, decisionRef: null, issuer: null, authoritativeDocument: null, numberingPolicy: null, complianceReference: null },
    planChanges: { approved: false, decisionRef: null, enabled: null, effectiveTiming: null, prorationTreatment: null, overQuotaHandling: null },
    enterpriseSelfService: { approved: false, decisionRef: null, enabled: null },
    entitlementActivation: { approved: true, decisionRef: approvalReferences.entitlement, enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
    ...overrides,
  };
}

async function runTrialPolicyRenderer(policy) {
  // Keep the renderer output on the repository's volume: Git Bash's sed -i
  // cannot atomically replace a file across Windows drive boundaries.
  const directory = await mkdtemp(path.resolve(backendTestDir, "../../.bidmi-trial-policy-render-"));
  const outputPath = path.join(directory, ".env.production");
  try {
    const result = spawnSync(process.env.BASH_BIN || "bash", [rendererPath, outputPath], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        BILLING_MODE: "disabled",
        BILLING_TRIAL_CATALOG_ENABLED: "true",
        BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED: "true",
        BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy),
        BACKEND_IMAGE_REF: `ghcr.io/acme/bidmi-backend@sha256:${"a".repeat(64)}`,
        FRONTEND_IMAGE_REF: `ghcr.io/acme/bidmi-frontend@sha256:${"b".repeat(64)}`,
        OWNER_LOWER: "acme",
      },
    });
    const rendered = await readFile(outputPath, "utf8").catch(() => "");
    return { ...result, rendered };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("deployment refuses occupied ports without killing host processes or pruning other app images", async () => {
  const workflow = await readFile(workflowPath, "utf8");

  assert.match(workflow, /check_port_free "\$\{FRONTEND_PORT\}"/);
  assert.match(workflow, /check_port_free "\$\{BACKEND_PORT\}"/);
  assert.doesNotMatch(workflow, /fuser\s+-k\s+.*\/tcp/);
  assert.doesNotMatch(workflow, /docker\s+image\s+prune\b/);
});

test("deployment carries explicit Razorpay Test Mode credentials but keeps billing gates closed", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const renderer = await readFile(path.resolve(backendTestDir, "../../infra/scripts/render-deploy-env.sh"), "utf8");
  const validator = await readFile(path.resolve(backendTestDir, "../../infra/scripts/validate-env-production.sh"), "utf8");

  assert.match(workflow, /vars\.BILLING_MODE \|\| secrets\.BILLING_MODE \|\| 'disabled'/);
  for (const key of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_ACCOUNT_ID"]) {
    assert.match(workflow, new RegExp(`${key}: \\$\\{\\{ secrets\\.${key} \\}\\}`));
  }
  assert.match(renderer, /BILLING_MODE:-\}" "disabled"/);
  assert.match(renderer, /Deployment BILLING_MODE must be disabled or test/);
  assert.match(renderer, /RAZORPAY_KEY_ID.*RAZORPAY_KEY_SECRET.*RAZORPAY_WEBHOOK_SECRET.*RAZORPAY_ACCOUNT_ID/s);
  assert.match(renderer, /BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED.*false/);
  assert.match(renderer, /BILLING_RAZORPAY_WEBHOOK_ENABLED.*false/);
  assert.match(renderer, /BILLING_ENTITLEMENT_BRIDGE_ENABLED.*false/);
  assert.match(validator, /BILLING_MODE must be disabled or test/);
  assert.match(validator, /BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED/);
  assert.match(validator, /Test Mode requires valid Razorpay Test Mode key and account identifiers/);
});

test("trial deployment rejects placeholder approvals and accepts concrete refs without enabling paid billing", async () => {
  const renderer = await readFile(rendererPath, "utf8");
  assert.match(renderer, /validApprovalRef/);
  for (const marker of ["REPLACE[_\\s-]*WITH", "PLACEHOLDER", "EXAMPLE", "TODO", "TBD"]) {
    assert.ok(renderer.includes(marker), `deployment renderer must reject ${marker} references`);
  }

  for (const field of [
    ["trial", "decisionRef"],
    ["entitlementActivation", "decisionRef"],
    ["trialCatalog", "decisionRef"],
    ["trialCatalog", "decouplingDecisionRef"],
  ]) {
    const policy = trialPolicy();
    policy[field[0]][field[1]] = "REPLACE_WITH_APPROVAL_REF";
    const result = await runTrialPolicyRenderer(policy);
    assert.notEqual(result.status, 0, `${field.join(".")} must reject the supplied placeholder`);
    assert.match(result.stderr, /non-placeholder approval references/);
  }

  for (const placeholder of [" placeholder ", "example-reference", "TODO-123", "TBD", "<approved reference>"]) {
    const policy = trialPolicy();
    policy.trial.decisionRef = placeholder;
    const result = await runTrialPolicyRenderer(policy);
    assert.notEqual(result.status, 0, `${JSON.stringify(placeholder)} must be rejected`);
  }

  for (const [section, key] of [["trial", "policyVersion"], ["trialCatalog", "code"]]) {
    const policy = trialPolicy();
    policy[section][key] = "REPLACE_WITH_APPROVAL_REF";
    const result = await runTrialPolicyRenderer(policy);
    assert.notEqual(result.status, 0, `${section}.${key} must reject placeholder values`);
  }

  const accepted = await runTrialPolicyRenderer(trialPolicy());
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.match(accepted.rendered, /^BILLING_MODE=disabled$/m);
  assert.match(accepted.rendered, /^BILLING_TRIAL_CATALOG_ENABLED=true$/m);
  assert.match(accepted.rendered, /^BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED=true$/m);
  assert.match(accepted.rendered, /^BILLING_ENTITLEMENT_BRIDGE_ENABLED="false"$/m);
  assert.match(accepted.rendered, /^BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED="false"$/m);
  assert.match(accepted.rendered, /^BILLING_COMMERCIAL_POLICY_JSON=/m);
  assert.match(renderer, /checkoutEnabled===false && Array\.isArray\(p\.prices\) && p\.prices\.length===0/);
  assert.match(renderer, /BILLING_ENTITLEMENT_BRIDGE_ENABLED.*false/);
  assert.match(renderer, /BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED.*false/);
});

test("production deploy job requires explicit workflow_dispatch on main with confirmation", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  assert.match(workflow, /confirm_production_deploy:/);
  assert.match(
    workflow,
    /if:\s*github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.event\.inputs\.confirm_production_deploy == 'DEPLOY_PRODUCTION'/,
  );
});

test("registration and email delivery remain opt-in and validate SMTP without requiring a manual rotation reference", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const renderer = await readFile(path.resolve(backendTestDir, "../../infra/scripts/render-deploy-env.sh"), "utf8");
  const validator = await readFile(path.resolve(backendTestDir, "../../infra/scripts/validate-env-production.sh"), "utf8");

  assert.match(renderer, /CUSTOMER_REGISTRATION_ENABLED:-\}" "false"/);
  assert.match(renderer, /EMAIL_OUTBOX_ENABLED:-\}" "false"/);
  assert.match(validator, /CUSTOMER_REGISTRATION_ENABLED.*requires EMAIL_OUTBOX_ENABLED/s);
  assert.match(validator, /EMAIL_OUTBOX_SMTP_ROTATED_APPROVED/);
  assert.doesNotMatch(validator, /approved SMTP rotation and an approval reference/);
  assert.match(validator, /for key in SMTP_HOST SMTP_PORT SMTP_SECURE SMTP_USER SMTP_PASS MAIL_FROM_ADDRESS/);
  assert.match(validator, /EMAIL_OUTBOX_POLL_INTERVAL_MS must be between 100 and 60000/);
  assert.match(validator, /EMAIL_OUTBOX_BATCH_SIZE must be between 1 and 100/);
  assert.match(workflow, /vars\.CUSTOMER_REGISTRATION_ENABLED \|\| 'false'/);
  assert.match(workflow, /vars\.EMAIL_OUTBOX_ENABLED \|\| 'false'/);
  assert.match(workflow, /--profile email-outbox up -d --no-build/);
  assert.match(workflow, /Email outbox worker healthy/);
});

test("release image publication and production deployment require the intended main-branch gates", async () => {
  const deploy = await readFile(workflowPath, "utf8");
  const prCi = await readFile(path.resolve(backendTestDir, "../../.github/workflows/pr-ci.yml"), "utf8");
  const compose = await readFile(path.resolve(backendTestDir, "../../infra/docker-compose.yml"), "utf8");
  const renderer = await readFile(path.resolve(backendTestDir, "../../infra/scripts/render-deploy-env.sh"), "utf8");

  assert.match(deploy, /validate:\s+name: Reusable full application validation\s+uses: \.\/\.github\/workflows\/pr-ci\.yml/);
  assert.match(deploy, /build:\s+name: Build & Push Docker Images\s+runs-on: ubuntu-24\.04\s+needs: validate/);
  assert.match(deploy, /if: \(github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\) \|\| \(github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.event\.inputs\.confirm_production_deploy == 'DEPLOY_PRODUCTION'\)/);
  assert.match(deploy, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.event\.inputs\.confirm_production_deploy == 'DEPLOY_PRODUCTION'/);
  assert.match(deploy, /environment: production/);
  assert.match(deploy, /backend_digest: \$\{\{ steps\.build-backend\.outputs\.digest \}\}/);
  assert.match(deploy, /frontend_digest: \$\{\{ steps\.build-frontend\.outputs\.digest \}\}/);
  assert.match(deploy, /BACKEND_IMAGE_REF: ghcr\.io\/.*bidmi-backend@\$\{\{ needs\.build\.outputs\.backend_digest \}\}/);
  assert.match(deploy, /FRONTEND_IMAGE_REF: ghcr\.io\/.*bidmi-frontend@\$\{\{ needs\.build\.outputs\.frontend_digest \}\}/);
  assert.match(compose, /image: "\$\{BACKEND_IMAGE_REF:\?BACKEND_IMAGE_REF must pin the immutable release digest\}"/);
  assert.match(compose, /image: "\$\{FRONTEND_IMAGE_REF:\?FRONTEND_IMAGE_REF must pin the immutable release digest\}"/);
  assert.match(renderer, /BACKEND_IMAGE_REF.*registry digest/s);
  assert.match(renderer, /FRONTEND_IMAGE_REF.*registry digest/s);
  assert.doesNotMatch(deploy, /FIRST_DEPLOY=true — skipping pre-migration backup requirement/);
  assert.doesNotMatch(prCi, /\bsecrets\./);
  assert.doesNotMatch(prCi, /docker\/build-push-action@[^\s]+[\s\S]*?push:\s*true/);
});

test("production deployment verifies backup artifacts and never restores a full snapshot automatically", async () => {
  const deploy = await readFile(workflowPath, "utf8");
  const compose = await readFile(path.resolve(backendTestDir, "../../infra/docker-compose.yml"), "utf8");
  assert.match(deploy, /verify-backup-artifacts\.sh/);
  assert.match(deploy, /Verifying encrypted backup integrity before migration/);
  assert.match(deploy, /LATEST_DB/);
  assert.match(deploy, /LATEST_UPLOADS/);
  assert.match(compose, /verify-backup-artifacts\.sh:\/verify-backup-artifacts\.sh:ro/);
  const migrationFailure = deploy.slice(deploy.indexOf("if ! ${DOCKER} compose --env-file .env.production --profile migrate run --rm migrate; then"), deploy.indexOf("if grep -Fxq 'EMAIL_OUTBOX_ENABLED=\"true\"'"));
  assert.match(migrationFailure, /No automatic database restore will run/);
  assert.doesNotMatch(migrationFailure, /sh scripts\/restore-backup\.sh|bash \.\/scripts\/restore-backup\.sh/);
  assert.match(migrationFailure, /Reconcile migration state and newer writes/);
});

test("Linux isolated test runners receive the installed PostgreSQL 16 binary directory explicitly", async () => {
  const prCi = await readFile(path.resolve(backendTestDir, "../../.github/workflows/pr-ci.yml"), "utf8");
  const browserRunner = await readFile(path.resolve(backendTestDir, "run-phase31-authenticated-browser.mjs"), "utf8");
  assert.match(prCi, /apt-get install --yes postgresql-16[\s\S]*PG_BIN="\/usr\/lib\/postgresql\/16\/bin"/);
  assert.match(prCi, /apt-get install --yes postgresql-16 poppler-utils[\s\S]*command -v pdftotext[\s\S]*pdftotext -v/,
    "the authenticated browser runner's PDF-content assertions require Poppler's pdftotext executable");
  assert.equal((prCi.match(/BIDMI_TEST_POSTGRES_BIN: \/usr\/lib\/postgresql\/16\/bin/g) ?? []).length, 2,
    "both isolated backend and Playwright runners must use the installed PostgreSQL binaries explicitly");
  assert.match(browserRunner, /unix_socket_directories=''|unix_socket_directories = ''/,
    "the disposable browser cluster must not depend on a system-owned Unix socket directory");
  assert.match(browserRunner, /Sanitized disposable PostgreSQL startup log/,
    "failed cluster startup must expose sanitized diagnostics for CI troubleshooting");
});

test("browser CI installs Poppler and keeps every Playwright artifact under the upload root", async () => {
  const prCi = await readFile(path.resolve(backendTestDir, "../../.github/workflows/pr-ci.yml"), "utf8");
  const browserRunner = await readFile(path.resolve(backendTestDir, "run-phase31-authenticated-browser.mjs"), "utf8");
  assert.match(prCi, /apt-get install --yes postgresql-16 poppler-utils[\s\S]*command -v pdftotext[\s\S]*pdftotext -v/);
  assert.match(prCi, /path: frontend\/test-results\//);
  assert.match(browserRunner, /PLAYWRIGHT_OUTPUT_DIR:\s*path\.join\(browserArtifactRoot, "production-bundle"\)/,
    "production-bundle Playwright must not clear earlier Phase 31 failure traces from the shared test-results root");
});

test("pushes to main build images only after validation and never deploy production", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const buildStart = workflow.indexOf("\n  build:");
  const deployStart = workflow.indexOf("\n  deploy:");
  assert.ok(buildStart >= 0 && deployStart > buildStart);
  const buildJob = workflow.slice(buildStart, deployStart);
  const deployJob = workflow.slice(deployStart);
  assert.match(buildJob, /needs: validate/);
  assert.match(deployJob, /if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.event\.inputs\.confirm_production_deploy == 'DEPLOY_PRODUCTION'/);
  assert.doesNotMatch(deployJob, /github\.event_name == 'push'/);
});

test("backup checksum verification uses BusyBox-compatible sha256sum flags", async () => {
  const verifier = await readFile(path.resolve(backendTestDir, "../../infra/scripts/verify-backup-artifacts.sh"), "utf8");
  const isolatedRestore = await readFile(path.resolve(backendTestDir, "../../infra/scripts/restore-backup-isolated.sh"), "utf8");
  for (const script of [verifier, isolatedRestore]) {
    assert.match(script, /sha256sum -c /);
    assert.doesNotMatch(script, /sha256sum --check|sha256sum .*--status/);
  }
});
