const net = require("node:net");
const http = require("node:http");
const https = require("node:https");

const allowlist = new Set(
  (process.env.BIDMI_TEST_NETWORK_ALLOWLIST ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean),
);
const loopback = new Set(["127.0.0.1", "::1", "localhost"]);

function isLoopback(host) {
  const normalized = host?.toLowerCase().replace(/^::ffff:/, "");
  if (loopback.has(normalized)) return true;
  const octets = normalized?.split(".").map(Number);
  return octets?.length === 4 && octets[0] === 127 && octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255);
}

function hostFromArgs(args) {
  const first = args[0];
  if (typeof first === "string") return first;
  if (first && typeof first === "object") return first.host ?? first.hostname ?? "localhost";
  if (args[1] && typeof args[1] === "object") return args[1].host ?? args[1].hostname ?? "localhost";
  if (typeof args[1] === "string") return args[1];
  return "localhost";
}

function pinLocalhostToIPv4(args) {
  const first = args[0];
  if (first && typeof first === "object" && first.host?.toLowerCase() === "localhost") {
    return [{ ...first, host: "127.0.0.1" }, ...args.slice(1)];
  }
  if (typeof args[1] === "string" && args[1].toLowerCase() === "localhost") {
    return [first, "127.0.0.1", ...args.slice(2)];
  }
  if (args[1] && typeof args[1] === "object" && args[1].host?.toLowerCase() === "localhost") {
    return [first, { ...args[1], host: "127.0.0.1" }, ...args.slice(2)];
  }
  return args;
}

function assertAllowed(host, api) {
  if (isLoopback(host) || allowlist.has(host)) return;
  const safeHost = typeof host === "string" ? host.replace(/[^0-9a-zA-Z:.\-]/g, "?") : "unknown";
  const error = new Error(`${api} blocked network host ${safeHost} in BID MI test isolation`);
  error.code = "BIDMI_TEST_EXTERNAL_NETWORK_BLOCKED";
  throw error;
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
  const safeArgs = pinLocalhostToIPv4(args);
  assertAllowed(hostFromArgs(safeArgs), "TCP");
  return originalConnect.apply(this, safeArgs);
};

for (const client of [http, https]) {
  for (const method of ["request", "get"]) {
    const original = client[method];
    client[method] = function guardedRequest(...args) {
      const target = args[0] instanceof URL
        ? args[0]
        : typeof args[0] === "string" && /^https?:\/\//i.test(args[0])
          ? new URL(args[0])
          : null;
      const optionsHost = hostFromArgs(args);
      assertAllowed(target?.hostname ?? optionsHost, "HTTP");
      return original.apply(this, args);
    };
  }
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async function guardedFetch(input, init) {
  const url = input instanceof URL ? input : new URL(typeof input === "string" ? input : input.url);
  assertAllowed(url.hostname, "Fetch");
  return originalFetch.call(this, input, init);
};
