import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { TenantContextService } from './tenant-context.service';
import { SKIP_TENANT_KEY } from '../common/decorators/skip-tenant.decorator';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    private readonly tenantContext: TenantContextService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skipTenant = this.reflector.getAllAndOverride<boolean>(
      SKIP_TENANT_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (skipTenant) {
      // R1 Ruling: wrap with null (super-admin) context so DB queries work
      return new Observable((subscriber) => {
        void this.tenantContext.run(
          null,
          () =>
            new Promise<void>((resolve) => {
              next.handle().subscribe({
                next: (v) => subscriber.next(v),
                error: (err: unknown) => {
                  subscriber.error(err);
                  resolve(); // Promise resolves either way; subscriber carries the error
                },
                complete: () => {
                  subscriber.complete();
                  resolve();
                },
              });
            }),
        );
      });
    }

    const request = context.switchToHttp().getRequest<{
      user?: { tenantId?: string | null };
    }>();

    if (!request.user) {
      throw new UnauthorizedException('No authenticated user found');
    }

    const { tenantId } = request.user;
    if (tenantId === undefined) {
      // JWT present but tenantId claim missing — reject rather than silently
      // promoting to super-admin context (null means explicit SUPER_ADMIN)
      throw new UnauthorizedException('User tenant context is missing');
    }

    return new Observable((subscriber) => {
      void this.tenantContext.run(
        tenantId,
        () =>
          new Promise<void>((resolve) => {
            next.handle().subscribe({
              next: (v) => subscriber.next(v),
              error: (err: unknown) => {
                subscriber.error(err);
                resolve(); // Promise resolves either way; subscriber carries the error
              },
              complete: () => {
                subscriber.complete();
                resolve();
              },
            });
          }),
      );
    });
  }
}
