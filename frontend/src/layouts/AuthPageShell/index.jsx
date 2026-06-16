import React from "react";
import { Card, Flex, Typography } from "antd";
import Logo from "@components/Logo";
import { AUTH_DARK, BRAND } from "@constants/buyer";

const { Text, Title } = Typography;

const cardStyles = {
  borderRadius: 20,
  background: "rgba(255,255,255,0.98)",
  boxShadow:
    "0 24px 48px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.1) inset",
};

export default function AuthPageShell({
  title,
  subtitle,
  titleLevel = 3,
  maxWidth = 380,
  bodyPadding = "32px 28px",
  footer = true,
  children,
}) {
  return (
    <Flex
      align="center"
      justify="center"
      style={{
        minHeight: "100vh",
        background: `radial-gradient(circle at 50% 0%, ${BRAND} 0%, ${AUTH_DARK} 100%)`,
        padding: 16,
      }}
    >
      <Card
        style={{ width: "100%", maxWidth, ...cardStyles }}
        styles={{ body: { padding: bodyPadding } }}
      >
        <Flex vertical align="center" style={{ marginBottom: 28 }}>
          <Logo size="large" />
          <Title
            level={titleLevel}
            style={{ marginTop: 12, marginBottom: 0, textAlign: "center" }}
          >
            {title}
          </Title>
          {subtitle && (
            <Text
              style={{
                color: "#888",
                fontSize: 13,
                marginTop: 4,
                textAlign: "center",
              }}
            >
              {subtitle}
            </Text>
          )}
        </Flex>

        {children}

        {footer && (
          <Flex justify="center" style={{ marginTop: 24 }}>
            <Text style={{ color: "#bbb", fontSize: 11 }}>
              Powered by <strong>Iravya</strong>
            </Text>
          </Flex>
        )}
      </Card>
    </Flex>
  );
}
