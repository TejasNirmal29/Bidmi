import React, { Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import reportWebVitals from "./reportWebVitals";
import Fallback from "@components/Fallback";

const App = lazy(() => import("./App"));

const container = document.getElementById("root");
const root = createRoot(container);

root.render(
  <Suspense fallback={<Fallback />}>
    <App />
  </Suspense>,
);

reportWebVitals();
