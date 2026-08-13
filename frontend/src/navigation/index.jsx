import React from "react";
import { Navigate, Routes, Route } from "react-router-dom";
import { useSelector } from "react-redux";
import routes from "./routes";
import NoMatch from "@views/NoMatch";
import { getHomePathForRole, getLoginPathForRole } from "@utils/auth/roles";

function Navigation() {
  const { accessToken, user } = useSelector((state) => state.auth);

  return (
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
                  userRole={user?.role}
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
      <Route path="*" element={<NoMatch />} />
    </Routes>
  );
}

export default Navigation;

const ProtectedRoute = ({ children, token, userRole, requiredRole, loginPath }) => {
  if (!token) {
    return <Navigate to={loginPath} replace />;
  }

  if (requiredRole && userRole?.toUpperCase?.() !== requiredRole) {
    // Authenticated but wrong portal — send to their own home, not the other login.
    return <Navigate to={getHomePathForRole(userRole) || getLoginPathForRole(userRole)} replace />;
  }

  return children;
};
