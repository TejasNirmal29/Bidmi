import { z } from "zod";

const uuidField = (label: string) => z.uuid(`Invalid ${label} format`);

export const IdParamDto = z.object({ id: uuidField("id") });
export const RfqIdParamDto = z.object({ rfqId: uuidField("rfqId") });
export const RfqAndIdParamDto = z.object({
  rfqId: uuidField("rfqId"),
  id: uuidField("id"),
});
export const RfqAndDocIdParamDto = z.object({
  rfqId: uuidField("rfqId"),
  docId: uuidField("docId"),
});
export const RfqAndVendorParamDto = z.object({
  rfqId: uuidField("rfqId"),
  vendorId: uuidField("vendorId"),
});

export type IdParamDtoType = z.infer<typeof IdParamDto>;
export type RfqIdParamDtoType = z.infer<typeof RfqIdParamDto>;
export type RfqAndIdParamDtoType = z.infer<typeof RfqAndIdParamDto>;
export type RfqAndDocIdParamDtoType = z.infer<typeof RfqAndDocIdParamDto>;
