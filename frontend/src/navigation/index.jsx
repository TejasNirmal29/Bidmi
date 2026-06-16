import React from "react";
import { Navigate, Routes, Route } from "react-router-dom";
import { useSelector } from "react-redux";
import routes from "./routes";
import NoMatch from "@views/NoMatch";
import { getLoginPathForRole } from "@utils/auth/roles";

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
                  path={Page.loginPath ?? "/auth/buyer-login"}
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

const ProtectedRoute = ({ children, token, userRole, requiredRole, path }) => {
  if (!token) {
    return <Navigate to={path} replace />;
  }

  if (requiredRole && userRole?.toUpperCase?.() !== requiredRole) {
    return (
      <Navigate to={getLoginPathForRole(userRole)} replace />
    );
  }

  return children;
};
