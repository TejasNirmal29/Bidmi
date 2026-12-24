import React from "react";
import { Navigate, useLocation } from "react-router-dom";

export default function LegacyAuthRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={pathname.substring(0, pathname.lastIndexOf("/")) + search + hash} />;
}
