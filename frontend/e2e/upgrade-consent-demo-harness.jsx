import React from "react";
import { createRoot } from "react-dom/client";
import AutomaticUpgradeReview from "../src/views/Buyer/Billing/components/AutomaticUpgradeReview.jsx";

createRoot(document.getElementById("root")).render(
  <main style={{ maxWidth: 760, margin: "24px auto", padding: 16 }}>
    <AutomaticUpgradeReview
      quote={{
        id: "demo-quote", demonstrationOnly: true, sourcePlanCode: "BASIC", destinationPlanCode: "BUSINESS", interval: "MONTH",
        currency: "INR", proposedUnusedCatalogValueMinor: 590000, proposedDestinationRemainderMinor: 1180000,
        proposedDifferenceMinor: 590000, sourcePeriodStart: "2026-11-01T00:00:00.000Z", sourcePeriodEnd: "2026-12-01T00:00:00.000Z",
        fingerprint: "a".repeat(64), warning: "Catalog illustration only; no provider or payment action.",
      }}
      onAcceptQuote={() => { window.__demoConsentAttempted = true; }}
    />
  </main>,
);
