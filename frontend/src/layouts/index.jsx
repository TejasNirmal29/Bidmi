import React, { Fragment } from "react";
import { Layout } from "antd";
import AppHeader from "@components/Header";

const AppLayout = ({ children }) => (
  <Fragment>
    <div className="app-typography">
      <AppHeader />
      <Layout className="app-container">{children}</Layout>
    </div>
  </Fragment>
);

export default AppLayout;
