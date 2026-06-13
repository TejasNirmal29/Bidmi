import React, { Fragment } from "react";
import { Layout, Grid } from "antd";
import AppHeader from "@components/Header";

const AppLayout = ({ children }) => {
  return (
    <Fragment>
      <AppHeader />
      <Layout className="app-container">{children}</Layout>
    </Fragment>
  );
};

export default AppLayout;
