import net from "node:net";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1"]);
const MIN_TEST_PORT = 10_000;

export function isTestLoopbackHost(host) {
  const normalized = host?.toLowerCase().replace(/^::ffff:/, "");
  if (LOOPBACK_HOSTS.has(normalized)) return true;
  const octets = normalized?.split(".").map(Number);
  return octets?.length === 4 && octets[0] === 127 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255);
}

export function validateTestTargetConfig(config) {
  if (config.NODE_ENV !== "test") throw new Error("NODE_ENV must be exactly test");
  if (config.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") {
    throw new Error("BIDMI_TEST_TARGET_KIND must identify a disposable PostgreSQL cluster");
  }
  for (const key of [
    "BIDMI_TEST_DATABASE_URL",
    "BIDMI_TEST_EXPECTED_DATABASE",
    "BIDMI_TEST_EXPECTED_USER",
    "BIDMI_TEST_EXPECTED_PORT",
    "BIDMI_TEST_EXPECTED_SYSTEM_ID",
    "BIDMI_TEST_INSTANCE_ID",
  ]) {
    if (!config[key]?.trim()) throw new Error(`${key} is required in the explicit test configuration`);
  }

  const url = new URL(config.BIDMI_TEST_DATABASE_URL);
  if (!new Set(["postgres:", "postgresql:"]).has(url.protocol)) throw new Error("Test target must use PostgreSQL");
  if (!LOOPBACK_HOSTS.has(url.hostname)) throw new Error("Test target host must be a numeric loopback address");
  const port = Number(url.port);
  if (!Number.isInteger(port) || port < MIN_TEST_PORT) throw new Error("Test target must use its explicit isolated high port");
  if (url.password) throw new Error("Test database credentials must be passwordless synthetic credentials on a disposable local cluster");
  if (!config.BIDMI_TEST_EXPECTED_DATABASE.startsWith("bidmi_test_") || !config.BIDMI_TEST_EXPECTED_USER.startsWith("bidmi_test_")) {
    throw new Error("Test database and role must use the synthetic test namespace");
  }
  if (url.pathname.slice(1) !== config.BIDMI_TEST_EXPECTED_DATABASE) throw new Error("Database URL does not match the allowlisted database");
  if (decodeURIComponent(url.username) !== config.BIDMI_TEST_EXPECTED_USER) throw new Error("Database URL user does not match the allowlisted synthetic user");
  if (port !== Number(config.BIDMI_TEST_EXPECTED_PORT)) throw new Error("Database URL port does not match the allowlisted port");
  if (!/^\d{8,}$/.test(config.BIDMI_TEST_EXPECTED_SYSTEM_ID)) throw new Error("Expected PostgreSQL system identifier is invalid");
  if (!/^phase10-[a-f0-9-]{16,}$/i.test(config.BIDMI_TEST_INSTANCE_ID)) throw new Error("Disposable instance marker is invalid");

  return Object.freeze({ url, port });
}

export function isAllowedTestNetworkHost(host, allowlist = []) {
  if (isTestLoopbackHost(host)) return true;
  return allowlist.includes(host);
}

export function parseNetworkAllowlist(value = "") {
  const hosts = value.split(",").map((host) => host.trim()).filter(Boolean);
  for (const host of hosts) {
    if (net.isIP(host) === 0) throw new Error(`Network allowlist entries must be literal IP addresses: ${host}`);
    if (LOOPBACK_HOSTS.has(host)) throw new Error("Loopback addresses are already allowed and must not be redundantly listed");
  }
  return Object.freeze(hosts);
}

export function createTestChildEnvironment(config, base = process.env) {
  const allowlist = parseNetworkAllowlist(config.BIDMI_TEST_NETWORK_ALLOWLIST ?? "");
  const environment = {};
  for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
    if (base[key]) environment[key] = base[key];
  }

  environment.NODE_ENV = "test";
  environment.TZ = "UTC";
  environment.DATABASE_URL = config.BIDMI_TEST_DATABASE_URL;
  environment.BILLING_TEST_DATABASE_URL = config.BIDMI_TEST_DATABASE_URL;
  environment.BIDMI_TEST_EXPECTED_DATABASE = config.BIDMI_TEST_EXPECTED_DATABASE;
  environment.BIDMI_TEST_EXPECTED_USER = config.BIDMI_TEST_EXPECTED_USER;
  environment.BIDMI_TEST_EXPECTED_PORT = config.BIDMI_TEST_EXPECTED_PORT;
  environment.BIDMI_TEST_EXPECTED_SYSTEM_ID = config.BIDMI_TEST_EXPECTED_SYSTEM_ID;
  environment.BIDMI_TEST_INSTANCE_ID = config.BIDMI_TEST_INSTANCE_ID;
  environment.BIDMI_TEST_TARGET_KIND = config.BIDMI_TEST_TARGET_KIND;
  environment.BIDMI_TEST_NETWORK_ALLOWLIST = allowlist.join(",");
  environment.SMTP_HOST = "";
  environment.SMTP_PORT = "";
  environment.SMTP_USER = "";
  environment.SMTP_PASS = "";
  environment.RAZORPAY_KEY_ID = "";
  environment.RAZORPAY_KEY_SECRET = "";
  environment.RAZORPAY_WEBHOOK_SECRET = "";
  environment.RAZORPAY_MODE = "disabled";
  environment.BILLING_PROVIDER_MODE = "DISABLED";
  environment.BILLING_TEST_MODE_APPROVED = "false";
  environment.BILLING_LIVE_MODE_APPROVED = "false";
  environment.HTTP_PROXY = "";
  environment.HTTPS_PROXY = "";
  environment.ALL_PROXY = "";
  environment.http_proxy = "";
  environment.https_proxy = "";
  environment.all_proxy = "";
  environment.NO_PROXY = "*";
  environment.no_proxy = "*";
  return environment;
}
