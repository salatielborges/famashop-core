import { Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { TenantContextService } from '../tenant/tenant-context.service';
import { HandoffService } from './handoff.service';

@UseGuards(JwtAuthGuard)
@Controller('whatsapp/handoffs')
export class HandoffController {
  constructor(
    private readonly handoffService: HandoffService,
    private readonly tenantContext: TenantContextService,
  ) {}

  @Get()
  listPending() {
    const tenantId = this.tenantContext.getTenantId() as string;
    return this.handoffService.listPending(tenantId);
  }

  @Patch(':id/accept')
  accept(@Param('id') id: string, @Req() req: Request) {
    const tenantId = this.tenantContext.getTenantId() as string;
    const sellerId = (req.user as JwtPayload).sub;
    return this.handoffService.accept(id, tenantId, sellerId);
  }

  @Patch(':id/resolve')
  resolve(@Param('id') id: string) {
    const tenantId = this.tenantContext.getTenantId() as string;
    return this.handoffService.resolve(id, tenantId);
  }
}
