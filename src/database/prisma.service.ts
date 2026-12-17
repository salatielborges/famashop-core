import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { TenantContextService } from '../tenant/tenant-context.service';

export const TENANTED_MODELS = new Set([
  'Subscription',
  'Scenario',
  'Product',
  'ProductVariant',
  'ProductPhoto',
  'Inventory',
  'InventoryMovement',
  'GradeConfig',
  'PricingRule',
  'Promotion',
  'Customer',
  'WhatsappSession',
  'Handoff',
  'Order',
  'OrderItem',
  'FinancialTransaction',
  'User',
]);

/** Shape of a middleware params object (aligns with Prisma's QueryMiddlewareParams). */
export interface MiddlewareParams {
  model?: string;
  action: string;
  args: Record<string, unknown>;
  dataPath?: string[];
  runInTransaction?: boolean;
}

type MiddlewareNext = (params: MiddlewareParams) => Promise<unknown>;

/**
 * Factory that returns a Prisma middleware function enforcing tenant isolation.
 *
 * Rules:
 *  - getTenantId() === undefined → throw (called outside any request context)
 *  - getTenantId() === null      → pass through (super-admin, no filtering)
 *  - getTenantId() === string    → inject tenantId into where/data clauses
 */
export function buildTenantMiddleware(
  getTenantId: () => string | null | undefined,
) {
  const writeActions = new Set(['create']);
  const readUpdateDeleteActions = new Set([
    'findMany',
    'findFirst',
    'findUnique',
    'findUniqueOrThrow',
    'findFirstOrThrow',
    'update',
    'updateMany',
    'delete',
    'deleteMany',
    'count',
    'aggregate',
  ]);

  return async (
    params: MiddlewareParams,
    next: MiddlewareNext,
  ): Promise<unknown> => {
    if (!TENANTED_MODELS.has(params.model ?? '')) return next(params);

    const tenantId = getTenantId();

    if (tenantId === undefined) {
      throw new Error('TenantContext not initialized for this request');
    }

    if (tenantId === null) return next(params); // super-admin: no row filter

    const args = { ...params.args };

    if (params.action === 'upsert') {
      // Scope the lookup to this tenant
      args.where  = { ...(args.where  as Record<string, unknown>), tenantId };
      // Ensure created record belongs to this tenant
      args.create = { ...(args.create as Record<string, unknown>), tenantId };
      // Guard against tenantId being changed on update
      args.update = { ...(args.update as Record<string, unknown>), tenantId };
    } else if (params.action === 'createMany') {
      args.data = (args.data as Record<string, unknown>[]).map(item => ({ ...item, tenantId }));
    } else if (writeActions.has(params.action)) {
      args.data = { ...(args.data as Record<string, unknown>), tenantId };
    } else if (readUpdateDeleteActions.has(params.action)) {
      args.where = { ...(args.where as Record<string, unknown>), tenantId };
    }

    return next({ ...params, args });
  };
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(private readonly tenantContext: TenantContextService) {
    super();

    this.$use(
      buildTenantMiddleware(
        () => this.tenantContext.getTenantId(),
      ) as Parameters<PrismaClient['$use']>[0],
    );
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
