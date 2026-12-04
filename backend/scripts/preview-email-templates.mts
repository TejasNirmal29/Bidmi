import { createServer } from "node:http";
import { EMAIL_TEMPLATE_REGISTRY, escapeEmailHtml, renderBrandedEmail, type EmailTemplateId } from "../src/modules/notification/email-template-system.mts";

if (process.env.NODE_ENV === "production") throw new Error("The email preview gallery is disabled in production");

const port = Number(process.env.EMAIL_PREVIEW_PORT ?? 4177);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("EMAIL_PREVIEW_PORT must be between 1024 and 65535");

const subjects: Record<EmailTemplateId, string> = {
  PASSWORD_RESET: "Reset your BID MI password",
  REGISTRATION_VERIFICATION: "Verify your email address | BID MI",
  ACCOUNT_ACTIVATED: "Welcome to BID MI — Your account is ready",
  TRIAL_EXPIRED: "Your BID MI free trial has ended",
  BASIC_TRIAL_WELCOME: "Welcome to BID MI — Let's get started",
  TRIAL_EXPIRY_REMINDER: "Your BID MI free trial ends in 3 days",
  SUBSCRIPTION_ACTIVATED: "Your BID MI subscription is active",
  RENEWAL_SUCCEEDED: "BID MI subscription renewal recorded",
  PAYMENT_FAILED: "Payment needs attention | BID MI",
  SUBSCRIPTION_CANCELED: "Your BID MI subscription was cancelled",
  SUBSCRIPTION_EXPIRED: "Your BID MI subscription has ended",
  ENTERPRISE_INQUIRY_RECEIVED: "Enterprise inquiry INQ-DEMO-2026 | BID MI",
  VENDOR_INVITE: "You're invited to join Iravya Enterprises on BID MI",
  PURCHASE_ORDER_ISSUED: "Purchase Order PO-DEMO-2041 | BID MI",
  RFQ_INVITATION: "New RFQ invitation — RFQ-DEMO-2041 | BID MI",
  RFQ_CLOSING_SOON: "RFQ closing soon — RFQ-DEMO-2041 | BID MI",
};

function exampleContent(id: EmailTemplateId) {
  const titles: Record<EmailTemplateId, string> = {
    PASSWORD_RESET: "Reset your password", REGISTRATION_VERIFICATION: "Verify your email address", ACCOUNT_ACTIVATED: "Welcome to BID MI — Your account is ready",
    TRIAL_EXPIRED: "Your Basic trial has ended", BASIC_TRIAL_WELCOME: "Welcome to BID MI — Let's get started",
    TRIAL_EXPIRY_REMINDER: "Your Basic trial is ending soon", SUBSCRIPTION_ACTIVATED: "Subscription active",
    RENEWAL_SUCCEEDED: "Renewal recorded", PAYMENT_FAILED: "Payment was not completed",
    SUBSCRIPTION_CANCELED: "Cancellation confirmed", SUBSCRIPTION_EXPIRED: "Subscription ended",
    ENTERPRISE_INQUIRY_RECEIVED: "Enterprise inquiry received", VENDOR_INVITE: "You're invited",
    PURCHASE_ORDER_ISSUED: "Purchase Order issued", RFQ_INVITATION: "New RFQ invitation",
    RFQ_CLOSING_SOON: "Bidding closes soon",
  };
  const dates = [{ label: "Trial starts", value: "4 Dec 2026" }, { label: "Trial ends", value: "3 Jan 2027" }];
  const rows = id === "BASIC_TRIAL_WELCOME" || id === "TRIAL_EXPIRED" || id === "TRIAL_EXPIRY_REMINDER"
    ? dates
    : [{ label: "Reference", value: id.includes("RFQ") ? "RFQ-DEMO-2041" : id.includes("PURCHASE_ORDER") ? "PO-DEMO-2041" : "SYNTHETIC-DEMO-01" }, { label: "Organization", value: "Iravya Enterprises (synthetic)" }];
  const result = renderBrandedEmail({
    preheader: `Synthetic local preview for ${id.replaceAll("_", " ").toLowerCase()}. No email will be sent.`,
    eyebrow: EMAIL_TEMPLATE_REGISTRY[id].category,
    title: titles[id], greeting: "Aarav",
    introHtml: `<p style="margin:0;">This is a synthetic preview for <strong>${escapeEmailHtml(id.replaceAll("_", " "))}</strong>. Production content and recipient eligibility are determined by the application event.</p>`,
    details: rows,
    footerNote: "Synthetic preview only. No password, payment, or production customer data is present.",
  });
  return result;
}

const ids = Object.keys(EMAIL_TEMPLATE_REGISTRY) as EmailTemplateId[];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BID MI Email Preview Gallery</title><style>
*{box-sizing:border-box}html,body{width:100%;max-width:100%;margin:0;overflow-x:hidden}body{background:#f4f5f7;color:#202124;font:14px Arial,sans-serif}.top{background:#5C1333;color:#fff;padding:18px 24px}.top h1{margin:0 0 6px;font-size:22px}.top p{margin:0;color:#f5eaf0}.layout{display:grid;grid-template-columns:280px minmax(0,1fr);min-height:calc(100vh - 90px);min-width:0;width:100%}nav{padding:16px;background:#fff;border-right:1px solid #e5e7eb;min-width:0}nav button{display:block;width:100%;text-align:left;padding:10px 12px;margin:3px 0;border:0;border-radius:5px;background:transparent;color:#202124;cursor:pointer}nav button:hover,nav button[aria-current=true]{background:#FAF6F8;color:#5C1333;font-weight:700}.main{padding:20px;min-width:0;width:100%;overflow:hidden}.meta{background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:16px;margin-bottom:16px;min-width:0}.meta h2{margin:0 0 8px;color:#5C1333}.meta dl{display:grid;grid-template-columns:140px minmax(0,1fr);gap:8px;margin:0;min-width:0}.meta dt,.meta dd{min-width:0;max-width:100%;overflow-wrap:anywhere;word-break:break-word;white-space:normal}.meta dt{color:#667085}.meta dd{margin:0}.meta pre{max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}.preview{display:grid;grid-template-columns:minmax(0,1fr) 375px;gap:16px;align-items:start;min-width:0}.device{background:#e9ebef;border:1px solid #d0d5dd;border-radius:8px;padding:10px;min-width:0;max-width:100%}.device b{display:block;margin:0 0 8px;color:#667085;font-size:12px}.device iframe{display:block;width:100%;max-width:100%;height:760px;border:0;background:#f5f5f5}.device.mobile{width:375px;max-width:100%}@media(max-width:950px){.preview{grid-template-columns:1fr}}@media(max-width:720px){.layout{grid-template-columns:minmax(0,1fr)}nav{display:flex;overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid #e5e7eb;gap:4px}nav button{flex:0 0 auto;white-space:nowrap;width:auto}.main{padding:12px}.preview{grid-template-columns:minmax(0,1fr)}.device.mobile{width:100%;max-width:375px}.meta dl{grid-template-columns:minmax(0,1fr);gap:3px}.meta dd{margin:0 0 8px}}
</style></head><body><header class="top"><h1>BID MI Email Template Gallery</h1><p>Local synthetic previews only · no SMTP access · ${ids.length} registered templates</p></header><div class="layout"><nav aria-label="Email templates">${ids.map((id, index) => `<button type="button" data-template="${id}" aria-current="${index === 0}">${escapeEmailHtml(EMAIL_TEMPLATE_REGISTRY[id].category)} · ${escapeEmailHtml(id.replaceAll("_", " "))}</button>`).join("")}</nav><main class="main"><section class="meta"><h2 id="title"></h2><dl><dt>Subject</dt><dd id="subject"></dd><dt>Preview</dt><dd id="preheader"></dd><dt>Recipient example</dt><dd>aarav@example.invalid (synthetic)</dd><dt>Source trigger</dt><dd id="source"></dd><dt>Required variables</dt><dd id="variables"></dd><dt>HTML version</dt><dd>Rendered below using the shared layout</dd><dt>Plain text</dt><dd><pre id="plain" style="white-space:pre-wrap"></pre></dd></dl></section><section class="preview"><div class="device"><b>Desktop email view</b><iframe title="Desktop email preview" id="desktop"></iframe></div><div class="device mobile"><b>Mobile email view · 375px</b><iframe title="Mobile email preview" id="mobile"></iframe></div></section></main></div><script>
const examples=${JSON.stringify(Object.fromEntries(ids.map((id) => [id, { subject: subjects[id], source: EMAIL_TEMPLATE_REGISTRY[id].source, category: EMAIL_TEMPLATE_REGISTRY[id].category, variables: EMAIL_TEMPLATE_REGISTRY[id].requiredVariables, ...exampleContent(id) }])))};
function select(id){const x=examples[id];if(!x)return;document.getElementById('title').textContent=id.replaceAll('_',' ');document.getElementById('subject').textContent=x.subject;document.getElementById('preheader').textContent='Synthetic local preview for '+id.replaceAll('_',' ').toLowerCase()+'. No email will be sent.';document.getElementById('source').textContent=x.source;document.getElementById('variables').textContent=x.variables.join(', ')||'None';document.getElementById('plain').textContent=x.text;const src='data:text/html;charset=utf-8,'+encodeURIComponent(x.html);document.getElementById('desktop').src=src;document.getElementById('mobile').src=src;document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',String(b.dataset.template===id)))}document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>select(b.dataset.template)));const requested=new URLSearchParams(location.search).get('template');select(examples[requested]?requested:${JSON.stringify(ids[0])});
</script></body></html>`;

const server = createServer((request, response) => {
  if (request.method !== "GET" || !["/", "/health"].includes(new URL(request.url ?? "/", "http://127.0.0.1").pathname)) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Not found"); return;
  }
  if (request.url?.startsWith("/health")) { response.writeHead(200, { "content-type": "text/plain" }).end("ok"); return; }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src data:; connect-src 'none'; img-src https: data:" }).end(html);
});
server.listen(port, "127.0.0.1", () => console.log(`Email preview gallery: http://127.0.0.1:${port}`));
