import React, { useMemo, useRef } from "react";
import { Alert, Button, Card, Flex, Form } from "antd";
import { ArrowLeftOutlined, SaveOutlined, SendOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import {
  useCreateIravyaRequestMutation,
  useGetIravyaCatalogQuery,
  useGetIravyaConfigQuery,
} from "@redux/api/iravyaProcurementApi";
import RequestFormFields from "./RequestFormFields";
import { formatDeliveryLocation } from "./deliveryAddress";
import Helpers from "@helpers/common";

const INITIAL_FORM = {
  urgency: "STANDARD",
  items: [{ quantity: 1, unit: "Nos" }],
};

function errorMessage(error) {
  return Helpers.errorHandler(error?.data ?? error);
}

export default function CreateRequest() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [form] = Form.useForm();
  const submitOnSave = useRef(false);
  const [createRequest, createState] = useCreateIravyaRequestMutation();
  const configQuery = useGetIravyaConfigQuery();
  const config = configQuery.data;
  const industry = user?.organization?.companyType || user?.companyType || config?.defaultIndustry;
  const catalogQuery = useGetIravyaCatalogQuery({ industry }, { skip: !industry });
  const catalogRows = catalogQuery.data ?? [];
  const categories = useMemo(
    () => [...new Set(catalogRows.map((row) => row.category))].map((value) => ({ value, label: value })),
    [catalogRows],
  );
  const canCreate = ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"].includes(user?.buyerPermission);

  const save = async (values) => {
    try {
      const result = await createRequest({
        ...values,
        deliveryLocation: formatDeliveryLocation(values),
        requiredBy: values.requiredBy?.toISOString() ?? null,
        description: values.description || null,
        items: values.items.map((item) => ({ ...item, specification: item.specification || null })),
        submit: submitOnSave.current,
      }).unwrap();
      notify("success", {
        message: submitOnSave.current ? "Request sent for approval" : "Draft saved",
        description: `${result.requestCode} is ready to track.`,
      });
      navigate("/buyer/iravya-procurement");
    } catch (error) {
      notify("error", { message: "Could not save service request", description: errorMessage(error) });
    }
  };

  const pageBody = configQuery.isLoading
    ? <Card loading />
    : configQuery.isError || !config
      ? <Alert type="info" showIcon message="Procurement is not enabled for this company" description="Ask your BID MI administrator about your organization's plan entitlements." />
      : !canCreate
        ? <Alert type="warning" showIcon message="You cannot create service requests" description="Ask a procurement administrator to grant request creation access." />
      : !industry
          ? <Alert type="warning" showIcon message="Industry catalog is not configured" description="Ask your Bidmi platform administrator to assign an industry catalog before creating requests." />
          : catalogQuery.isFetching
            ? <Card loading />
            : catalogQuery.isError
              ? <Alert type="error" showIcon message="Industry catalog could not be loaded" description={errorMessage(catalogQuery.error)} />
              : catalogRows.length === 0
                ? <Alert type="warning" showIcon message="No active items are available" description="Ask your Bidmi platform administrator to add active categories and items to this company’s industry catalog." />
          : (
            <>
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 20 }}
                message="Create a service request"
                description="Choose catalog items, add delivery details, then submit for procurement approval."
              />
              <Form form={form} layout="vertical" initialValues={{ ...INITIAL_FORM, industry }} onFinish={save}>
                <RequestFormFields
                  categories={categories}
                  catalogRows={catalogRows}
                  industry={industry}
                  user={user}
                />
                <Flex justify="end" gap={10} wrap style={{ marginTop: 24 }}>
                  <Button icon={<ArrowLeftOutlined />} onClick={() => navigate("/buyer/iravya-procurement")}>Cancel</Button>
                  <Button
                    icon={<SaveOutlined />}
                    loading={createState.isLoading}
                    disabled={catalogRows.length === 0 || catalogQuery.isFetching}
                    onClick={() => { submitOnSave.current = false; form.submit(); }}
                  >
                    Save draft
                  </Button>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    loading={createState.isLoading}
                    disabled={catalogRows.length === 0 || catalogQuery.isFetching}
                    onClick={() => { submitOnSave.current = true; form.submit(); }}
                  >
                    Submit for approval
                  </Button>
                </Flex>
              </Form>
            </>
          );

  return (
    <AppLayout>
      <PageShell
        title="New service request"
        subtitle="Add catalog items and delivery details for procurement review."
        backPath="/buyer/iravya-procurement"
      >
        {pageBody}
      </PageShell>
    </AppLayout>
  );
}
