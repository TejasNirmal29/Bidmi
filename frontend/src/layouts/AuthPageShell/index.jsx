import React from "react";
import { Card, Flex, Typography } from "antd";
import Logo from "@components/Logo";
import { AUTH_DARK, BRAND } from "@constants/buyer";

const { Text, Title } = Typography;

export default function AuthPageShell({
  title,
  subtitle,
  badge,
  titleLevel = 4,
  maxWidth = 340,
  bodyPadding = "22px 20px 18px",
  footer = true,
  children,
}) {
  return (
    <Flex
      align="center"
      justify="center"
      className="app-typography auth-shell"
      style={{
        minHeight: "100vh",
        minHeight: "100dvh",
        background: `
          radial-gradient(ellipse 80% 50% at 50% -10%, ${BRAND}cc 0%, transparent 55%),
          linear-gradient(165deg, ${AUTH_DARK} 0%, #1a0610 100%)
        `,
        padding: "20px 14px",
      }}
    >
      <Card
        className="auth-shell__card"
        style={{
          width: "100%",
          maxWidth,
          borderRadius: 14,
          background: "#fff",
          border: "none",
          boxShadow:
            "0 18px 40px rgba(0,0,0,0.28), 0 0 0 1px rgba(255,255,255,0.08)",
          overflow: "hidden",
        }}
        styles={{ body: { padding: bodyPadding } }}
      >
        <div
          aria-hidden
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 3,
            background: `linear-gradient(90deg, ${BRAND}, #a83468)`,
          }}
        />

        <Flex vertical align="center" style={{ marginBottom: 16 }}>
          <Logo size="compact" />
          {badge ? (
            <Text className="auth-shell__badge">{badge}</Text>
          ) : null}
          <Title
            level={titleLevel}
            style={{
              marginTop: badge ? 8 : 10,
              marginBottom: 0,
              textAlign: "center",
              fontSize: 18,
              fontWeight: 650,
              letterSpacing: "-0.01em",
              lineHeight: 1.3,
            }}
          >
            {title}
          </Title>
          {subtitle ? (
            <Text
              style={{
                color: "#6b7280",
                marginTop: 4,
                textAlign: "center",
                fontSize: 13,
                lineHeight: 1.4,
                maxWidth: 280,
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </Flex>

        <div className="auth-form">{children}</div>

        {footer ? (
          <Flex justify="center" style={{ marginTop: 16 }}>
            <Text style={{ color: "#c4c4c4", fontSize: 11 }}>
              Powered by <strong style={{ color: "#9ca3af" }}>Iravya</strong>
            </Text>
          </Flex>
        ) : null}
      </Card>
    </Flex>
  );
}
