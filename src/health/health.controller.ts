import { Controller, Get } from '@nestjs/common';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator';

@Controller('health')
export class HealthController {
  @SkipTenant()
  @Get()
  check(): { status: string } {
    return { status: 'ok' };
  }
}
