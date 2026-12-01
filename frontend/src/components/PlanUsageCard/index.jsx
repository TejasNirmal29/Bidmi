import {
  Card,
  Col,
  Descriptions,
  Button,
  Flex,
  Progress,
  Row,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  CloseCircleOutlined,
  CloudServerOutlined,
  CustomerServiceOutlined,
  TeamOutlined,
  UserOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import { useGetOrgPlanUsageQuery } from "@redux/api/orgPlanApi";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import { useNavigate } from "react-router-dom";
import {
  CUSTOMER_PLAN_FEATURE_DEFS,
  formatStorageFromMb,
  formatSupportTier,
} from "@config/planFeatures";

const { Text, Title, Paragraph } = Typography;
const BRAND = "#701a40";

function usagePct(used, limit) {
  if (limit == null) return null;
  if (limit <= 0) return 100;
  return Math.min(100, Math.round((used / limit) * 100));
}

function featureSessionKey(defKey) {
  return defKey.replace(/^feature/, "").replace(/^[A-Z]/, (c) => c.toLowerCase());
}

function QuotaCard({ icon, label, used, limit, unit = "" }) {
  const pct = usagePct(used ?? 0, limit);
  const unlimited = limit == null;
  const limitLabel = unlimited ? "Unlimited" : `${limit}${unit}`;
  const tone =
    pct == null ? BRAND : pct >= 90 ? "#dc2626" : pct >= 75 ? "#d97706" : BRAND;

  return (
    <Card
      size="small"
      style={{
        borderRadius: 14,
        height: "100%",
        border: "1px solid #f0f0f0",
      }}
      styles={{ body: { padding: 16 } }}
    >
      <Flex align="flex-start" gap={12}>
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 10,
            background: `${BRAND}12`,
            color: BRAND,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 18,
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {label}
          </Text>
          <div style={{ marginTop: 2 }}>
            <Text strong style={{ fontSize: 20, color: BRAND }}>
              {used ?? 0}
              {unit}
            </Text>
            <Text type="secondary" style={{ marginLeft: 6, fontSize: 13 }}>
              / {limitLabel}
            </Text>
          </div>
          {pct != null ? (
            <Progress
              percent={pct}
              size="small"
              showInfo={false}
              strokeColor={tone}
              style={{ marginTop: 8, marginBottom: 0 }}
            />
          ) : (
            <Tag color="green" style={{ marginTop: 8 }}>
              Unlimited
            </Tag>
          )}
        </div>
      </Flex>
    </Card>
  );
}

function FeatureGroup({ title, items }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <Text
        type="secondary"
        style={{
          fontSize: 11,
          letterSpacing: 0.6,
          textTransform: "uppercase",
          fontWeight: 600,
        }}
      >
        {title}
      </Text>
      <Row gutter={[8, 8]} style={{ marginTop: 8 }}>
        {items.map((item) => (
          <Col xs={24} sm={12} lg={8} key={item.key}>
            <Flex
              align="center"
              gap={8}
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                background: item.enabled ? "#f6ffed" : "#fafafa",
                border: `1px solid ${item.enabled ? "#b7eb8f" : "#f0f0f0"}`,
              }}
            >
              {item.enabled ? (
                <CheckCircleFilled style={{ color: "#52c41a", fontSize: 16 }} />
              ) : (
                <CloseCircleOutlined style={{ color: "#bfbfbf", fontSize: 16 }} />
              )}
              <Text
                style={{
                  color: item.enabled ? "#135200" : "#8c8c8c",
                  fontSize: 13,
                }}
              >
                {item.label}
              </Text>
            </Flex>
          </Col>
        ))}
      </Row>
    </div>
  );
}

/** Org plan quotas, limits, and included features. */
export default function PlanUsageCard() {
  const navigate = useNavigate();
  const { data, isFetching } = useGetOrgPlanUsageQuery();
  const {
    data: iravyaSubscription,
    isFetching: isIravyaSubscriptionFetching,
    isError: isIravyaSubscriptionError,
  } = useGetIravyaSubscriptionSummaryQuery();
  const snapshot = data;
  if (!snapshot && !isFetching) return null;

  const plan = snapshot?.plan ?? {};
  const usage = snapshot?.usage ?? {};
  const limits = plan?.limits ?? plan;
  const features = plan?.features ?? {};

  const featureGroups = CUSTOMER_PLAN_FEATURE_DEFS.reduce((acc, def) => {
    const group = def.group || "Other";
    if (!acc[group]) acc[group] = [];
    acc[group].push({
      key: def.key,
      label: def.label,
      enabled: Boolean(features[featureSessionKey(def.key)]),
    });
    return acc;
  }, {});

  const enabledCount = Object.values(featureGroups)
    .flat()
    .filter((f) => f.enabled).length;

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        loading={isFetching}
        style={{ borderRadius: 14 }}
        styles={{ body: { padding: 20 } }}
      >
        <Flex justify="space-between" align="flex-start" gap={16} wrap="wrap">
          <div>
            <Space wrap size={8} style={{ marginBottom: 6 }}>
              <Title level={4} style={{ margin: 0, color: BRAND }}>
                {plan.name || plan.code || "Current plan"}
              </Title>
              {plan.code ? <Tag color="blue">{plan.code}</Tag> : null}
            </Space>
            {plan.description ? (
              <Paragraph
                type="secondary"
                style={{ marginBottom: 8, maxWidth: 560 }}
              >
                {plan.description}
              </Paragraph>
            ) : (
              <Text type="secondary">
                Your subscription quotas and included product features.
              </Text>
            )}
          </div>
          <Space direction="vertical" align="end" size={4}>
            {plan.supportTier ? (
              <Tag
                icon={<CustomerServiceOutlined />}
                color="gold"
                style={{ margin: 0 }}
              >
                {formatSupportTier(plan.supportTier)}
              </Tag>
            ) : null}
            <Text type="secondary" style={{ fontSize: 12 }}>
              {enabledCount} of {CUSTOMER_PLAN_FEATURE_DEFS.length} features enabled
            </Text>
            {limits.storageMb != null ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {formatStorageFromMb(limits.storageMb)}
              </Text>
            ) : null}
          </Space>
        </Flex>
        <Button type="link" style={{ paddingInline: 0, marginTop: 8 }} onClick={() => navigate("/buyer/billing")}>
          View plans and billing
        </Button>
      </Card>

      <Card
        loading={isIravyaSubscriptionFetching}
        title="Iravya Procurement access"
        extra={(
          <Tag color={iravyaSubscription?.status === "ACTIVE" ? "green" : iravyaSubscription?.status === "SUSPENDED" || iravyaSubscription?.status === "EXPIRED" ? "red" : "default"}>
            {isIravyaSubscriptionError ? "Unavailable" : iravyaSubscription?.status === "ACTIVE" ? "Active" : iravyaSubscription?.status === "SUSPENDED" ? "Suspended" : iravyaSubscription?.status === "EXPIRED" ? "Expired" : "Not configured"}
          </Tag>
        )}
        style={{ borderRadius: 14 }}
      >
        {isIravyaSubscriptionError ? (
          <Text type="secondary">Procurement access details are unavailable. Contact your BID MI administrator if this continues.</Text>
        ) : iravyaSubscription?.status === "NOT_CONFIGURED" ? (
          <Text type="secondary">No legacy Procurement access is configured. Plan-based entitlement activation is not enabled yet.</Text>
        ) : (
          <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
            <Descriptions.Item label="Service tier">{iravyaSubscription?.tier ?? "—"}</Descriptions.Item>
            <Descriptions.Item label="Requests this month">
              {iravyaSubscription?.requestsUsedThisMonth ?? 0} / {iravyaSubscription?.monthlyRequestLimit ?? "Unlimited"}
            </Descriptions.Item>
            <Descriptions.Item label="Industry catalogs">
              {iravyaSubscription?.catalogIndustries?.join(", ") || "None configured"}
            </Descriptions.Item>
            <Descriptions.Item label="Default industry">{iravyaSubscription?.defaultIndustry ?? "—"}</Descriptions.Item>
          </Descriptions>
        )}
        <Button type="link" style={{ paddingInline: 0, marginTop: 8 }} onClick={() => navigate("/buyer/iravya-procurement")}>
          Open Iravya Procurement
        </Button>
      </Card>

      <Card
        loading={isFetching}
        title="Usage"
        style={{ borderRadius: 14 }}
      >
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} xl={6}>
            <QuotaCard
              icon={<ShopOutlined />}
              label="Vendors"
              used={usage?.vendors}
              limit={limits.maxVendors}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <QuotaCard
              icon={<CustomerServiceOutlined />}
              label="Published RFQs (Month)"
              used={usage?.monthlyBids}
              limit={limits.monthlyBidLimit}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <QuotaCard
              icon={<UserOutlined />}
              label="Super admins"
              used={usage?.superAdmins ?? usage?.admins}
              limit={limits.maxSuperAdmins}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <QuotaCard
              icon={<TeamOutlined />}
              label="Employees"
              used={usage?.employees}
              limit={limits.maxEmployees}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <QuotaCard
              icon={<CloudServerOutlined />}
              label="Storage"
              used={usage?.storageUsedMb}
              limit={limits.storageMb}
              unit=" MB"
            />
          </Col>
        </Row>
      </Card>

      <Card
        loading={isFetching}
        title="Included features"
        style={{ borderRadius: 14 }}
      >
        {Object.entries(featureGroups).map(([group, items]) => (
          <FeatureGroup key={group} title={group} items={items} />
        ))}
      </Card>
    </Space>
  );
}
