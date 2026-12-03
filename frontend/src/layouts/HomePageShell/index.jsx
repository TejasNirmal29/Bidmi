import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Flex, Typography, Grid, Card, Input } from "antd";
import { QuestionCircleOutlined, SearchOutlined } from "@ant-design/icons";

const { Text } = Typography;
const { useBreakpoint } = Grid;

const BRAND = "#701a40";
const GOLD = "#f5b041";

function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

function getSearchableItemText(item) {
  if (!item || typeof item !== "object") return "";
  const fields = [item.label, item.title, item.desc, item.key, item.path, item.keywords, item.aliases];
  const nested = [item.children, item.items, item.subItems, item.routes, item.pages]
    .flatMap((entries) => Array.isArray(entries) ? entries.map(getSearchableItemText) : []);
  return [...fields, ...nested].flat(Infinity).filter(Boolean).join(" ");
}

export function HomePageShell({ items, helpPath, onItemClick, children }) {
  const screens = useBreakpoint();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");

  const visibleHomeItems = useMemo(
    () => (items ?? []).filter((item) => item?.key !== "settings" && item?.key !== "company-profile" && item?.key !== "profile" && !String(item?.path ?? "").endsWith("/settings")),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = normalizeSearchText(search).trim();
    if (!query) return visibleHomeItems;
    const terms = query.split(/\s+/).filter(Boolean);
    const matches = (item) => {
      const text = normalizeSearchText(getSearchableItemText(item));
      const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return terms.every((term) => text.includes(term) || words.some((word) => word.startsWith(term)));
    };

    return visibleHomeItems.flatMap((item) => {
      const matchingPages = (item.pages ?? []).filter(matches);
      if (matchingPages.length) {
        return matchingPages.map((page) => ({
          ...page,
          key: `page:${item.key}:${page.key}`,
          icon: item.icon,
          color: item.color,
          searchParent: item.label,
        }));
      }
      return matches(item) ? [item] : [];
    });
  }, [visibleHomeItems, search]);

  const count = visibleHomeItems.length;

  // Logic for columns
  const cols = Math.max(
    1,
    screens.xl ? Math.min(count, 3) : screens.md ? Math.min(count, 2) : 1,
  );

  const footerInset = screens.md ? 24 : 16;
  const tileGridWidth = screens.md
    ? cols * 210 + Math.max(0, cols - 1) * 32
    : "100%";
  const searchWidth = screens.md ? tileGridWidth + 24 : "100%";

  return (
    <Flex
      vertical
      align="center"
      justify="flex-start"
      className="full-height home-page-shell"
      style={{
        paddingTop: screens.md ? 64 : 36,
        paddingRight: screens.md ? 24 : 16,
        paddingBottom: 72,
        paddingLeft: screens.md ? 24 : 16,
        position: "relative",
      }}
    >
      <Input
        className="home-module-search"
        aria-label="Search modules"
        placeholder="Search modules, pages, or actions"
        prefix={<SearchOutlined style={{ color: "rgba(255,255,255,0.75)" }} />}
        allowClear
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        style={{
          width: "100%",
          maxWidth: searchWidth,
          marginBottom: 24,
        }}
      />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          width: "100%",
          maxWidth: screens.md ? (filteredItems.length === 4 ? 460 : 700) : 420,
          gap: screens.md ? 32 : 14,
          justifyContent: "center",
          alignItems: "stretch",
        }}
      >
        {filteredItems.length > 0 ? filteredItems.map((item) => (
          <div
            key={item.key}
            style={{
              width: screens.md ? 210 : "calc(50% - 7px)",
              minWidth: screens.md ? 210 : 140,
            }}
          >
            <MenuCard
              item={item}
              onClick={() => (onItemClick && !item.searchParent ? onItemClick(item) : navigate(item.path))}
            />
          </div>
        )) : (
          <Text style={{ width: "100%", color: "rgba(255,255,255,0.8)", textAlign: "center" }}>
            No matching modules or pages found
          </Text>
        )}
      </div>
      {children}

      <Flex
        align="center"
        justify="space-between"
        style={{
          position: "absolute",
          left: footerInset,
          right: footerInset,
          bottom: footerInset,
        }}
      >
        {helpPath ? (
          <Button
            type="text"
            className="home-help-btn"
            icon={<QuestionCircleOutlined />}
            onClick={() => navigate(helpPath)}
            style={{
              color: "#ffffff",
              fontWeight: 600,
              paddingInline: 14,
              height: 36,
              borderRadius: 12,
              background: "transparent",
              border: "1px solid rgba(255,255,255,0.24)",
            }}
          >
            Help & Guidelines
          </Button>
        ) : (
          <span />
        )}
      </Flex>
    </Flex>
  );
}

function MenuCard({ item, onClick }) {
  const screens = useBreakpoint();
  const iconSize = screens.md ? 48 : 44;

  return (
    <Card
      hoverable
      onClick={onClick}
      style={{
        borderRadius: 20,
        textAlign: "center",
        border: "1px solid rgba(255,255,255,0.16)",
        background: "rgba(255,255,255,0.10)",
        boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
        transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        height: "100%",
      }}
      styles={{
        body: {
          padding: screens.md ? "28px 22px" : "22px 14px",
          height: "100%",
          boxSizing: "border-box",
        },
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "translateY(-6px)";
        e.currentTarget.style.boxShadow = "0 15px 35px rgba(0,0,0,0.25)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "translateY(0)";
        e.currentTarget.style.boxShadow = "0 10px 30px rgba(0,0,0,0.15)";
      }}
    >
      <Flex
        vertical
        align="center"
        justify="center"
        gap={16}
        style={{ height: "100%" }}
      >
        <Flex
          align="center"
          justify="center"
          style={{
            width: iconSize,
            height: iconSize,
            borderRadius: 13,
            background: item.color || BRAND,
            fontSize: screens.md ? 20 : 18,
            color: "#fff",
            flexShrink: 0,
            boxShadow: `0 8px 20px ${item.color || BRAND}44`,
          }}
        >
          {item.icon}
        </Flex>

        <Flex vertical align="center" justify="center" gap={4}>
          {item.searchParent && (
            <Text style={{ color: "rgba(255,255,255,0.68)", fontSize: 11, lineHeight: 1.1 }}>
              {item.searchParent}
            </Text>
          )}
          <Text
            strong
            style={{
              color: "#fff",
              display: "block",
              lineHeight: 1.2,
              textShadow: "0 2px 4px rgba(0,0,0,0.3)",
            }}
          >
            {item.label}
          </Text>
        </Flex>
      </Flex>
    </Card>
  );
}
