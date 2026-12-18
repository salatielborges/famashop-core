import { Injectable } from '@nestjs/common';
import { Prisma, WhatsappSession } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { BotState, BotStep } from './bot-state.types';

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreate(tenantId: string, customerId: string): Promise<WhatsappSession> {
    const now = new Date();
    const existing = await this.prisma.whatsappSession.findFirst({
      where: { customerId, tenantId, expiresAt: { gt: now } },
    });
    if (existing) return existing;

    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const initialState: BotState = { step: BotStep.INICIO };

    return this.prisma.whatsappSession.create({
      data: {
        customerId,
        tenantId,
        state: initialState as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
    });
  }

  async update(sessionId: string, state: BotState): Promise<void> {
    await this.prisma.whatsappSession.update({
      where: { id: sessionId },
      data: { state: state as unknown as Prisma.InputJsonValue },
    });
  }

  async expire(sessionId: string): Promise<void> {
    await this.prisma.whatsappSession.update({
      where: { id: sessionId },
      data: { expiresAt: new Date() },
    });
  }
}
