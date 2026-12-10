import React, { useCallback, useEffect } from "react";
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

export default function BuyerTrialWelcomeGate({ user, children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const notifier = useNotifier();
  const notify = typeof notifier === "function" ? notifier : notifier?.notify;
  const eligibleAdmin = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const subscriptionQuery = useGetBillingSubscriptionQuery(
    { limit: 1, offset: 0 },
    { skip: !eligibleAdmin, refetchOnMountOrArgChange: true, pollingInterval: 60_000 },
  );
  const [acknowledge, acknowledgement] = useAcknowledgeTrialWelcomeMutation();
  const subscription = subscriptionQuery.data?.subscription;
  const activeTrial =
    subscription?.status === "TRIALING" &&
    Boolean(subscription?.trialEndsAt) &&
    subscription?.trialActive !== false;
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
  };
  const trialEntitlements = limits ? {
    employees: limits.maxEmployees,
    superAdmins: limits.maxSuperAdmins,
    monthlyRfqs: limits.monthlyBidLimit,
    vendorsUnlimited: limits.maxVendors == null,
    unlimitedIravya: procurementQuery.data?.status === "ACTIVE" && procurementQuery.data?.monthlyRequestLimit == null,
    commonCapabilities: Object.entries(featureLabels).filter(([key]) => usageQuery.data?.plan?.features?.[key] === true).map(([, label]) => label),
  } : null;
  const showWelcome = activeTrial && subscription?.trialWelcomeAcknowledged === false;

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
          plans={plansQuery.data?.plans ?? []}
          loading={acknowledgement.isLoading}
          onGetStarted={() => acknowledgeAndContinue("/buyer/home")}
          onViewPlanDetails={() => acknowledgeAndContinue("/buyer/billing")}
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
