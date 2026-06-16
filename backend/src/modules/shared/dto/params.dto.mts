import { z } from "zod";

const cuidField = (label: string) =>
  z.string().min(1, `${label} is required`).max(64);

export const IdParamDto = z.object({ id: cuidField("id") });
export const RfqIdParamDto = z.object({ rfqId: cuidField("rfqId") });
export const RfqAndIdParamDto = z.object({
  rfqId: cuidField("rfqId"),
  id: cuidField("id"),
});
export const RfqAndDocIdParamDto = z.object({
  rfqId: cuidField("rfqId"),
  docId: cuidField("docId"),
});
export const RfqAndVendorParamDto = z.object({
  rfqId: cuidField("rfqId"),
  vendorId: cuidField("vendorId"),
});

export type IdParamDtoType = z.infer<typeof IdParamDto>;
export type RfqIdParamDtoType = z.infer<typeof RfqIdParamDto>;
export type RfqAndIdParamDtoType = z.infer<typeof RfqAndIdParamDto>;
export type RfqAndDocIdParamDtoType = z.infer<typeof RfqAndDocIdParamDto>;
