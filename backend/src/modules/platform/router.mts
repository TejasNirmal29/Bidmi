import { Router } from "express";
import platformController from "./controller.mts";
import {
  authenticate,
  requirePlatform,
} from "@/middlewares/authMiddleware.mts";
import { validate } from "@/lib/validator.mts";
import {
  CreateOrganizationDto,
  UpdateOrganizationDto,
  IdParamDto,
  CreatePlanDto,
  UpdatePlanDto,
  PlanCodeParamDto,
  AssignPlanDto,
  CreatePlatformOperatorDto,
  UpdatePlatformOperatorDto,
  PlatformAuditQueryDto,
  SoftDeleteOrganizationDto,
  ListOrganizationsQueryDto,
} from "./dto.mts";
import { ConfigureSubscriptionDto } from "@/modules/iravya-procurement/validation.mts";

const router = Router();

router.use(authenticate, requirePlatform);

router.get("/dashboard", platformController.getDashboard);

router.get("/plans", platformController.listPlans);
router.post("/plans", validate(CreatePlanDto), platformController.createPlan);
router.patch(
  "/plans/:code",
  validate(PlanCodeParamDto, "params"),
  validate(UpdatePlanDto),
  platformController.updatePlan,
);

router.get(
  "/organizations",
  validate(ListOrganizationsQueryDto, "query"),
  platformController.listOrganizations,
);
router.get(
  "/organizations/:id",
  validate(IdParamDto, "params"),
  platformController.getOrganization,
);
router.post(
  "/organizations",
  validate(CreateOrganizationDto),
  platformController.createOrganization,
);
router.patch(
  "/organizations/:id",
  validate(IdParamDto, "params"),
  validate(UpdateOrganizationDto),
  platformController.updateOrganization,
);
router.post(
  "/organizations/:id/suspend",
  validate(IdParamDto, "params"),
  platformController.suspendOrganization,
);
router.post(
  "/organizations/:id/activate",
  validate(IdParamDto, "params"),
  platformController.activateOrganization,
);
router.post(
  "/organizations/:id/soft-delete",
  validate(IdParamDto, "params"),
  validate(SoftDeleteOrganizationDto),
  platformController.softDeleteOrganization,
);
router.post(
  "/organizations/:id/restore",
  validate(IdParamDto, "params"),
  platformController.restoreOrganization,
);
router.post(
  "/organizations/:id/assign-plan",
  validate(IdParamDto, "params"),
  validate(AssignPlanDto),
  platformController.assignPlan,
);
router.get(
  "/organizations/:id/iravya-procurement",
  validate(IdParamDto, "params"),
  platformController.getIravyaSubscription,
);
router.put(
  "/organizations/:id/iravya-procurement",
  validate(IdParamDto, "params"),
  validate(ConfigureSubscriptionDto),
  platformController.configureIravyaSubscription,
);

router.get("/operators", platformController.listOperators);
router.post(
  "/operators",
  validate(CreatePlatformOperatorDto),
  platformController.createOperator,
);
router.patch(
  "/operators/:id",
  validate(IdParamDto, "params"),
  validate(UpdatePlatformOperatorDto),
  platformController.updateOperator,
);
router.patch(
  "/operators/:id/toggle",
  validate(IdParamDto, "params"),
  platformController.toggleOperator,
);

router.get(
  "/audit",
  validate(PlatformAuditQueryDto, "query"),
  platformController.listAuditLogs,
);
router.get(
  "/audit/:id",
  validate(IdParamDto, "params"),
  platformController.getAuditLog,
);

export default router;
