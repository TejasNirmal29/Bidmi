import React from "react";
import { useNavigate } from "react-router-dom";
import { Flex, Typography, Grid, Card } from "antd";

const { Text } = Typography;
const { useBreakpoint } = Grid;

const BRAND = "#701a40";
const GOLD = "#f5b041";

export function HomePageShell({ items }) {
  const screens = useBreakpoint();
  const navigate = useNavigate();

  const count = items?.length || 0;

  // Logic for columns
  const cols = screens.xl
    ? Math.min(count, 3)
    : screens.md
      ? Math.min(count, 2)
      : 1;

  return (
    <Flex
      vertical
      align="center"
      justify="center"
      className="full-height"
      style={{
        padding: screens.md ? "" : "40px",
        position: screens.md ? "" : "relative",
      }}
    >
      <div
        style={{
          display: "grid",
          width: "100%",
          maxWidth: screens.md ? 840 : 520,
          gridTemplateColumns: screens.md
            ? `repeat(${cols}, minmax(200px, 240px))`
            : "repeat(2, minmax(0, 1fr))",
          gap: screens.md ? 32 : 14,
          justifyContent: "center",
          alignContent: "center",
        }}
      >
        {items.map((item) => (
          <MenuCard
            key={item.key}
            item={item}
            onClick={() => navigate(item.path)}
          />
        ))}
      </div>

      <div
        style={{
          position: "absolute",
          bottom: screens.md ? 24 : 16,
          right: screens.md ? 24 : 16,
        }}
      >
        <Text style={{ fontSize: 11, color: "#bfbfbf" }}>
          Powered by{" "}
          <span style={{ fontWeight: 600, color: GOLD }}>Iravya</span>
        </Text>
      </div>
    </Flex>
  );
}

function MenuCard({ item, onClick }) {
  const screens = useBreakpoint();
  const iconSize = screens.md ? 60 : 52;

  return (
    <Card
      hoverable
      onClick={onClick}
      style={{
        borderRadius: 20,
        textAlign: "center",
        border: "none",
        background: "#fff",
        boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
        transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        height: "100%",
      }}
      styles={{
        body: {
          padding: screens.md ? "32px 24px" : "24px 16px",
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
            borderRadius: 14,
            background: item.color || BRAND,
            fontSize: screens.md ? 26 : 22,
            color: "#fff",
            flexShrink: 0,
            boxShadow: `0 8px 20px ${item.color || BRAND}44`,
          }}
        >
          {item.icon}
        </Flex>

        <Flex vertical gap={4} align="center">
          <Text
            strong
            style={{
              fontSize: 15,
              color: "#1a1a1a",
              display: "block",
              lineHeight: 1.2,
            }}
          >
            {item.label}
          </Text>
          {item.desc && (
            <Text style={{ fontSize: 12, color: "#888" }}>{item.desc}</Text>
          )}
        </Flex>
      </Flex>
    </Card>
  );
}
