import React from "react";

export default function SvgIcon({
  icon,
  size = 16,
  color = "currentColor",
  style,
}) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: size,
        lineHeight: 1,
        color,
        ...style,
      }}
    >
      {icon}
    </span>
  );
}
