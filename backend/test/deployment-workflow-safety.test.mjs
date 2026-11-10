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
