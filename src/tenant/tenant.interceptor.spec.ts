import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { TenantContextService } from './tenant-context.service';
import { TenantInterceptor } from './tenant.interceptor';
import { SKIP_TENANT_KEY } from '../common/decorators/skip-tenant.decorator';

function makeContext(user?: Record<string, unknown> | null): ExecutionContext {
  const handler = jest.fn();
  const cls = jest.fn();
  return {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({
      getRequest: () => (user !== undefined ? { user } : {}),
    }),
  } as unknown as ExecutionContext;
}

function makeCallHandler(onHandle: () => void = jest.fn()) {
  return {
    handle: () => {
      onHandle();
      return of('response');
    },
  };
}

describe('TenantInterceptor', () => {
  let interceptor: TenantInterceptor;
  let tenantContextService: TenantContextService;
  let reflector: Reflector;

  beforeEach(() => {
    tenantContextService = new TenantContextService();
    reflector = new Reflector();
    interceptor = new TenantInterceptor(tenantContextService, reflector);
  });

  it('wraps handler in correct TenantContext for normal tenant', (done) => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(false as unknown as boolean);

    const mockUser = { tenantId: 'uuid-loja', role: 'OWNER' };
    const context = makeContext(mockUser);

    let capturedTenantId: string | null | undefined;

    const callHandler = {
      handle: () => {
        capturedTenantId = tenantContextService.getTenantId();
        return of('response');
      },
    };

    const obs = interceptor.intercept(context, callHandler);
    obs.subscribe({
      complete: () => {
        expect(capturedTenantId).toBe('uuid-loja');
        done();
      },
      error: done,
    });
  });

  it('wraps with null tenantId for SUPER_ADMIN', (done) => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(false as unknown as boolean);

    const mockUser = { tenantId: null, role: 'SUPER_ADMIN' };
    const context = makeContext(mockUser);

    let capturedTenantId: string | null | undefined;

    const callHandler = {
      handle: () => {
        capturedTenantId = tenantContextService.getTenantId();
        return of('response');
      },
    };

    const obs = interceptor.intercept(context, callHandler);
    obs.subscribe({
      complete: () => {
        expect(capturedTenantId).toBeNull();
        done();
      },
      error: done,
    });
  });

  it('uses null context for route with @SkipTenant() (R1 ruling)', (done) => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key) =>
        key === SKIP_TENANT_KEY ? true : undefined,
      );

    // No user on the request (login/register route)
    const context = makeContext(undefined);
    const runSpy = jest.spyOn(tenantContextService, 'run');

    let capturedTenantId: string | null | undefined;

    const callHandler = {
      handle: () => {
        capturedTenantId = tenantContextService.getTenantId();
        return of('response');
      },
    };

    const obs = interceptor.intercept(context, callHandler);
    obs.subscribe({
      complete: () => {
        expect(runSpy).toHaveBeenCalledWith(null, expect.any(Function));
        expect(capturedTenantId).toBeNull();
        done();
      },
      error: done,
    });
  });

  it('throws UnauthorizedException when no user and @SkipTenant is false', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(false as unknown as boolean);

    // No user on request and no @SkipTenant
    const context = makeContext(null);

    expect(() =>
      interceptor.intercept(context, makeCallHandler()),
    ).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when user JWT lacks tenantId claim', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(false as unknown as boolean);

    // User present but tenantId claim is absent (not null — undefined)
    // A crafted or legacy JWT without the claim must not get super-admin context
    const context = makeContext({ role: 'OWNER' }); // tenantId deliberately omitted

    expect(() =>
      interceptor.intercept(context, makeCallHandler()),
    ).toThrow(UnauthorizedException);
  });
});
