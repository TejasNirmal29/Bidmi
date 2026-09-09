import React from "react";
import {
  Avatar,
  Badge,
  Button,
  Flex,
  Progress,
  Space,
  Tag,
  Typography,
  Upload,
} from "antd";
import {
  CameraOutlined,
  CheckCircleOutlined,
  GlobalOutlined,
  MailOutlined,
  PhoneOutlined,
  ShopOutlined,
  TagsOutlined,
} from "@ant-design/icons";
import StatusBadge from "@components/common/StatusBadge";
import { VENDOR_VERIFICATION_META } from "@contracts/vendor";
import { formatDateTime } from "@utils/buyer/format";
import AuthenticatedImage from "@components/common/AuthenticatedImage";
import useAuthenticatedObjectUrl from "@hooks/useAuthenticatedObjectUrl";

const { Title, Text, Link } = Typography;
const BRAND = "#701a40";

function Fact({ icon, children }) {
  if (!children) return null;
  return (
    <Flex align="center" gap={6} style={{ minWidth: 0 }}>
      <span style={{ color: BRAND, flexShrink: 0 }}>{icon}</span>
      <Text ellipsis style={{ maxWidth: 260 }}>
        {children}
      </Text>
    </Flex>
  );
}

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
  const logo = useAuthenticatedObjectUrl(profile?.logoUrl);
  const categories = (profile?.supplyCategories ?? []).filter(Boolean);
  const website = profile?.website?.trim();
  const websiteHref = website
    ? /^https?:\/\//i.test(website)
      ? website
      : `https://${website}`
    : null;

  return (
    <div className="vendor-profile-hero">
      <div className="vendor-profile-hero-banner">
        {profile?.bannerUrl ? (
          <AuthenticatedImage
            fileUrl={profile.bannerUrl}
            alt=""
            hideOnError
            aria-hidden
            className="vendor-profile-hero-banner-img"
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
          <button type="button" className="vendor-profile-hero-cover-btn">
            <CameraOutlined /> Cover
          </button>
        </Upload>
      </div>

      <div className="vendor-profile-hero-body">
        <Flex
          align="flex-end"
          justify="space-between"
          wrap="wrap"
          gap={16}
        >
          <Flex align="flex-end" gap={16} wrap="wrap" style={{ minWidth: 0, flex: 1 }}>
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
                    className="vendor-profile-hero-logo-btn"
                    aria-label="Upload logo"
                    disabled={logoUploading}
                  >
                    <CameraOutlined />
                  </button>
                </Upload>
              }
              offset={[-6, 78]}
            >
              <Avatar
                size={92}
                src={logo.status === "ready" ? logo.objectUrl : undefined}
                icon={<ShopOutlined />}
                className="vendor-profile-hero-avatar"
              />
            </Badge>

            <div style={{ paddingBottom: 2, minWidth: 0, flex: 1 }}>
              <Title level={3} style={{ margin: 0, color: BRAND }}>
                {profile?.tradingName ?? "Your company"}
              </Title>
              <Text type="secondary">
                {profile?.legalName || "Add your legal registered name"}
              </Text>
              <div style={{ marginTop: 10 }}>
                <Space wrap size={[8, 8]}>
                  {profile?.vendorCode ? (
                    <Tag style={{ margin: 0 }}>{profile.vendorCode}</Tag>
                  ) : null}
                  <StatusBadge status={profile?.status} />
                  <Tag
                    color={verification.color}
                    icon={<CheckCircleOutlined />}
                    style={{ margin: 0 }}
                  >
                    {verification.label}
                  </Tag>
                </Space>
              </div>
            </div>
          </Flex>

          <div className="vendor-profile-hero-completion">
            <Flex justify="space-between" align="center">
              <Text strong>Profile strength</Text>
              <Text style={{ color: BRAND, fontWeight: 700 }}>{completion}%</Text>
            </Flex>
            <Progress
              percent={completion}
              showInfo={false}
              strokeColor={completion >= 100 ? "#52c41a" : BRAND}
              trailColor="#f0f0f0"
              style={{ marginTop: 8, marginBottom: 6 }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Updated {formatDateTime(profile?.updatedAt)}
            </Text>
            {profile?.logoUrl && onRemoveLogo ? (
              <div style={{ marginTop: 6 }}>
                <Button
                  type="link"
                  size="small"
                  onClick={onRemoveLogo}
                  disabled={logoUploading}
                  style={{ padding: 0, height: "auto" }}
                >
                  Remove logo
                </Button>
              </div>
            ) : null}
          </div>
        </Flex>

        <div className="vendor-profile-hero-facts">
          <Fact icon={<PhoneOutlined />}>{profile?.primaryPhone}</Fact>
          <Fact icon={<MailOutlined />}>
            {profile?.corporateEmail || profile?.primaryEmail}
          </Fact>
          <Fact icon={<GlobalOutlined />}>
            {websiteHref ? (
              <Link href={websiteHref} target="_blank" rel="noopener noreferrer">
                {website}
              </Link>
            ) : null}
          </Fact>
          <Fact icon={<TagsOutlined />}>
            {categories.length ? categories.join(" · ") : null}
          </Fact>
        </div>
      </div>
    </div>
  );
}
