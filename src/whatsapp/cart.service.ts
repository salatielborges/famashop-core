import { Injectable } from '@nestjs/common';
import { Order, OrderItem, OrderStatus, PaymentStatus, ProductVariant } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async getOrCreateDraft(tenantId: string, customerId: string): Promise<Order> {
    const existing = await this.prisma.order.findFirst({
      where: { customerId, status: OrderStatus.RASCUNHO },
    });
    if (existing) return existing;

    return this.prisma.order.create({
      data: { tenantId, customerId, status: OrderStatus.RASCUNHO, paymentStatus: PaymentStatus.PENDENTE },
    });
  }

  async addItem(orderId: string, variantId: string, quantity: number): Promise<OrderItem> {
    const tenantId = this.tenantContext.getTenantId() as string;
    const existing = await this.prisma.orderItem.findFirst({ where: { orderId, variantId } });
    if (existing) {
      return this.prisma.orderItem.update({
        where: { id: existing.id },
        data: { quantity: existing.quantity + quantity },
      });
    }
    return this.prisma.orderItem.create({
      data: { orderId, tenantId, variantId, quantity, unitPrice: 0, subtotal: 0 },
    });
  }

  async removeItem(orderId: string, variantId: string): Promise<void> {
    const item = await this.prisma.orderItem.findFirst({ where: { orderId, variantId } });
    if (item) {
      await this.prisma.orderItem.delete({ where: { id: item.id } });
    }
  }

  async getItems(orderId: string): Promise<Array<OrderItem & { variant: ProductVariant }>> {
    return this.prisma.orderItem.findMany({
      where: { orderId },
      include: { variant: true },
    });
  }

  async confirm(orderId: string): Promise<Order> {
    return this.prisma.order.update({
      where: { id: orderId },
      data: { status: OrderStatus.CONFIRMADO },
    });
  }
}
