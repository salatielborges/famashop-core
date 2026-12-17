import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { RawBodyMiddleware } from './common/middleware/raw-body.middleware';
import { WebhookSignatureMiddleware } from './common/middleware/webhook-signature.middleware';
import { PrismaModule } from './database/prisma.module';
import { AiModule } from './ai/ai.module';
import { HealthModule } from './health/health.module';
import { TenantModule } from './tenant/tenant.module';
import { TenantInterceptor } from './tenant/tenant.interceptor';

@Module({
  imports: [
    // In-memory throttler (single-instance default).
    // For production, swap storage to ThrottlerStorageRedisService using
    // nestjs-throttler-storage-redis and pass the ioredis REDIS_URL config.
    ThrottlerModule.forRoot([
      { name: 'global', ttl: 60_000, limit: 100 },
    ]),
    TenantModule,
    PrismaModule,
    HealthModule,
    AuthModule,
    AiModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_INTERCEPTOR, useClass: TenantInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    {
      provide: 'REDIS_CLIENT',
      useFactory: () =>
        new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
          lazyConnect: true,
          // Stop retrying after 3 attempts so dev runs without Redis don't spam logs
          retryStrategy: (times: number) => (times < 3 ? Math.min(times * 200, 1000) : null),
        }),
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RawBodyMiddleware, WebhookSignatureMiddleware)
      .forRoutes('/webhooks/*path');
  }
}
