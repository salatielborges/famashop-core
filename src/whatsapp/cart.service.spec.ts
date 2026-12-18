import { Test, TestingModule } from '@nestjs/testing';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { CartService } from './cart.service';

const mockOrder = { id: 'ord1', tenantId: 't1', customerId: 'c1', status: OrderStatus.RASCUNHO, paymentStatus: PaymentStatus.PENDENTE };
const mockItem = { id: 'item1', orderId: 'ord1', variantId: 'v1', quantity: 2, unitPrice: 0, subtotal: 0, tenantId: 't1' };

const mockPrisma = {
  order: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  orderItem: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    findMany: jest.fn(),
  },
};

const mockTenantContext = { getTenantId: jest.fn().mockReturnValue('t1') };

describe('CartService', () => {
  let service: CartService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CartService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: TenantContextService, useValue: mockTenantContext },
      ],
    }).compile();
    service = module.get<CartService>(CartService);
  });

  it('getOrCreateDraft() retorna pedido RASCUNHO existente se houver', async () => {
    mockPrisma.order.findFirst.mockResolvedValue(mockOrder);

    const result = await service.getOrCreateDraft('t1', 'c1');

    expect(mockPrisma.order.create).not.toHaveBeenCalled();
    expect(result.id).toBe('ord1');
  });

  it('getOrCreateDraft() cria novo pedido RASCUNHO se não existir', async () => {
    mockPrisma.order.findFirst.mockResolvedValue(null);
    mockPrisma.order.create.mockResolvedValue(mockOrder);

    const result = await service.getOrCreateDraft('t1', 'c1');

    expect(mockPrisma.order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: OrderStatus.RASCUNHO, paymentStatus: PaymentStatus.PENDENTE }),
      }),
    );
    expect(result.status).toBe(OrderStatus.RASCUNHO);
  });

  it('addItem() incrementa quantidade se variante já existe no pedido', async () => {
    mockPrisma.orderItem.findFirst.mockResolvedValue(mockItem);
    const updated = { ...mockItem, quantity: 4 };
    mockPrisma.orderItem.update.mockResolvedValue(updated);

    const result = await service.addItem('ord1', 'v1', 2);

    expect(mockPrisma.orderItem.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quantity: 4 } }),
    );
    expect(result.quantity).toBe(4);
  });

  it('addItem() cria novo item se variante ainda não está no pedido', async () => {
    mockPrisma.orderItem.findFirst.mockResolvedValue(null);
    mockPrisma.orderItem.create.mockResolvedValue(mockItem);

    await service.addItem('ord1', 'v1', 2);

    expect(mockPrisma.orderItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderId: 'ord1', variantId: 'v1', quantity: 2 }),
      }),
    );
  });

  it('removeItem() deleta item do pedido', async () => {
    mockPrisma.orderItem.findFirst.mockResolvedValue(mockItem);

    await service.removeItem('ord1', 'v1');

    expect(mockPrisma.orderItem.delete).toHaveBeenCalledWith({ where: { id: 'item1' } });
  });

  it('confirm() atualiza status do pedido para CONFIRMADO', async () => {
    const confirmed = { ...mockOrder, status: OrderStatus.CONFIRMADO };
    mockPrisma.order.update.mockResolvedValue(confirmed);

    const result = await service.confirm('ord1');

    expect(mockPrisma.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ord1' },
        data: { status: OrderStatus.CONFIRMADO },
      }),
    );
    expect(result.status).toBe(OrderStatus.CONFIRMADO);
  });
});
