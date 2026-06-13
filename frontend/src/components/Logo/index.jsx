import React from "react";
import { Flex } from "antd";
import Constant from "@constants";

const { LOGO_MAIN } = Constant;

export default function Logo({
  size = "medium",
  isDark = false,
  variant = "full",
  onClick,
}) {
  const sizeConfig = {
    small: { height: "50px" },
    medium: { height: "50px" },
    large: { height: "70px" },
  };

  const config = sizeConfig[size] || sizeConfig.medium;
  const logoUrl = LOGO_MAIN;

  if (variant === "icon") {
    return (
      <Flex
        align="center"
        justify="center"
        onClick={onClick}
        style={{
          cursor: onClick ? "pointer" : "default",
          backgroundColor: isDark ? "#1a1a1a" : "#ffffff",
          borderRadius: "8px",
          padding: "8px 12px",
        }}
      >
        <img
          src={logoUrl}
          alt="Iravya Logo"
          loading="lazy"
          style={{
            height: config.height,
            width: "auto",
            display: "block",
            objectFit: "contain",
          }}
        />
      </Flex>
    );
  }

  return (
    <Flex
      align="center"
      justify="flex-start"
      gap={8}
      onClick={onClick}
      style={{
        cursor: onClick ? "pointer" : "default",
        padding: "2px 14px",
        lineHeight: 0,
      }}
    >
      <img
        src={logoUrl}
        alt="Iravya Logo"
        loading="lazy"
        style={{
          height: config.height,
          width: "auto",
          display: "block",
          objectFit: "contain",
          maxWidth: "100%",
        }}
      />
    </Flex>
  );
}