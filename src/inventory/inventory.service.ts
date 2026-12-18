import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Inventory, InventoryMovementType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { AdjustStockDto } from './dto/adjust-stock.dto';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async getStock(variantId: string): Promise<Inventory> {
    const inventory = await this.prisma.inventory.findFirst({ where: { variantId } });
    if (!inventory) throw new NotFoundException('Estoque não encontrado para esta variante');
    return inventory;
  }

  async adjust(variantId: string, dto: AdjustStockDto, userId?: string): Promise<Inventory> {
    const tenantId = this.tenantContext.getTenantId() as string;
    const inventory = await this.getStock(variantId);

    if (dto.type === InventoryMovementType.SAIDA) {
      const available = inventory.quantity - inventory.reservedQuantity;
      if (dto.quantity > available) {
        throw new BadRequestException('Estoque insuficiente');
      }
    }

    const delta = this.getDelta(dto.type, dto.quantity);

    const [updated] = await this.prisma.$transaction([
      this.prisma.inventory.update({
        where: { variantId },
        data: {
          quantity: inventory.quantity + delta,
          ...(dto.minAlertQuantity !== undefined ? { minAlertQuantity: dto.minAlertQuantity } : {}),
        },
      }),
      this.prisma.inventoryMovement.create({
        data: {
          variantId,
          tenantId,
          type: dto.type,
          quantity: dto.quantity,
          note: dto.note,
          ...(userId ? { userId } : {}),
        },
      }),
    ]);

    return updated;
  }

  async getLowStock(): Promise<Inventory[]> {
    const tenantId = this.tenantContext.getTenantId() as string;
    // Column-to-column comparison requires raw SQL — Prisma where clause cannot compare two fields
    return this.prisma.$queryRaw<Inventory[]>(
      Prisma.sql`SELECT * FROM "inventory" WHERE tenant_id = ${tenantId} AND quantity <= min_alert_quantity`,
    );
  }

  private getDelta(type: InventoryMovementType, quantity: number): number {
    switch (type) {
      case InventoryMovementType.ENTRADA:
      case InventoryMovementType.LIBERACAO:
        return quantity;
      case InventoryMovementType.SAIDA:
      case InventoryMovementType.RESERVA:
        return -quantity;
      case InventoryMovementType.AJUSTE:
        return quantity; // AJUSTE is absolute? No — plan says AJUSTE accepts any quantity, positive means add
      default:
        return 0;
    }
  }
}
