import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const backendTestDir = path.dirname(fileURLToPath(import.meta.url));
const workflowPath = path.resolve(backendTestDir, "../../.github/workflows/deploy.yml");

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
});

test("production deploy job requires explicit workflow_dispatch on main with confirmation", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  assert.match(workflow, /confirm_production_deploy:/);
  assert.match(
    workflow,
    /if:\s*github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.event\.inputs\.confirm_production_deploy == 'DEPLOY_PRODUCTION'/,
  );
});
  assert.match(validator, /Test Mode requires valid Razorpay Test Mode key and account identifiers/);
});

test("registration and email outbox remain opt-in and deploy wiring validates their dependency", async () => {
  const workflow = await readFile(workflowPath, "utf8");
  const renderer = await readFile(path.resolve(backendTestDir, "../../infra/scripts/render-deploy-env.sh"), "utf8");
  const validator = await readFile(path.resolve(backendTestDir, "../../infra/scripts/validate-env-production.sh"), "utf8");

  assert.match(renderer, /CUSTOMER_REGISTRATION_ENABLED:-\}" "false"/);
  assert.match(renderer, /EMAIL_OUTBOX_ENABLED:-\}" "false"/);
  assert.match(validator, /CUSTOMER_REGISTRATION_ENABLED.*requires EMAIL_OUTBOX_ENABLED/s);
  assert.match(validator, /EMAIL_OUTBOX_SMTP_ROTATED_APPROVED/);
  assert.match(workflow, /vars\.CUSTOMER_REGISTRATION_ENABLED \|\| 'false'/);
  assert.match(workflow, /vars\.EMAIL_OUTBOX_ENABLED \|\| 'false'/);
  assert.match(workflow, /--profile email-outbox up -d --no-build/);
  assert.match(workflow, /Email outbox worker healthy/);
});
