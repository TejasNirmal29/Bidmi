import React, { useState } from "react";
import { Button } from "antd";
import { DownloadOutlined, EyeOutlined } from "@ant-design/icons";
import { useNotifier } from "@components/NotificationProvider";
import { openAuthenticatedUpload } from "@utils/documents";

export default function AuthenticatedFileButton({
  fileUrl,
  fileName,
  download = false,
  children,
  icon,
  type = "link",
  size = "small",
  ...buttonProps
}) {
  const notify = useNotifier();
  const [loading, setLoading] = useState(false);

  const onClick = async (event) => {
    event.preventDefault();
    if (!fileUrl) return;
    setLoading(true);
    try {
      await openAuthenticatedUpload(fileUrl, {
        download,
        filename: fileName,
      });
    } catch (err) {
      notify("error", {
        message: download ? "Download failed" : "Could not open file",
        description: err?.message || "Try again, or sign in if your session ended.",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type={type}
      size={size}
      icon={
        icon ?? (download ? <DownloadOutlined /> : <EyeOutlined />)
      }
      loading={loading}
      disabled={!fileUrl}
      onClick={onClick}
      {...buttonProps}
    >
      {children ?? (download ? "Download" : "View")}
    </Button>
  );
}
