import React, { useMemo } from "react";
import { Card, Col, Row } from "antd";
import { Spin } from "antd";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import EmptyState from "@components/Buyer/EmptyState";
import { BUYER_ROUTES, RFQ_STATUS } from "@constants/buyer";
import { useListRfqsQuery } from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";

const CHART_COLORS = ["#701a40", "#2563eb", "#10b981", "#f97316", "#7c3aed", "#64748b"];

function ChartCard({ title, children, height = 280 }) {
  return (
    <Card title={title} size="small" style={{ borderRadius: 12, height: "100%" }}>
      <div style={{ width: "100%", height }}>{children}</div>
    </Card>
  );
}

export default function Reports() {
  const { skipQuery } = useBuyerAuth();

  const { data, isLoading, error, refetch } = useListRfqsQuery(
    { page: 1, limit: 100 },
    { skip: skipQuery },
  );

  const rfqs = data?.data ?? [];

  const statusData = useMemo(() => {
    const buckets = {};
    rfqs.forEach((rfq) => {
      buckets[rfq.status] = (buckets[rfq.status] ?? 0) + 1;
    });
    return Object.entries(buckets).map(([name, value]) => ({
      name: RFQ_STATUS[name]?.label ?? name,
      value,
    }));
  }, [rfqs]);

  const categoryData = useMemo(() => {
    const buckets = {};
    rfqs.forEach((rfq) => {
      buckets[rfq.category] = (buckets[rfq.category] ?? 0) + 1;
    });
    return Object.entries(buckets)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [rfqs]);

  const quoteData = useMemo(
    () =>
      rfqs
        .map((rfq) => ({
          name: rfq.rfqCode,
          quotes: rfq.quotationCount ?? 0,
          vendors: rfq.invitedVendorCount ?? 0,
        }))
        .slice(0, 10),
    [rfqs],
  );


  return (
    <AppLayout>
      <PageShell
        title="Reports"
        subtitle="Procurement analytics from your RFQ portfolio"
        backPath={BUYER_ROUTES.home}
       
      >
        {error ? (
          <EmptyState
            description="Failed to load report data"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <Spin spinning={isLoading}>
          

            <Row gutter={[16, 16]}>
              <Col xs={24} lg={12}>
                <ChartCard title="RFQs by Status">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={statusData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={60}
                        outerRadius={100}
                        paddingAngle={3}
                      >
                        {statusData.map((entry, index) => (
                          <Cell
                            key={entry.name}
                            fill={CHART_COLORS[index % CHART_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </ChartCard>
              </Col>

              <Col xs={24} lg={12}>
                <ChartCard title="RFQs by Category">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" hide={categoryData.length > 6} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="value" fill="#701a40" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </Col>

              <Col span={24}>
                <ChartCard title="Quotes vs Invited Vendors" height={320}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={quoteData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="quotes" fill="#2563eb" name="Quotations" />
                      <Bar dataKey="vendors" fill="#10b981" name="Invited Vendors" />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </Col>
            </Row>

            {!isLoading && rfqs.length === 0 && (
              <EmptyState description="No RFQ data available for reports yet" />
            )}
          </Spin>
        )}
      </PageShell>
    </AppLayout>
  );
}
