import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { HealthModule } from './health/health.module';
import { TenantModule } from './tenant/tenant.module';
import { PrismaModule } from './database/prisma.module';

@Module({
  imports: [TenantModule, PrismaModule, HealthModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
