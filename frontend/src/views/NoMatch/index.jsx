import React, { useEffect, useState } from "react";
import { Result, Button, Typography, Space } from "antd";
import { useNavigate } from "react-router-dom";
import { HomeOutlined } from "@ant-design/icons";

const { Text } = Typography;

export default function NoMatch() {
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(5);

  // 1. Fixed Timer Logic: Run the interval once on mount
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          navigate("/");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [navigate]);

  return (
    <div
      style={{
        height: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--ant-color-bg-container)", // Uses AntD token theme variables instead of hardcoded hex
      }}
    >
      <Result
        status="404"
        title="404"
        subTitle="Sorry, the page you visited does not exist."
        extra={
          // 2. Used Ant Design's Space component for clean structural spacing
          <Space orientation="vertical" size="middle" align="center">
            <Button
              type="primary"
              size="large"
              icon={<HomeOutlined />}
              onClick={() => navigate("/")}
              style={{
                // 3. Stopped overriding borders/heights manually to respect AntD theme design
                display: "flex",
                alignItems: "center",
                padding: "0 24px",
              }}
            >
              Back to Dashboard
            </Button>

            <Text type="secondary" style={{ fontSize: "14px" }}>
              Redirecting you home in{" "}
              <Text
                strong
                type="danger"
                style={{
                  minWidth: "15px",
                  display: "inline-block",
                  textAlign: "center",
                }}
              >
                {countdown}
              </Text>{" "}
              seconds...
            </Text>
          </Space>
        }
      />
    </div>
  );
}
