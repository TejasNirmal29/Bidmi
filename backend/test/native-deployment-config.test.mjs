import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");

test("native deployment profile fails closed for billing and excludes provider credentials", async () => {
  const env = await read("infra/.env.native.production.template");
  assert.match(env, /^BILLING_MODE=disabled$/m);
  assert.match(env, /^HOST=127\.0\.0\.1$/m);
  assert.match(env, /^PORT=8000$/m);
  assert.doesNotMatch(env, /^RAZORPAY_(?:KEY_ID|KEY_SECRET|WEBHOOK_SECRET)=/m);
  const service = await read("infra/systemd/bidmi-api.service");
  assert.match(service, /EnvironmentFile=\/etc\/bidmi\/bidmi\.env/);
  assert.match(service, /test \"\$BILLING_MODE\" = disabled/);
});

test("native Nginx serves the SPA and proxies API traffic to loopback only", async () => {
  const nginx = await read("infra/nginx/sites-available/bidmi-native.conf");
  assert.match(nginx, /root \/opt\/bidmi\/current\/frontend\/dist;/);
  assert.match(nginx, /try_files \$uri \$uri\/ \/index\.html;/);
  assert.match(nginx, /proxy_pass http:\/\/127\.0\.0\.1:8000;/);
  assert.doesNotMatch(nginx, /3004|8004/);
  assert.match(nginx, /location \^~ \/socket\.io\//);
  assert.match(nginx, /location \^~ \/uploads\//);
});

test("native release packager uses a runtime allowlist and refuses overwrite", async () => {
  const packager = await read("infra/scripts/package-native-release.sh");
  assert.match(packager, /Release directory already exists; refusing to overwrite it/);
  assert.match(packager, /backend\/dist\/index\.mjs/);
  assert.match(packager, /frontend\/dist\/index\.html/);
  assert.doesNotMatch(packager, /cp\s+-a\s+.*backend\/(?:test|scripts)|cp\s+-a\s+.*\.phase14-local/);
});

test("backup helper honors native and Compose database endpoints", async () => {
  const backup = await read("infra/scripts/run-backup.sh");
  assert.match(backup, /DB_HOST=\"\$\{DB_HOST:-database\}\"/);
  assert.match(backup, /DB_PORT=\"\$\{DB_PORT:-5432\}\"/);
  assert.match(backup, /--host=\"\$\{DB_HOST\}\"/);
  assert.match(backup, /--port=\"\$\{DB_PORT\}\"/);
  assert.match(backup, /DB_PORT.*numeric/);
});
