import React, { useMemo, useState } from "react";
import {
  Card,
  Col,
  Flex,
  Grid,
  Row,
  Segmented,
  Steps,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  LockOutlined,
  MinusOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";

const { Text, Paragraph, Title } = Typography;
const { useBreakpoint } = Grid;

const BRAND = "#701a40";

function StepList({ steps }) {
  return (
    <Flex vertical gap={16}>
      {steps.map((step, index) => (
        <Flex key={`${step.title}-${index}`} gap={12} align="flex-start">
          <Flex
            align="center"
            justify="center"
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: BRAND,
              color: "#fff",
              fontWeight: 700,
              fontSize: 13,
              flexShrink: 0,
              marginTop: 2,
            }}
          >
            {index + 1}
          </Flex>
          <Flex vertical style={{ minWidth: 0 }}>
            <Text strong style={{ color: "#1a1a1a" }}>
              {step.title}
            </Text>
            <Paragraph style={{ margin: "4px 0 0", color: "#4b5563" }}>
              {step.detail}
            </Paragraph>
          </Flex>
        </Flex>
      ))}
    </Flex>
  );
}

function FeaturePills({ items = [], tone = "available" }) {
  const available = tone === "available";
  return (
    <Flex wrap="wrap" gap={8}>
      {items.map((item) => (
        <Tag
          key={item}
          icon={available ? <CheckCircleFilled /> : <LockOutlined />}
          color={available ? "success" : "default"}
          style={{
            marginInlineEnd: 0,
            borderRadius: 12,
            padding: "4px 10px",
            fontSize: 13,
          }}
        >
          {item}
        </Tag>
      ))}
    </Flex>
  );
}

function FlowGuide({ flow }) {
  const screens = useBreakpoint();
  const steps = flow?.steps ?? [];
  const [activeKey, setActiveKey] = useState(steps[0]?.key);
  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.key === activeKey),
  );
  const active = steps[activeIndex] ?? steps[0];

  const matrixColumns = useMemo(
    () => [
      {
        title: "Feature",
        dataIndex: "feature",
        fixed: "left",
        width: 200,
        render: (value) => <Text strong>{value}</Text>,
      },
      ...steps.map((step) => ({
        title: step.shortTitle || step.title,
        dataIndex: step.key,
        align: "center",
        width: 88,
        render: (value) => {
          if (value === "yes") {
            return <CheckCircleFilled style={{ color: "#16a34a" }} />;
          }
          if (value === "wait") {
            return <Text type="secondary">Later</Text>;
          }
          return <MinusOutlined style={{ color: "#cbd5e1" }} />;
        },
      })),
    ],
    [steps],
  );

  if (!active) return null;

  return (
    <Flex vertical gap={16}>
      {flow.alwaysAvailable?.length ? (
        <Card style={{ borderRadius: 16, background: "#fff" }}>
          <Text strong style={{ color: BRAND }}>
            Always available
          </Text>
          <Paragraph type="secondary" style={{ margin: "4px 0 12px" }}>
            These do not depend on the bid step. Use them at any time.
          </Paragraph>
          <FeaturePills items={flow.alwaysAvailable} />
        </Card>
      ) : null}

      <Card style={{ borderRadius: 16, background: "#fff" }}>
        <Text strong style={{ color: BRAND, display: "block", marginBottom: 12 }}>
          Select a bid step
        </Text>
        {screens.md ? (
          <Steps
            size="small"
            current={activeIndex}
            onChange={(index) => setActiveKey(steps[index]?.key)}
            items={steps.map((step) => ({
              title: step.shortTitle || step.title,
            }))}
            style={{ marginBottom: 8 }}
          />
        ) : (
          <Segmented
            block
            value={activeKey}
            onChange={setActiveKey}
            options={steps.map((step) => ({
              label: `${step.number}. ${step.shortTitle || step.title}`,
              value: step.key,
            }))}
            style={{ marginBottom: 8, overflowX: "auto" }}
          />
        )}
      </Card>

      <Card
        style={{
          borderRadius: 16,
          background: "#fff",
          borderTop: `4px solid ${BRAND}`,
        }}
      >
        <Flex vertical gap={16}>
          <div>
            <Tag color="purple">
              Step {active.number} of {steps.length}
            </Tag>
            {active.who ? <Tag>{active.who}</Tag> : null}
            <Title level={4} style={{ margin: "8px 0 4px", color: BRAND }}>
              {active.title}
            </Title>
            <Paragraph style={{ marginBottom: 0, color: "#4b5563" }}>
              {active.description}
            </Paragraph>
          </div>

          {active.youDo ? (
            <div
              style={{
                background: "#faf5f8",
                borderRadius: 12,
                padding: "12px 16px",
              }}
            >
              <Text type="secondary">What to do now</Text>
              <div>
                <Text strong>{active.youDo}</Text>
              </div>
            </div>
          ) : null}

          <Row gutter={[16, 16]}>
            <Col xs={24} md={12}>
              <Text strong style={{ display: "block", marginBottom: 8 }}>
                Features you can use
              </Text>
              <FeaturePills items={active.available} tone="available" />
            </Col>
            <Col xs={24} md={12}>
              <Text strong style={{ display: "block", marginBottom: 8 }}>
                Not at this step
              </Text>
              {active.later?.length ? (
                <FeaturePills items={active.later} tone="later" />
              ) : (
                <Text type="secondary">Nothing is locked — this is the last step.</Text>
              )}
            </Col>
          </Row>
        </Flex>
      </Card>

      {flow.matrix?.length ? (
        <Card
          style={{ borderRadius: 16, background: "#fff" }}
          title={
            <Title level={4} style={{ margin: 0, color: BRAND }}>
              Feature availability by step
            </Title>
          }
        >
          <Paragraph type="secondary">
            Green check = you can use it. Later = wait for a following step. Dash = not part of that step.
          </Paragraph>
          <Table
            size="small"
            pagination={false}
            rowKey="feature"
            columns={matrixColumns}
            dataSource={flow.matrix}
            scroll={{ x: 720 }}
          />
        </Card>
      ) : null}
    </Flex>
  );
}

function FeatureGuides({ sections }) {
  return (
    <Flex vertical gap={16}>
      {(sections ?? []).map((section) => (
        <Card
          key={section.key}
          style={{ borderRadius: 16, background: "#fff" }}
          styles={{ header: { borderBottom: "1px solid #f1f5f9" } }}
          title={
            <Title level={4} style={{ margin: 0, color: BRAND }}>
              {section.title}
            </Title>
          }
        >
          {section.intro ? (
            <Paragraph style={{ color: "#4b5563" }}>{section.intro}</Paragraph>
          ) : null}
          <StepList steps={section.steps ?? []} />
          {section.note ? (
            <Paragraph
              style={{
                margin: "16px 0 0",
                background: "#faf5f8",
                padding: 12,
                borderRadius: 8,
                color: "#64748b",
              }}
            >
              {section.note}
            </Paragraph>
          ) : null}
        </Card>
      ))}
    </Flex>
  );
}

export default function HelpGuidelines({
  title,
  subtitle,
  backPath,
  intro,
  flow,
  sections,
}) {
  const tabItems = [
    flow
      ? {
          key: "flow",
          label: "What you can use at each step",
          children: <FlowGuide flow={flow} />,
        }
      : null,
    {
      key: "features",
      label: "How to use each feature",
      children: <FeatureGuides sections={sections} />,
    },
  ].filter(Boolean);

  return (
    <AppLayout>
      <PageShell
        title={title}
        subtitle={subtitle}
        backPath={backPath}
        breadcrumbs={[
          { label: "Home", path: backPath },
          { label: "Help & Guidelines" },
        ]}
      >
        <Flex vertical gap={16}>
          {intro ? (
            <Card style={{ borderRadius: 16, background: "#fff" }}>
              <Paragraph style={{ marginBottom: 0, color: "#4b5563" }}>
                {intro}
              </Paragraph>
            </Card>
          ) : null}
          <Card
            style={{ borderRadius: 16, background: "#fff" }}
            styles={{ body: { paddingTop: 8 } }}
          >
            <Tabs items={tabItems} />
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}
