import React, { useEffect, useMemo, useRef } from "react";
import { Alert, Button, Card, Flex, Form } from "antd";
import { ArrowLeftOutlined, SaveOutlined, SendOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useNavigate, useParams } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import {
  useGetIravyaCatalogQuery,
  useGetIravyaConfigQuery,
  useGetIravyaRequestQuery,
  useSubmitIravyaRequestMutation,
  useUpdateIravyaRequestMutation,
} from "@redux/api/iravyaProcurementApi";
import RequestFormFields from "./RequestFormFields";
import { formatDeliveryLocation, parseDeliveryLocation } from "./deliveryAddress";
import Helpers from "@helpers/common";

function errorMessage(error) {
  return Helpers.errorHandler(error?.data ?? error);
}

export default function EditRequest() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [form] = Form.useForm();
  const hydratedRequestId = useRef(null);
  const submitOnSave = useRef(false);
  const [updateRequest, updateState] = useUpdateIravyaRequestMutation();
  const [submitRequest, submitState] = useSubmitIravyaRequestMutation();
  const configQuery = useGetIravyaConfigQuery();
  const requestQuery = useGetIravyaRequestQuery(id, { skip: !id });
  const request = requestQuery.data;
  const industry = request?.industry ?? configQuery.data?.defaultIndustry;
  const catalogQuery = useGetIravyaCatalogQuery({ industry }, { skip: !industry });
  const catalogRows = catalogQuery.data ?? [];
  const categories = useMemo(
    () => [...new Set(catalogRows.map((row) => row.category))].map((value) => ({ value, label: value })),
    [catalogRows],
  );

  const isAdmin = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const canEdit = request && (isAdmin || (
    user?.buyerPermission === "PROCUREMENT_STAFF" && request.requesterId === (user?.id ?? user?.sub)
  )) && ["DRAFT", "CHANGES_REQUESTED"].includes(request.status);

  useEffect(() => {
    if (!request || hydratedRequestId.current === request.id) return;
    form.setFieldsValue({
      title: request.title,
      industry: request.industry,
      description: request.description,
      ...parseDeliveryLocation(request.deliveryLocation),
      requiredBy: request.requiredBy ? dayjs(request.requiredBy) : null,
      urgency: request.urgency,
      items: (request.items ?? []).map((item) => ({
        category: item.category,
        itemName: item.itemName,
        quantity: Number(item.quantity),
        unit: item.unit,
        specification: item.specification,
      })),
    });
    hydratedRequestId.current = request.id;
  }, [form, request]);

  const save = async (values) => {
    if (!request || !canEdit) return;
    try {
      const updated = await updateRequest({
        id: request.id,
        ...values,
        deliveryLocation: formatDeliveryLocation(values),
        requiredBy: values.requiredBy?.toISOString() ?? null,
        description: values.description || null,
        items: values.items.map((item) => ({ ...item, specification: item.specification || null })),
      }).unwrap();
      if (submitOnSave.current) await submitRequest(request.id).unwrap();
      notify("success", {
        message: submitOnSave.current ? "Request sent for approval" : "Changes saved",
        description: updated.requestCode,
      });
      navigate(`/buyer/iravya-procurement/requests/${request.id}`);
    } catch (error) {
      notify("error", { message: "Could not save service request", description: errorMessage(error) });
    }
  };

  const loading = configQuery.isLoading || requestQuery.isLoading;
  const pageBody = loading
    ? <Card loading />
    : requestQuery.isError || !request
      ? <Alert type="error" showIcon message="Could not load this service request" description={errorMessage(requestQuery.error)} />
      : !canEdit
        ? <Alert type="warning" showIcon message="This request cannot be edited" description="Only the request owner or a procurement administrator can edit drafts and requests returned for changes." />
        : configQuery.isError
          ? <Alert type="error" showIcon message="Could not load procurement configuration" description={errorMessage(configQuery.error)} />
          : catalogQuery.isFetching
            ? <Card loading />
            : catalogQuery.isError || catalogRows.length === 0
              ? <Alert type="error" showIcon message="The industry catalog is unavailable" description={catalogQuery.isError ? errorMessage(catalogQuery.error) : "No active items are configured for this industry."} />
              : (
                <Form form={form} layout="vertical" onFinish={save}>
                  {request.reviewNote && <Alert type="info" showIcon style={{ marginBottom: 18 }} message="Procurement review note" description={request.reviewNote} />}
                  <RequestFormFields
                    categories={categories}
                    catalogRows={catalogRows}
                    industry={industry}
                    user={user}
                  />
                  <Flex justify="end" gap={10} wrap style={{ marginTop: 24 }}>
                    <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(`/buyer/iravya-procurement/requests/${request.id}`)}>Cancel</Button>
                    <Button
                      icon={<SaveOutlined />}
                      loading={updateState.isLoading}
                      disabled={catalogRows.length === 0 || catalogQuery.isFetching}
                      onClick={() => { submitOnSave.current = false; form.submit(); }}
                    >Save changes</Button>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      loading={updateState.isLoading || submitState.isLoading}
                      disabled={catalogRows.length === 0 || catalogQuery.isFetching}
                      onClick={() => { submitOnSave.current = true; form.submit(); }}
                    >Save and submit for approval</Button>
                  </Flex>
                </Form>
              );

  return (
    <AppLayout>
      <PageShell
        title="Edit RFQ"
        subtitle={request?.requestCode ? `Update ${request.requestCode} before submitting it for approval.` : "Update your procurement request."}
        backPath={request ? `/buyer/iravya-procurement/requests/${request.id}` : "/buyer/iravya-procurement"}
      >
        {pageBody}
      </PageShell>
    </AppLayout>
  );
}
