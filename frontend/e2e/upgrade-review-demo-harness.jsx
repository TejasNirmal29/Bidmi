import React from "react";
import { createRoot } from "react-dom/client";
import UpgradeReviewDemo from "../src/views/Buyer/Billing/components/UpgradeReviewDemo.jsx";
import AutomaticUpgradeReview from "../src/views/Buyer/Billing/components/AutomaticUpgradeReview.jsx";

createRoot(document.getElementById("root")).render(
  <main>
    <AutomaticUpgradeReview
      quote={{ id: "synthetic-quote", authoritative: true, chargeable: true, payableMinor: 590000, currency: "INR" }}
      availability={{ enabled: false, blockers: ["Provider proration and billing-period behavior have not been verified", "Automatic upgrade execution remains disabled"] }}
      onAcceptQuote={() => { window.__upgradeAcceptAttempted = true; }}
      onRefreshStatus={() => { window.__upgradeStatusRefreshAttempted = true; }}
    />
    <AutomaticUpgradeReview
      quote={{
        id: "demo-quote", demonstrationOnly: true, sourcePlanCode: "BASIC", destinationPlanCode: "BUSINESS", interval: "MONTH",
        currency: "INR", proposedUnusedCatalogValueMinor: 590000, proposedDestinationRemainderMinor: 1180000,
        proposedDifferenceMinor: 590000, sourcePeriodStart: "2026-11-01T00:00:00.000Z", sourcePeriodEnd: "2026-12-01T00:00:00.000Z",
        fingerprint: "a".repeat(64), warning: "Catalog illustration only; no provider or payment action.",
      }}
      onAcceptQuote={() => { window.__demoConsentAttempted = true; }}
    />
    <UpgradeReviewDemo
      open
      onClose={() => {}}
      currentPlan={{ code: "BASIC", name: "Basic" }}
      destinationPlan={{ code: "BUSINESS", name: "Business" }}
      interval="MONTH"
    />
  </main>,
);
