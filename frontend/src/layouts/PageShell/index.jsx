import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Breadcrumb, Flex, Typography, Button, Grid } from "antd";
import { ArrowLeftOutlined } from "@ant-design/icons";

const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

export default function PageShell({
  title,
  subtitle,
  backPath,
  backIcon,
  backLabel = "Go back",
  roleTag,
  compact = false,
  breadcrumbs = [],
  extra,
  children,
}) {
  const navigate = useNavigate();
  const screens = useBreakpoint();

  const breadcrumbItems = breadcrumbs.map((item, index) => ({
    key: item.key ?? item.path ?? item.label ?? index,
    title: item.path ? <Link to={item.path}>{item.label}</Link> : item.label,
  }));

  return (
    <Flex
      vertical
      className="full-height-with-header"
      style={{ background: "var(--background)" }}
    >
      {/* Page Header Section */}
      <Flex
        vertical
        style={{
          background: "#ffffff",
          padding: compact
            ? screens.md ? "16px 24px" : "12px 16px"
            : screens.md ? "24px 40px" : "16px 20px",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        {breadcrumbItems.length > 0 && (
          <Breadcrumb items={breadcrumbItems} style={{ marginBottom: 8 }} />
        )}
        <Flex align="center" gap={16} wrap="wrap">
          {/* --- Back Button --- */}
          {backPath && (
            <Button
              type="text"
              shape="circle"
              aria-label={backLabel}
              title={backLabel}
              icon={backIcon ?? <ArrowLeftOutlined style={{ color: "var(--primary)" }} />}
              onClick={() => navigate(backPath)}
              style={{
                background: "#f5f5f5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            />
          )}

          <Flex vertical style={{ flex: 1, minWidth: 180 }}>
            {roleTag && (
              <Flex align="center" gap={6} style={{ marginBottom: 3 }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--gold)", flexShrink: 0 }} />
                <Text style={{ fontSize: 10, fontWeight: 700, color: "#999", letterSpacing: 1.5, textTransform: "uppercase" }}>
                  {roleTag}
                </Text>
              </Flex>
            )}

            <Title
              level={screens.md ? 3 : 4}
              style={{
                color: "var(--primary)",
                margin: 0,
                fontWeight: 700,
                letterSpacing: "-0.5px",
              }}
            >
              {title}
            </Title>

            {subtitle && (
              <Text
                style={{
                  color: "#666",
                  marginTop: 2,
                }}
              >
                {subtitle}
              </Text>
            )}
          </Flex>
          {extra ? <div style={{ marginLeft: "auto" }}>{extra}</div> : null}
        </Flex>
      </Flex>

      <Flex
        vertical
        style={{
          flex: 1,
          padding: compact
            ? screens.md ? "20px 24px" : "16px"
            : screens.md ? "32px 40px" : "20px 16px",
          width: "100%",
          maxWidth: "var(--max-width)",
          margin: "0 auto",
          minWidth: 0,
          overflowX: "hidden",
        }}
      >
        {children}
      </Flex>
    </Flex>
  );
}
