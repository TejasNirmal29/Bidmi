import React, { createContext, useContext } from "react";
import { notification } from "antd";

const NotificationContext = createContext();
 const NotificationProvider = ({ children }) => {
  const [api, contextHolder] = notification.useNotification({
    placement: "topRight",
  });

  const notify = (type, { message, description }) => {
    api[type]({
      message: message,
      description: description,
    });
  };

  return (
    <NotificationContext.Provider value={{ notify }}>
      {contextHolder}
      {children}
    </NotificationContext.Provider>
  );
};

export default NotificationProvider;
export const useNotifier = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error("useNotifier must be used within a NotificationProvider");
  }
  const fn = context.notify;
  if (fn && typeof fn === "function") {
    fn.notify = fn;
  }
  return fn;
};
