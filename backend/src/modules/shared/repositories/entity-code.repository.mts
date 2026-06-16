import {
  generateEntityCode,
  type EntityCodeType,
} from "@/utils/entityCode.mts";

export const entityCodeRepository = {
  async nextCode(entityType: EntityCodeType, prefix: string): Promise<string> {
    return generateEntityCode(entityType, prefix);
  },
};

export type { EntityCodeType };
