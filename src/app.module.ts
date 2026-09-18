import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import configuration from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { DatabaseModule } from './infrastructure/database/database.module';
import { CacheModule } from './infrastructure/cache/cache.module';
import { MessagingModule } from './infrastructure/messaging/messaging.module';
import { AIModule } from './infrastructure/ai/ai.module';
import { RealtimeModule } from './infrastructure/realtime/realtime.module';
import { HealthModule } from './modules/health/health.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: (config: Record<string, unknown>) => {
        const { error, value } = envValidationSchema.validate(config, { abortEarly: true });
        if (error) {
          throw new Error(`Config validation error: ${error.message}`);
        }
        return value as Record<string, unknown>;
      },
    }),

    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),

    DatabaseModule,
    CacheModule,
    MessagingModule,
    AIModule,
    RealtimeModule,

    HealthModule,
    // Phase 2: AuthModule, UsersModule, TenantsModule
    // Phase 3: StoresModule
    // Phase 4: ProductsModule
    // Phase 5: CustomersModule, LeadsModule
    // Phase 6: LivesModule
    // Phase 7: OrdersModule
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
