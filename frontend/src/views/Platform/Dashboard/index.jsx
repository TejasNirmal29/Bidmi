import { Row, Col, Card, Table, Tag, Spin } from "antd";
import {
  BankOutlined,
  CloudOutlined,
  TeamOutlined,
  PauseCircleOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import Constants from "@constants";
import { useGetPlatformDashboardQuery } from "@redux/api/platformApi";

const STATUS_COLORS = {
  ACTIVE: "green",
  SUSPENDED: "red",
  TRIAL: "blue",
};

const PRIMARY = "#701a40";

function StatCard({ title, value, icon, color = PRIMARY }) {
  return (
    <Card style={{ borderRadius: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 12,
            background: `${color}18`,
            color,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 22,
          }}
        >
          {icon}
        </div>
        <div>
          <div style={{ fontSize: 12, color: "#64748b" }}>{title}</div>
          <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2 }}>
            {value ?? "—"}
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function PlatformDashboard() {
  const navigate = useNavigate();
  const { data, isLoading } = useGetPlatformDashboardQuery();
  const payload = data ?? {};
  const stats = payload?.stats ?? {};
  const recent = payload?.recentOrganizations ?? [];

  return (
    <AppLayout>
      <PageShell
        title="Platform Overview"
        subtitle="SaaS administration"
        backPath={Constants.Paths.PLATFORM_HOME}
      >
        {isLoading ? (
          <Spin />
        ) : (
          <>
            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col xs={24} sm={12} lg={6}>
                <StatCard
                  title="Organizations"
                  value={stats.organizations}
                  icon={<BankOutlined />}
                />
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <StatCard
                  title="Active"
                  value={stats.activeOrganizations}
                  icon={<CloudOutlined />}
                  color="#f5b041"
                />
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <StatCard
                  title="Suspended"
                  value={stats.suspendedOrganizations}
                  icon={<PauseCircleOutlined />}
                  color="#ef4444"
                />
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <StatCard
                  title="Total Users"
                  value={stats.totalUsers}
                  icon={<TeamOutlined />}
                  color="#10b981"
                />
              </Col>
            </Row>

            <Card
              title="Recent Organizations"
              style={{ borderRadius: 12 }}
              extra={
                <a onClick={() => navigate(Constants.Paths.PLATFORM_COMPANIES)}>
                  View all
                </a>
              }
            >
              <Table
                rowKey="id"
                pagination={false}
                dataSource={recent}
                columns={[
                  { title: "Name", dataIndex: "name" },
                  { title: "Slug", dataIndex: "slug" },
                  {
                    title: "Plan",
                    render: (_, row) => row.plan?.name ?? "—",
                  },
                  { title: "Users", dataIndex: "users" },
                  {
                    title: "Status",
                    dataIndex: "status",
                    render: (s) => (
                      <Tag color={STATUS_COLORS[s] ?? "default"}>{s}</Tag>
                    ),
                  },
                ]}
              />
            </Card>
          </>
        )}
      </PageShell>
    </AppLayout>
  );
}
