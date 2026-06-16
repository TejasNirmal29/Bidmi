import React, { Suspense as AppLoading } from "react";
import { Provider } from "react-redux";
import { store, persistor } from "@redux/store";
import { PersistGate } from "redux-persist/integration/react";
import { BrowserRouter as AppRouter } from "react-router-dom";
import Fallback from "@components/Fallback";
import { ConfigProvider as AppTheme } from "antd";
import NotificationProvider from "@components/NotificationProvider";
import { SocketProvider } from "@contexts/SocketProvider";
import "./global.css";
const Navigation = React.lazy(() => import("@navigation"));
function App() {
  const themeConfig = {
    token: {
      fontFamily: '"Times New Roman", Times, serif',
    },
  };

  return (
    <Provider store={store}>
      <NotificationProvider>
        <PersistGate loading={<Fallback />} persistor={persistor}>
          <SocketProvider>
            <AppLoading fallback={<Fallback />}>
              <AppRouter>
                <AppTheme theme={themeConfig}>
                  <Navigation />
                </AppTheme>
              </AppRouter>
            </AppLoading>
          </SocketProvider>
        </PersistGate>
      </NotificationProvider>
    </Provider>
  );
}

export default App;
