import { buildTenantMiddleware, MiddlewareParams } from './prisma.service';

/**
 * Test helper: creates a middleware instance with a fixed tenantId and
 * captures the args object passed to `next()` after middleware processing.
 */
function buildMiddlewareAndCapture(tenantId: string | null | undefined) {
  // `capturedArgs` is a shared reference — it gets populated after invoke() resolves.
  const capturedArgs: Record<string, unknown> = {};

  const middleware = buildTenantMiddleware(() => tenantId);

  const invoke = async (
    params: Pick<MiddlewareParams, 'model' | 'action' | 'args'>,
  ): Promise<unknown> => {
    return middleware(params as MiddlewareParams, async (p) => {
      // Copy captured args into the shared object so callers can read them.
      Object.assign(capturedArgs, p.args);
      return null;
    });
  };

  return { invoke, capturedArgs };
}

describe('Tenant middleware', () => {
  it('throws if TenantContext is uninitialized (undefined)', async () => {
    const { invoke } = buildMiddlewareAndCapture(undefined);

    await expect(
      invoke({ model: 'Product', action: 'findMany', args: { where: {} } }),
    ).rejects.toThrow('TenantContext not initialized');
  });

  it('passes without adding tenantId when tenantId is null (super-admin)', async () => {
    const { invoke, capturedArgs } = buildMiddlewareAndCapture(null);

    await invoke({ model: 'Product', action: 'findMany', args: { where: {} } });

    expect(capturedArgs.where).not.toHaveProperty('tenantId');
  });

  it('injects tenantId into where clause on findMany for tenant-scoped model', async () => {
    const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');

    await invoke({
      model: 'Product',
      action: 'findMany',
      args: { where: { status: 'ATIVO' } },
    });

    expect(capturedArgs.where).toMatchObject({
      tenantId: 'uuid-loja',
      status: 'ATIVO',
    });
  });

  it('injects tenantId into data on create for tenant-scoped model', async () => {
    const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');

    await invoke({
      model: 'Product',
      action: 'create',
      args: { data: { name: 'T-shirt' } },
    });

    expect(capturedArgs.data).toMatchObject({
      tenantId: 'uuid-loja',
      name: 'T-shirt',
    });
  });

  it('does NOT inject tenantId for non-tenant-scoped model (Tenant)', async () => {
    const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');

    await invoke({
      model: 'Tenant',
      action: 'findMany',
      args: { where: {} },
    });

    expect(capturedArgs.where).not.toHaveProperty('tenantId');
  });

  it('upsert: injects tenantId into where, create, and update', async () => {
    const getTenantId = () => 'tenant-1';
    const middleware = buildTenantMiddleware(getTenantId);
    const params = { model: 'Order', action: 'upsert', args: { where: { id: 'x' }, create: { total: 100 }, update: { total: 200 } } };
    let captured: any;
    await middleware(params as any, async (p) => { captured = p; return {}; });
    expect(captured.args.where.tenantId).toBe('tenant-1');
    expect(captured.args.create.tenantId).toBe('tenant-1');
    expect(captured.args.update.tenantId).toBe('tenant-1');
  });

  it('createMany: injects tenantId into each array element', async () => {
    const getTenantId = () => 'tenant-2';
    const middleware = buildTenantMiddleware(getTenantId);
    const params = { model: 'Order', action: 'createMany', args: { data: [{ total: 10 }, { total: 20 }] } };
    let captured: any;
    await middleware(params as any, async (p) => { captured = p; return {}; });
    expect(Array.isArray(captured.args.data)).toBe(true);
    expect(captured.args.data[0].tenantId).toBe('tenant-2');
    expect(captured.args.data[1].tenantId).toBe('tenant-2');
  });
});
