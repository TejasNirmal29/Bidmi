import React from "react";
import { Navigate, Routes, Route, useLocation, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import routes from "./routes";
import NoMatch from "@views/NoMatch";
import { getHomePathForRole, getLoginPathForRole } from "@utils/auth/roles";
import BuyerTrialWelcomeGate from "@components/BuyerTrialWelcomeGate";
import { isBillingOnlyBuyerPath } from "./billingOnlyBuyerPath.mjs";

function Navigation() {
  const { accessToken, user } = useSelector((state) => state.auth);
  const location = useLocation();

  return (
    <>
    <Routes>
      {routes.map((Page) => {
        if (Page.protected) {
          return (
            <Route
              key={Page.path}
              path={Page.path}
              element={
                <ProtectedRoute
                  token={accessToken}
                  location={location}
                  userRole={user?.role}
                  user={user}
                  requiredRole={Page.role}
                  loginPath={Page.loginPath ?? "/auth/buyer-login"}
                >
                  <Page.component />
                </ProtectedRoute>
              }
            />
          );
        }
        return (
          <Route key={Page.path} path={Page.path} element={<Page.component />} />
        );
      })}
      <Route path="/buyer/budgetary" element={<Navigate to="/buyer/budgets" replace />} />
      <Route path="/buyer/audit" element={<Navigate to="/buyer/audit-logs" replace />} />
      <Route path="/platform/organizations/new" element={<Navigate to="/platform/companies/new" replace />} />
      <Route path="/platform/organizations/:id" element={<PlatformOrgDetailRedirect />} />
      <Route path="*" element={<NoMatch />} />
    </Routes>
    {accessToken && user?.role?.toUpperCase?.() === "BUYER" && location.pathname.startsWith("/buyer/")
      ? <BuyerTrialWelcomeGate user={user} />
      : null}
    </>
  );
}

export default Navigation;

function PlatformOrgDetailRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/platform/companies/${id}` : "/platform/companies"} replace />;
}

const ProtectedRoute = ({ children, token, userRole, user, requiredRole, loginPath, location }) => {
  if (!token) {
    if (location?.pathname?.startsWith("/buyer/")) {
      const returnTo = `${location.pathname}${location.search}`;
      const query = new URLSearchParams({ returnTo });
      return <Navigate to={`${loginPath}${loginPath.includes("?") ? "&" : "?"}${query}`} replace />;
    }
    return <Navigate to={loginPath} replace />;
  }

  if (requiredRole && userRole?.toUpperCase?.() !== requiredRole) {
    // Authenticated but wrong portal — send to their own home, not the other login.
    return <Navigate to={getHomePathForRole(userRole) || getLoginPathForRole(userRole)} replace />;
  }

  if (
    requiredRole === "BUYER" &&
    user?.billingEnforced &&
    !user?.hasBillingAccess &&
    !isBillingOnlyBuyerPath(location?.pathname)
  ) {
    return <Navigate to="/buyer/billing" replace />;
  }

  return children;
};
