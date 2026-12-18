import { Injectable, NotFoundException } from '@nestjs/common';
import { Handoff, HandoffStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class HandoffService {
  constructor(private readonly prisma: PrismaService) {}

  async create(tenantId: string, customerId: string, orderId?: string): Promise<Handoff> {
    return this.prisma.handoff.create({
      data: { tenantId, customerId, orderId, status: HandoffStatus.AGUARDANDO },
    });
  }

  async accept(handoffId: string, tenantId: string, sellerId: string): Promise<Handoff> {
    const handoff = await this.prisma.handoff.findFirst({ where: { id: handoffId, tenantId } });
    if (!handoff) throw new NotFoundException('Handoff não encontrado');
    return this.prisma.handoff.update({
      where: { id: handoffId },
      data: { status: HandoffStatus.EM_ATENDIMENTO, sellerId },
    });
  }

  async resolve(handoffId: string, tenantId: string): Promise<Handoff> {
    const handoff = await this.prisma.handoff.findFirst({ where: { id: handoffId, tenantId } });
    if (!handoff) throw new NotFoundException('Handoff não encontrado');
    return this.prisma.handoff.update({
      where: { id: handoffId },
      data: { status: HandoffStatus.RESOLVIDO, resolvedAt: new Date() },
    });
  }

  async listPending(tenantId: string): Promise<Handoff[]> {
    return this.prisma.handoff.findMany({
      where: { tenantId, status: HandoffStatus.AGUARDANDO },
      orderBy: { createdAt: 'desc' },
    });
  }
}
