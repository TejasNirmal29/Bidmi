import { validate } from "@/lib/validator.mts";
import { NotificationIdParamDto, NotificationListQueryDto } from "./dto.mts";

export const validateNotificationListQuery = validate(
  NotificationListQueryDto,
  "query",
);

export const validateNotificationIdParam = validate(
  NotificationIdParamDto,
  "params",
);
