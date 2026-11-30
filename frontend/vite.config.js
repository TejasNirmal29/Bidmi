import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const configDirectory = path.dirname(fileURLToPath(import.meta.url));

// https://vitejs.dev/config/
export default defineConfig(({ command }) => {
  const envDir = process.env.BIDMI_TEST_VITE_ENV_DIR;
  if (command === "serve") {
    if (envDir) {
      const absoluteEnvDir = path.resolve(envDir);
      const name = path.basename(absoluteEnvDir);
      if (!name.startsWith("vite-empty-env") && !name.startsWith("bidmi-vite-test-env-")) {
        throw new Error("Local Vite must use the dedicated empty BID MI test env directory");
      }
      if (!fs.statSync(absoluteEnvDir, { throwIfNoEntry: false })?.isDirectory()
        || fs.readdirSync(absoluteEnvDir).length !== 0) {
        throw new Error("The isolated Vite env directory must exist and remain empty");
      }
    } else {
      const projectEnvFiles = fs.readdirSync(process.cwd()).filter((name) => /^\\.env(?:\\.|$)/.test(name));
      if (projectEnvFiles.length) {
        throw new Error("Vite serve is blocked while frontend env files exist; provide a verified empty BIDMI_TEST_VITE_ENV_DIR");
      }
    }
  }

  const localApiOrigin = (() => {
    const configured = process.env.BIDMI_LOCAL_API_ORIGIN;
    if (!configured) return "http://127.0.0.1:5000";
    let parsed;
    try { parsed = new URL(configured); } catch {
      throw new Error("BIDMI_LOCAL_API_ORIGIN must be an explicit local HTTP origin");
    }
    if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1" || !parsed.port
      || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("BIDMI_LOCAL_API_ORIGIN must use http://127.0.0.1 with an explicit port and no path or credentials");
    }
    return parsed.origin;
  })();

  const localFakeProviderUrl = process.env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER === "enabled"
    ? process.env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL?.trim()
    : "";
  if (command === "serve" && localFakeProviderUrl) {
    let fake;
    try { fake = new URL(localFakeProviderUrl); } catch { throw new Error("Manual fake checkout requires a valid loopback provider URL"); }
    if (fake.protocol !== "http:" || fake.hostname !== "127.0.0.1" || !fake.port || fake.pathname !== "/v1" ||
      fake.username || fake.password || fake.search || fake.hash) {
      throw new Error("Manual fake checkout is restricted to the attested loopback Test Mode provider");
    }
  }
  const manualCheckoutPlugin = command === "serve" && localFakeProviderUrl ? {
    name: "bidmi-manual-local-fake-checkout",
    transformIndexHtml() {
      const fakeOrigin = new URL(localFakeProviderUrl).origin;
      const script = `
        <script>
          (() => {
            const provider = ${JSON.stringify(fakeOrigin)};
            const post = async (path, body) => {
              const response = await fetch(provider + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || "Local payment simulation failed");
              return result;
            };
            const show = ({ title, detail, actions }) => new Promise((resolve) => {
              const shade = document.createElement("div");
              shade.setAttribute("role", "presentation");
              Object.assign(shade.style, { position: "fixed", inset: "0", zIndex: "99999", background: "rgba(15,23,42,.62)", display: "grid", placeItems: "center", padding: "18px" });
              const panel = document.createElement("section");
              panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-label", title);
              Object.assign(panel.style, { width: "min(440px,100%)", background: "white", color: "#172033", borderRadius: "14px", padding: "24px", boxShadow: "0 20px 60px rgba(0,0,0,.3)", fontFamily: "system-ui,sans-serif" });
              const heading = document.createElement("h2"); heading.textContent = title; heading.style.marginTop = "0";
              const copy = document.createElement("p"); copy.textContent = detail;
              const note = document.createElement("p"); note.textContent = "Local deterministic simulation · no Razorpay or bank request"; note.style.color = "#8a3d18";
              const status = document.createElement("p"); status.setAttribute("aria-live", "polite");
              const controls = document.createElement("div"); Object.assign(controls.style, { display: "flex", gap: "10px", flexWrap: "wrap" });
              let finished = false;
              const close = (value) => { if (finished) return; finished = true; shade.remove(); resolve(value); };
              for (const action of actions) {
                const button = document.createElement("button"); button.type = "button"; button.textContent = action.label;
                Object.assign(button.style, { border: "1px solid #bbb", borderRadius: "8px", padding: "10px 14px", background: action.primary ? "#701a40" : "white", color: action.primary ? "white" : "#172033", cursor: "pointer" });
                button.addEventListener("click", async () => {
                  if (!action.run) { close(action.value); return; }
                  for (const item of controls.querySelectorAll("button")) item.disabled = true;
                  status.textContent = "Processing local test fixture…";
                  try { close(await action.run()); }
                  catch (error) { for (const item of controls.querySelectorAll("button")) item.disabled = false; status.textContent = error.message || "Simulation failed"; }
                });
                controls.append(button);
              }
              panel.append(heading, copy, note, status, controls); shade.append(panel); document.body.append(shade);
              panel.querySelector("button")?.focus();
            });
            window.Razorpay = class LocalRazorpayCheckout {
              constructor(options) { this.options = options; this.handlers = {}; }
              on(name, handler) { this.handlers[name] = handler; }
              open() {
                const subscriptionId = this.options.subscription_id;
                const showError = (error) => this.handlers["payment.failed"]?.({ error: { description: error.message } });
                show({ title: "BID MI local Test Mode checkout", detail: this.options.description || "Synthetic subscription payment", actions: [
                  { label: "Simulate successful payment", primary: true, run: async () => {
                    const result = await post("/__test__/capture", { subscriptionId });
                    await post("/__test__/deliver-core-webhook", { event: "payment.captured", paymentId: result.paymentId });
                    this.options.handler?.({ razorpay_payment_id: result.paymentId, razorpay_subscription_id: subscriptionId, razorpay_signature: result.signature });
                    return true;
                  } },
                  { label: "Simulate failed payment", run: async () => {
                    const result = await post("/__test__/fail", { subscriptionId });
                    await post("/__test__/deliver-core-webhook", { event: "payment.failed", paymentId: result.payment.id });
                    showError(new Error("Synthetic payment failed"));
                    this.options.modal?.ondismiss?.(); return true;
                  } },
                  { label: "Cancel checkout", value: null },
                ] }).then((value) => { if (value === null) this.options.modal?.ondismiss?.(); });
              }
              close() { this.options.modal?.ondismiss?.(); }
            };
            window.__BIDMI_RZP_MOCK_CHECKOUT_HARNESS__ = async ({ type, operation, checkout }) => {
              if (type === "authorization") return show({ title: "Local replacement mandate", detail: "No bank mandate is created. Choose a deterministic fixture outcome.", actions: [
                { label: "Authorize synthetic mandate", primary: true, run: () => post("/__test__/checkout/authorization", { subscriptionId: operation.replacementSubscriptionId }) },
                { label: "Cancel", value: null },
              ] });
              if (type === "differential") return show({ title: "Local differential payment", detail: "No real payment is collected. The app receives a signed local callback and webhook.", actions: [
                { label: "Complete synthetic payment", primary: true, run: async () => {
                  const callback = await post("/__test__/checkout/differential", { orderId: checkout.order_id, amount: checkout.amount });
                  await post("/__test__/deliver-capture-webhook", { paymentId: callback.razorpay_payment_id });
                  return callback;
                } },
                { label: "Cancel", value: null },
              ] });
              return null;
            };
          })();
        </script>`;
      return [{ tag: "script", children: script.replace(/^\s*<script>|<\/script>\s*$/g, "") }];
    },
  } : null;

  return {
  base: "/",
  envDir: envDir ? path.resolve(envDir) : undefined,
  plugins: [react(), ...(manualCheckoutPlugin ? [manualCheckoutPlugin] : [])],
  define: { global: "window" },
  server: {
    proxy: {
      "/api": {
        target: localApiOrigin,
        changeOrigin: true,
      },
      "/uploads": {
        target: localApiOrigin,
        changeOrigin: true,
      },
      "/socket.io": {
        target: localApiOrigin,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(configDirectory, "src"),
      "@components": path.resolve(configDirectory, "src/components"),
      "@config": path.resolve(configDirectory, "src/config"),
      "@constants": path.resolve(configDirectory, "src/constants"),
      "@helpers": path.resolve(configDirectory, "src/helpers"),
      "@hooks": path.resolve(configDirectory, "src/hooks"),
      "@layouts": path.resolve(configDirectory, "src/layouts"),
      "@navigation": path.resolve(configDirectory, "src/navigation"),
      "@redux": path.resolve(configDirectory, "src/redux"),
      "@services": path.resolve(configDirectory, "src/services"),
      "@utils": path.resolve(configDirectory, "src/utils"),
      "@views": path.resolve(configDirectory, "src/views"),
      "@contexts": path.resolve(configDirectory, "src/contexts"),
      "@contracts": path.resolve(configDirectory, "../shared/contracts"),
    },
  },
  };
});
