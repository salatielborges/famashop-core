import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GenderTarget, ProductStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { ProductsService } from './products.service';

const mockPrisma = {
  product: {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  $transaction: jest.fn(),
};

const mockTenantContext = {
  getTenantId: jest.fn().mockReturnValue('tenant-123'),
};

describe('ProductsService', () => {
  let service: ProductsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: TenantContextService, useValue: mockTenantContext },
      ],
    }).compile();
    service = module.get<ProductsService>(ProductsService);
  });

  it('create() inserts product with status RASCUNHO by default', async () => {
    const dto = { name: 'Blusa', category: 'Blusas', genderTarget: GenderTarget.FEMININO };
    mockPrisma.product.create.mockResolvedValue({
      id: '1',
      ...dto,
      status: ProductStatus.RASCUNHO,
      tenantId: 'tenant-123',
    });

    const result = await service.create(dto);

    expect(mockPrisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: ProductStatus.RASCUNHO }),
      }),
    );
    expect(result.status).toBe(ProductStatus.RASCUNHO);
  });

  it('findOne() with unknown id returns null', async () => {
    mockPrisma.product.findFirst.mockResolvedValue(null);
    const result = await service.findOne('non-existent-id');
    expect(result).toBeNull();
  });

  it('findAll() respects limit max of 100', async () => {
    mockPrisma.$transaction.mockResolvedValue([[], 0]);
    await service.findAll({ page: 1, limit: 999 });

    expect(mockPrisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100 }),
    );
  });

  it('remove() throws NotFoundException when product not found', async () => {
    mockPrisma.product.findFirst.mockResolvedValue(null);
    await expect(service.remove('ghost-id')).rejects.toThrow(NotFoundException);
  });
});
