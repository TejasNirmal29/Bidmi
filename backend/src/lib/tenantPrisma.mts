import { AppError } from "@/middlewares/error.middleware.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";

/**
 * Models that store organizationId and are always scoped by ALS.
 * Child rows without organizationId (line items, documents, timers, rankings,
 * messages, price revisions, etc.) are reached through a parent already loaded
 * under this interceptor, or via prismaUnscoped in jobs. Fail-closed findUnique
 * by bare id on those children is not applied here: jobs and nested writes use
 * unique keys other than `{ id }`, and rewriting them would bypass transactions.
 * Callers must not query those children by bare id across tenants without a
 * parent org predicate.
 */
export const TENANT_MODELS = new Set([
  "User",
  "Vendor",
  "Rfq",
  "Quotation",
  "Negotiation",
  "PurchaseOrder",
  "AuditLog",
  "Notification",
  "DepartmentBudget",
  "EntityCounter",
  "BudgetTransaction",
  "BillingCustomer",
  "OrganizationSubscription",
  "PaymentTransaction",
  "BillingInvoice",
  "BillingAuditLog",
]);

const LIST_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "updateMany",
  "deleteMany",
]);

const READ_UNIQUE_OPS = new Set(["findUnique", "findUniqueOrThrow"]);
const WRITE_UNIQUE_OPS = new Set(["update", "delete"]);
const CREATE_MANY_OPS = new Set(["createMany", "createManyAndReturn"]);

function modelDelegateName(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

/** Never trust a client-supplied organizationId in where clauses. */
function stripOrganizationId(where: unknown): unknown {
  if (!where || typeof where !== "object" || Array.isArray(where)) {
    return where;
  }
  const { organizationId: _ignored, ...rest } = where as Record<
    string,
    unknown
  >;
  return rest;
}

/**
 * findUnique `where` may use compound unique inputs
 * (e.g. `{ organizationId_entityType_year: { organizationId, entityType, year } }`).
 * findFirst cannot accept those keys — flatten to scalar filters.
 */
export function flattenUniqueWhereForFindFirst(where: unknown): unknown {
  if (!where || typeof where !== "object" || Array.isArray(where)) {
    return where;
  }
  const record = where as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1) return where;

  const compoundKey = keys[0]!;
  const nested = record[compoundKey];
  if (
    !compoundKey.includes("_") ||
    !nested ||
    typeof nested !== "object" ||
    Array.isArray(nested)
  ) {
    return where;
  }

  const nestedRecord = nested as Record<string, unknown>;
  // Prisma filter objects use operators like equals/in — leave those alone.
  if (
    "equals" in nestedRecord ||
    "in" in nestedRecord ||
    "not" in nestedRecord ||
    "lt" in nestedRecord
  ) {
    return where;
  }

  return { ...nestedRecord };
}

/** Force ALS org into scalar or compound-unique where payloads. */
export function forceOrgIntoUniqueWhere(
  where: unknown,
  organizationId: string,
): unknown {
  if (!where || typeof where !== "object" || Array.isArray(where)) {
    return { organizationId };
  }
  const record = { ...(where as Record<string, unknown>) };
  if ("organizationId" in record) {
    record.organizationId = organizationId;
    return record;
  }
  for (const [key, value] of Object.entries(record)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "organizationId" in (value as Record<string, unknown>)
    ) {
      record[key] = {
        ...(value as Record<string, unknown>),
        organizationId,
      };
    }
  }
  return record;
}

function andWhere(where: unknown, organizationId: string) {
  if (!where || typeof where !== "object") {
    return { organizationId };
  }
  return { AND: [stripOrganizationId(where), { organizationId }] };
}

function forceCreateOrg<T extends Record<string, unknown>>(
  data: T,
  organizationId: string,
): T {
  return { ...data, organizationId };
}

/** Never allow client/data to move a row across tenants on update. */
function forceUpdateOrg<T extends Record<string, unknown>>(
  data: T,
  organizationId: string,
): T {
  return { ...data, organizationId };
}

type UnscopedClient = Record<
  string,
  {
    findFirst: (args: {
      where: unknown;
      select?: { organizationId: true };
    }) => Promise<{ organizationId: string | null } | null>;
    findUnique: (args: {
      where: unknown;
      select?: { organizationId: true };
    }) => Promise<{ organizationId: string | null } | null>;
  }
>;

/**
 * @param client - Prisma client to extend
 * @param unscoped - Base (non-extended) client for ownership pre-checks
 *
 * Fail-closed: tenant models require ALS organizationId. Use `prismaUnscoped`
 * for auth login, platform admin, jobs, and seed.
 */
export function withTenantScope<T extends object>(
  client: T,
  unscoped: T,
): T {
  const extended = (client as { $extends: Function }).$extends({
    query: {
      $allModels: {
        async $allOperations({
          model,
          operation,
          args,
          query,
        }: {
          model: string;
          operation: string;
          args: Record<string, unknown>;
          query: (args: Record<string, unknown>) => Promise<unknown>;
        }) {
          if (!TENANT_MODELS.has(model)) {
            return query(args);
          }

          const orgId = getRequestOrganizationId();
          if (!orgId) {
            throw new AppError("Organization context required", 403);
          }

          if (LIST_OPS.has(operation)) {
            args.where = andWhere(args.where, orgId);
            return query(args);
          }

          if (operation === "create") {
            const data = (args.data ?? {}) as Record<string, unknown>;
            args.data = forceCreateOrg(data, orgId);
            return query(args);
          }

          if (CREATE_MANY_OPS.has(operation)) {
            const rows = args.data;
            if (Array.isArray(rows)) {
              args.data = rows.map((row) =>
                forceCreateOrg(row as Record<string, unknown>, orgId),
              );
            }
            return query(args);
          }

          if (operation === "upsert") {
            const create = (args.create ?? {}) as Record<string, unknown>;
            args.create = forceCreateOrg(create, orgId);
            const update = (args.update ?? {}) as Record<string, unknown>;
            args.update = forceUpdateOrg(update, orgId);
            // Compound unique wheres (EntityCounter, etc.) must stay findUnique-shaped.
            args.where = forceOrgIntoUniqueWhere(args.where, orgId);
            const any = await (
              unscoped as unknown as UnscopedClient
            )[modelDelegateName(model)].findUnique({
              where: args.where,
              select: { organizationId: true },
            });
            if (any && any.organizationId !== orgId) {
              throw new AppError("Resource not found", 404);
            }
            return query(args);
          }

          if (WRITE_UNIQUE_OPS.has(operation)) {
            const existing = await (
              unscoped as unknown as UnscopedClient
            )[modelDelegateName(model)].findFirst({
              where: andWhere(
                flattenUniqueWhereForFindFirst(args.where),
                orgId,
              ),
              select: { organizationId: true },
            });
            if (!existing) {
              throw new AppError("Resource not found", 404);
            }
            if (operation === "update") {
              const data = (args.data ?? {}) as Record<string, unknown>;
              args.data = forceUpdateOrg(data, orgId);
            }
            return query(args);
          }

          if (READ_UNIQUE_OPS.has(operation)) {
            const originalSelect = args.select as
              | Record<string, unknown>
              | undefined;
            const injectedOrg =
              Boolean(originalSelect) &&
              !Object.prototype.hasOwnProperty.call(
                originalSelect,
                "organizationId",
              );

            if (injectedOrg && originalSelect) {
              args.select = { ...originalSelect, organizationId: true };
            }

            const result = (await query(args)) as Record<
              string,
              unknown
            > | null;

            if (!result) {
              return result;
            }

            if (result.organizationId !== orgId) {
              if (operation === "findUniqueOrThrow") {
                throw new AppError("Resource not found", 404);
              }
              return null;
            }

            if (injectedOrg && originalSelect) {
              const { organizationId: _drop, ...rest } = result;
              return rest;
            }

            return result;
          }

          return query(args);
        },
      },
    },
  });
  return extended as T;
}
