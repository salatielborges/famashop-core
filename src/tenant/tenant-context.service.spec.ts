import { TenantContextService } from './tenant-context.service';

describe('TenantContextService', () => {
  let svc: TenantContextService;

  beforeEach(() => {
    svc = new TenantContextService();
  });

  it('isolates tenantId between concurrent runs', async () => {
    const [a, b] = await Promise.all([
      svc.run('tenant-A', async () => {
        await new Promise((r) => setTimeout(r, 10)); // yield para o outro contexto
        return svc.getTenantId();
      }),
      svc.run('tenant-B', async () => {
        await new Promise((r) => setTimeout(r, 5));
        return svc.getTenantId();
      }),
    ]);
    expect(a).toBe('tenant-A');
    expect(b).toBe('tenant-B');
  });

  it('returns undefined when called outside of run()', () => {
    expect(svc.getTenantId()).toBeUndefined();
  });

  it('propagates null for super-admin context', async () => {
    const result = await svc.run(null, async () => svc.getTenantId());
    expect(result).toBeNull();
  });

  it('propagates context through nested async calls', async () => {
    const inner = async () => svc.getTenantId();
    const result = await svc.run('tenant-X', async () => inner());
    expect(result).toBe('tenant-X');
  });
});
