import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';

interface TenantStore {
  tenantId: string | null;
}

@Injectable()
export class TenantContextService {
  private readonly storage = new AsyncLocalStorage<TenantStore>();

  /**
   * Run fn within a tenant context.
   * tenantId: string  → normal tenant
   * tenantId: null    → super-admin (skips row-level filtering)
   * Outside run()     → getTenantId() returns undefined (no context established)
   */
  run<T>(tenantId: string | null, fn: () => Promise<T>): Promise<T> {
    return this.storage.run({ tenantId }, fn);
  }

  /**
   * Returns:
   *   string    — inside a normal tenant context
   *   null      — inside a super-admin context (@SkipTenant)
   *   undefined — called outside any run() (should never reach Prisma middleware)
   */
  getTenantId(): string | null | undefined {
    return this.storage.getStore()?.tenantId;
  }
}
