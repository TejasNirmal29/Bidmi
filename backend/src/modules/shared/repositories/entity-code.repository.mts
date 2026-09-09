import {
  generateEntityCode,
  type EntityCodeType,
} from "@/utils/entityCode.mts";

export const entityCodeRepository = {
  async nextCode(
    entityType: EntityCodeType,
    prefix: string,
    organizationId?: string,
  ): Promise<string> {
    return generateEntityCode(entityType, prefix, organizationId);
  },
};

export type { EntityCodeType };
