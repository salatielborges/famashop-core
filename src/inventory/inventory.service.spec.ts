import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { InventoryMovementType } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { InventoryService } from './inventory.service';

const baseInventory = {
  id: 'inv-1',
  variantId: 'var-1',
  tenantId: 'tenant-123',
  quantity: 10,
  reservedQuantity: 2,
  minAlertQuantity: 3,
  updatedAt: new Date(),
};

const mockPrisma = {
  inventory: {
    findFirst: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
  },
  inventoryMovement: {
    create: jest.fn(),
  },
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
};

const mockTenantContext = {
  getTenantId: jest.fn().mockReturnValue('tenant-123'),
};

describe('InventoryService', () => {
  let service: InventoryService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: TenantContextService, useValue: mockTenantContext },
      ],
    }).compile();
    service = module.get<InventoryService>(InventoryService);
  });

  it('getStock() lança NotFoundException se variantId não existe', async () => {
    mockPrisma.inventory.findFirst.mockResolvedValue(null);
    await expect(service.getStock('ghost-var')).rejects.toThrow(NotFoundException);
  });

  it('adjust() com type=SAIDA e quantidade > available lança BadRequestException', async () => {
    // available = 10 - 2 = 8; requesting 9
    mockPrisma.inventory.findFirst.mockResolvedValue(baseInventory);
    await expect(
      service.adjust('var-1', { type: InventoryMovementType.SAIDA, quantity: 9 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('adjust() cria InventoryMovement e atualiza Inventory.quantity em transação', async () => {
    mockPrisma.inventory.findFirst.mockResolvedValue(baseInventory);
    const updated = { ...baseInventory, quantity: 15 };
    mockPrisma.$transaction.mockResolvedValue([updated, {}]);

    const result = await service.adjust('var-1', { type: InventoryMovementType.ENTRADA, quantity: 5 });

    expect(mockPrisma.$transaction).toHaveBeenCalled();
    expect(result.quantity).toBe(15);
  });

  it('getLowStock() retorna apenas variantes com quantity <= minAlertQuantity', async () => {
    const lowStockRecords = [{ ...baseInventory, quantity: 1, minAlertQuantity: 5 }];
    mockPrisma.$queryRaw.mockResolvedValue(lowStockRecords);

    const result = await service.getLowStock();

    expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    expect(result).toEqual(lowStockRecords);
  });
});
