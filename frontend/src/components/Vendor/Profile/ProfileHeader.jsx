import React from "react";
import { Avatar, Badge, Flex, Progress, Space, Tag, Typography, Upload } from "antd";
import {
  CameraOutlined,
  CheckCircleOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import StatusBadge from "@components/common/StatusBadge";
import { VENDOR_VERIFICATION_META } from "@contracts/vendor";
import { formatDateTime } from "@utils/buyer/format";
import { resolveUploadUrl } from "@utils/documents";

const { Title, Text } = Typography;

export default function ProfileHeader({
  profile,
  onLogoUpload,
  onBannerUpload,
  onRemoveLogo,
  logoUploading,
}) {
  const verification =
    VENDOR_VERIFICATION_META[profile?.verificationStatus] ??
    VENDOR_VERIFICATION_META.UNVERIFIED;
  const completion = profile?.profileCompletion?.percentage ?? 0;
  const logoSrc = resolveUploadUrl(profile?.logoUrl);
  const bannerSrc = resolveUploadUrl(profile?.bannerUrl);
  const bannerFallback =
    "linear-gradient(135deg, #7a003c 0%, #4f0468 50%, #1e1b4b 100%)";

  return (
    <div
      style={{
        borderRadius: 16,
        overflow: "hidden",
        background: "#fff",
        border: "1px solid #eef0f3",
        marginBottom: 24,
        maxWidth: "100%",
      }}
    >
      <div
        style={{
          height: 140,
          position: "relative",
          overflow: "hidden",
          background: bannerFallback,
        }}
      >
        {bannerSrc ? (
          <img
            src={bannerSrc}
            alt=""
            aria-hidden
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
            }}
          />
        ) : null}
        <Upload
          showUploadList={false}
          accept="image/*"
          beforeUpload={(file) => {
            onBannerUpload?.(file);
            return false;
          }}
        >
          <button
            type="button"
            style={{
              position: "absolute",
              right: 16,
              top: 16,
              zIndex: 1,
              border: "1px solid rgba(255,255,255,0.4)",
              background: "rgba(0,0,0,0.35)",
              color: "#fff",
              borderRadius: 8,
              padding: "6px 12px",
              cursor: "pointer",
            }}
          >
            <CameraOutlined /> Cover image
          </button>
        </Upload>
      </div>

      <Flex
        align="flex-end"
        justify="space-between"
        wrap="wrap"
        gap={16}
        style={{ padding: "0 24px 24px", marginTop: -40 }}
      >
        <Flex align="flex-end" gap={16} wrap="wrap">
          <Badge
            count={
              <Upload
                showUploadList={false}
                accept="image/*"
                beforeUpload={(file) => {
                  onLogoUpload?.(file);
                  return false;
                }}
              >
                <button
                  type="button"
                  style={{
                    border: "none",
                    background: "#7a003c",
                    color: "#fff",
                    borderRadius: "50%",
                    width: 28,
                    height: 28,
                    cursor: "pointer",
                  }}
                  aria-label="Upload logo"
                >
                  <CameraOutlined />
                </button>
              </Upload>
            }
            offset={[-8, 72]}
          >
            <Avatar
              size={96}
              src={logoSrc}
              icon={<ShopOutlined />}
              style={{
                border: "4px solid #fff",
                background: "#f3e8ff",
                color: "#7a003c",
              }}
            />
          </Badge>
          <div style={{ paddingBottom: 4, minWidth: 0, flex: 1 }}>
            <Title level={3} style={{ margin: 0 }}>
              {profile?.tradingName ?? "Your company"}
            </Title>
            <Text type="secondary">
              {profile?.legalName || profile?.vendorCode}
            </Text>
            <div style={{ marginTop: 8 }}>
              <Space wrap size={8}>
                <Tag>{profile?.vendorCode}</Tag>
                <StatusBadge status={profile?.status} />
                <Tag color={verification.color} icon={<CheckCircleOutlined />}>
                  {verification.label}
                </Tag>
              </Space>
            </div>
          </div>
        </Flex>

        <div style={{ minWidth: 220, maxWidth: "100%", paddingBottom: 4 }}>
          <Flex justify="space-between" align="center">
            <Text strong>Profile completion</Text>
            <Text type="secondary">{completion}%</Text>
          </Flex>
          <Progress
            percent={completion}
            showInfo={false}
            strokeColor="#7a003c"
            style={{ marginTop: 8 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            Last updated {formatDateTime(profile?.updatedAt)}
          </Text>
          {profile?.logoUrl && onRemoveLogo ? (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                onClick={onRemoveLogo}
                disabled={logoUploading}
                style={{
                  border: "none",
                  background: "none",
                  color: "#64748b",
                  cursor: "pointer",
                  padding: 0,
                  fontSize: 12,
                }}
              >
                Remove logo
              </button>
            </div>
          ) : null}
        </div>
      </Flex>
    </div>
  );
}
