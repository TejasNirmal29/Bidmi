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
  const logoUrl = variant === "icon" ? "/logo-mark.svg" : LOGO_MAIN;

  if (variant === "icon") {
    const markSize = size === "large" ? 56 : 44;

    return (
      <Flex
        align="center"
        justify="center"
        onClick={onClick}
        style={{
          width: markSize,
          height: markSize,
          cursor: onClick ? "pointer" : "default",
          backgroundColor: "transparent",
          boxSizing: "border-box",
          flexShrink: 0,
        }}
      >
        <img
          src={logoUrl}
          alt="Iravya symbol"
          loading="lazy"
          style={{
            height: markSize,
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
