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
      className={`page-shell full-height-with-header${compact ? " page-shell--compact" : ""}`}
    >
      <div className="page-shell__header-wrap">
        <div className="page-shell__header">
          {breadcrumbItems.length > 0 && (
            <Breadcrumb items={breadcrumbItems} className="page-shell__breadcrumbs" />
          )}
          <Flex
            align="center"
            gap={12}
            wrap="wrap"
            className={`page-shell__heading-row${backPath ? " page-shell__heading-row--with-back" : ""}`}
          >
            {backPath && (
              <Button
                type="text"
                shape="circle"
                className="page-shell__back"
                aria-label={backLabel}
                title={backLabel}
                icon={backIcon ?? <ArrowLeftOutlined style={{ color: "#4a1029", fontSize: 15 }} />}
                style={{
                  background: "#f5b841",
                  border: "none",
                  width: 36,
                  height: 36,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 2px 6px rgba(245, 184, 65, 0.35)",
                }}
                onClick={() => navigate(backPath)}
              />
            )}

            <Flex vertical className="page-shell__title-block">
              {roleTag && (
                <Flex align="center" gap={6} className="page-shell__role">
                  <span className="page-shell__role-dot" />
                  <Text>{roleTag}</Text>
                </Flex>
              )}

              <Title level={screens.md ? 3 : 4} className="page-shell__title">
                {title}
              </Title>

              {subtitle && <Text className="page-shell__subtitle">{subtitle}</Text>}
            </Flex>
            {extra ? <div className="page-shell__actions">{extra}</div> : null}
          </Flex>
        </div>
      </div>

      <Flex
        vertical
        className="page-shell__content"
      >
        {children}
      </Flex>
    </Flex>
  );
}
