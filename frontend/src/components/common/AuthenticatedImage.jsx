import React from "react";
import { PictureOutlined } from "@ant-design/icons";
import useAuthenticatedObjectUrl from "@hooks/useAuthenticatedObjectUrl";

function DefaultPlaceholder({ alt, style, className }) {
  return (
    <div
      role="img"
      aria-label={alt || "Image unavailable"}
      className={className}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#f5f5f5",
        color: "#94a3b8",
        borderRadius: 8,
        minHeight: 64,
        ...style,
      }}
    >
      <PictureOutlined style={{ fontSize: 22 }} aria-hidden />
    </div>
  );
}

/**
 * Render a protected /uploads image via an authenticated blob URL.
 * On 401/404 (or any fetch failure) shows a placeholder instead of a broken icon.
 */
export default function AuthenticatedImage({
  fileUrl,
  alt = "",
  style,
  className,
  fallback,
  hideOnError = false,
  ...imgProps
}) {
  const { objectUrl, status } = useAuthenticatedObjectUrl(fileUrl);

  if (!fileUrl) return null;

  if (status === "ready" && objectUrl) {
    return (
      <img
        src={objectUrl}
        alt={alt}
        style={style}
        className={className}
        {...imgProps}
      />
    );
  }

  if (hideOnError) return null;

  return (
    fallback ?? (
      <DefaultPlaceholder alt={alt} style={style} className={className} />
    )
  );
}
