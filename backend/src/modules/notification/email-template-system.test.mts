import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafeEmailSubject,
  assertTrustedEmailUrl,
  EMAIL_TEMPLATE_REGISTRY,
  renderBrandedEmail,
  validateEmailTemplate,
} from "./email-template-system.mts";

test("template registry declares all current email variants with input schemas", () => {
  assert.equal(Object.keys(EMAIL_TEMPLATE_REGISTRY).length, 16);
  for (const [name, template] of Object.entries(EMAIL_TEMPLATE_REGISTRY)) {
    assert.ok(template.category, `${name} category`);
    assert.ok(template.source, `${name} producer source`);
    assert.ok(template.schema, `${name} input schema`);
    assert.ok(Array.isArray(template.requiredVariables), `${name} required variables`);
  }
});

test("registration variables are validated before template rendering", () => {
  assert.deepEqual(validateEmailTemplate("REGISTRATION_VERIFICATION", {
    to: "person@example.invalid", name: "Ada", verificationUrl: "https://app.example.invalid/verify", expiresInHours: 24,
  }), { to: "person@example.invalid", name: "Ada", verificationUrl: "https://app.example.invalid/verify", expiresInHours: 24 });
  assert.throws(() => validateEmailTemplate("REGISTRATION_VERIFICATION", {
    to: "person@example.invalid", verificationUrl: "https://app.example.invalid/verify", expiresInHours: 24,
  }));
  assert.throws(() => validateEmailTemplate("REGISTRATION_VERIFICATION", {
    to: "person@example.invalid", name: "Ada", verificationUrl: "https://app.example.invalid/verify", expiresInHours: 24, unexpected: true,
  }));
});

test("Basic trial welcome variables require persisted dates and prohibit charge claims", () => {
  const valid = {
    to: "person@example.invalid", name: "Ada", organizationName: "Example Org",
    trialStartsAt: "2026-12-04T00:00:00.000Z", trialEndsAt: "2027-01-03T00:00:00.000Z", durationDays: 30,
    employeeLimit: 2, administratorLimit: 1, monthlyRfqLimit: 250, vendorLimit: null,
    procurementEnabled: true, procurementRequestLimit: null, paymentMethodRequired: false,
    automaticCharge: false, billingUrl: "https://app.example.invalid/buyer/billing",
  };
  assert.equal(validateEmailTemplate("BASIC_TRIAL_WELCOME", valid).durationDays, 30);
  assert.throws(() => validateEmailTemplate("BASIC_TRIAL_WELCOME", { ...valid, automaticCharge: true }));
  assert.throws(() => validateEmailTemplate("BASIC_TRIAL_WELCOME", { ...valid, trialEndsAt: "" }));
});

test("common renderer escapes values, includes official brand fallback and readable plain text", () => {
  const oldFrontend = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://app.example.invalid";
  const rendered = renderBrandedEmail({
    preheader: "Account verified",
    title: "Welcome <Ada>",
    greeting: "Ada & Co",
    introHtml: "<p>Your organization is ready.</p>",
    details: [{ label: "Organization", value: "<script>alert(1)</script>" }],
    cta: { label: "Open BID MI", url: "https://app.example.invalid/buyer" },
    footerNote: "Use your account securely.",
  });
  assert.match(rendered.html, /max-width:600px/);
  assert.match(rendered.html, /Powered by Iravya/);
  assert.match(rendered.html, /Racca Infotech Pvt\. Ltd\./);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.doesNotMatch(rendered.html, /<script>alert/);
  assert.match(rendered.text, /Open BID MI: https:\/\/app\.example\.invalid\/buyer/);
  assert.match(rendered.text, /Organization: <script>alert\(1\)<\/script>/);
  if (oldFrontend === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = oldFrontend;
});

test("action URL policy rejects credentials, insecure remote origins, and unsafe subjects", () => {
  const oldFrontend = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://app.example.invalid";
  assert.throws(() => assertTrustedEmailUrl("https://user:secret@app.example.invalid/reset"), /credentials/);
  assert.throws(() => assertTrustedEmailUrl("http://evil.example/reset"), /HTTPS/);
  assert.equal(assertTrustedEmailUrl("mailto:person@example.invalid"), "mailto:person@example.invalid");
  assert.throws(() => assertTrustedEmailUrl("https://evil.example/reset"), /origin/);
  if (oldFrontend === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = oldFrontend;
  assert.throws(() => assertSafeEmailSubject("Hello\r\nBcc: attacker@example.invalid"), /subject/);
  assert.throws(() => assertSafeEmailSubject(" "), /subject/);
});
