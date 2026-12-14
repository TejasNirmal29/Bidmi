import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Alert } from "antd";
import { useNotifier } from "@components/NotificationProvider";
import {
  useAcknowledgeTrialWelcomeMutation,
  useGetBillingPlansQuery,
  useGetBillingUsageQuery,
  useGetBillingSubscriptionQuery,
} from "@redux/api/billingApi";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import { TrialWelcomeModal } from "@views/Buyer/Billing/components/TrialWelcomeModal";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { isActiveTrial } from "./trialStatus.mjs";

export default function BuyerTrialWelcomeGate({ user, children }) {
  const { user: profileUser } = useBuyerAuth();
  const [interval, setInterval] = useState("MONTH");
  const navigate = useNavigate();
  const location = useLocation();
  const notifier = useNotifier();
  const notify = typeof notifier === "function" ? notifier : notifier?.notify;
  const gateUser = profileUser?.buyerPermission ? profileUser : user;
  const eligibleAdmin = gateUser?.buyerPermission === "PROCUREMENT_ADMIN";
  const subscriptionQuery = useGetBillingSubscriptionQuery(
    { limit: 1, offset: 0 },
    { skip: !eligibleAdmin, refetchOnMountOrArgChange: true, pollingInterval: 60_000 },
  );
  const [acknowledge, acknowledgement] = useAcknowledgeTrialWelcomeMutation();
  const subscription = subscriptionQuery.data?.subscription;
  const activeTrial = isActiveTrial(subscription);
  const plansQuery = useGetBillingPlansQuery(undefined, { skip: !activeTrial });
  const usageQuery = useGetBillingUsageQuery(undefined, { skip: !activeTrial });
  const procurementQuery = useGetIravyaSubscriptionSummaryQuery(undefined, { skip: !activeTrial });
  const limits = usageQuery.data?.plan?.limits;
  const featureLabels = {
    vendorPortal: "Vendor Portal",
    rfq: "RFQ Management",
    bidSubmission: "Bid Submission",
    negotiations: "Negotiations",
    budget: "Budget Management",
    purchaseOrders: "Purchase Orders",
    approvalWorkflow: "Approval Workflow",
    advancedAnalytics: "Analytics",
    reminders: "Reminders",
    auditLogs: "Audit Logs",
    mfa: "Multi-factor authentication",
  };
  const trialEntitlements = limits ? {
    employees: limits.maxEmployees,
    superAdmins: limits.maxSuperAdmins,
    monthlyRfqs: limits.monthlyBidLimit,
    storageMb: limits.storageMb,
    vendorsUnlimited: limits.maxVendors == null,
    unlimitedIravya: procurementQuery.data?.status === "ACTIVE" && procurementQuery.data?.monthlyRequestLimit == null,
    commonCapabilities: Object.entries(featureLabels).filter(([key]) => usageQuery.data?.plan?.features?.[key] === true).map(([, label]) => label),
  } : null;
  const welcomePlans = (plansQuery.data?.plans ?? []).filter((plan) =>
    ["BASIC", "BUSINESS", "ENTERPRISE"].includes(String(plan?.code ?? "").toUpperCase()),
  );
  // The billing record is the source of truth for whether the welcome flow was
  // completed. Login counters can be absent from a refreshed session or change
  // before this gate mounts, which used to suppress the trial prompt entirely.
  const showWelcome = eligibleAdmin && activeTrial && subscription?.trialWelcomeAcknowledged === false;

  useEffect(() => {
    if (location.pathname !== "/buyer/billing" || location.hash !== "#billing-plans-section") return undefined;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("billing-plans-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.pathname]);

  const viewPlans = useCallback(() => {
    if (location.pathname === "/buyer/billing") {
      document.getElementById("billing-plans-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    navigate("/buyer/billing#billing-plans-section");
  }, [location.pathname, navigate]);

  const acknowledgeAndContinue = useCallback(async (destination) => {
    try {
      await acknowledge().unwrap();
      if (destination) navigate(destination);
    } catch {
      notify?.("error", { message: "We could not save your trial welcome acknowledgement. Please try again." });
    }
  }, [acknowledge, navigate, notify]);

  return (
    <>
      {children}
      {showWelcome && (
        <TrialWelcomeModal
          open
          trialStartDate={subscription.currentPeriodStart}
          trialExpiryDate={subscription.trialEndsAt}
          entitlements={trialEntitlements}
          plans={welcomePlans}
          interval={interval}
          loading={acknowledgement.isLoading}
          onIntervalChange={setInterval}
          onGetStarted={() => acknowledgeAndContinue("/buyer/home")}
          onViewPlanDetails={() => acknowledgeAndContinue("/buyer/billing#billing-plans-section")}
          onSelectPlan={(plan, selectedInterval) => acknowledgeAndContinue(
            `/buyer/billing?planCode=${encodeURIComponent(plan.code)}&interval=${encodeURIComponent(selectedInterval)}#billing-plans-section`,
          )}
        />
      )}
      {subscriptionQuery.isError && eligibleAdmin && (
        <span role="status" aria-live="polite" style={{ display: "none" }}>
          Trial status could not be refreshed.
        </span>
      )}
    </>
  );
}
