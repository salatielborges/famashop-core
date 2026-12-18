import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { VariantsService } from './variants.service';

const mockPrisma = {
  productVariant: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
};

const mockTenantContext = {
  getTenantId: jest.fn().mockReturnValue('tenant-123'),
};

describe('VariantsService', () => {
  let service: VariantsService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VariantsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: TenantContextService, useValue: mockTenantContext },
      ],
    }).compile();
    service = module.get<VariantsService>(VariantsService);
  });

  it('create() lança ConflictException em variante duplicada (productId+color+size)', async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '5.0.0',
    });
    mockPrisma.productVariant.create.mockRejectedValue(p2002);

    await expect(
      service.create('prod-1', { color: 'Azul', size: 'P' }),
    ).rejects.toThrow(ConflictException);
  });

  it('findAll() retorna apenas variantes do produto informado', async () => {
    const variants = [{ id: 'v1', productId: 'prod-1' }];
    mockPrisma.productVariant.findMany.mockResolvedValue(variants);

    const result = await service.findAll('prod-1');

    expect(mockPrisma.productVariant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ productId: 'prod-1' }) }),
    );
    expect(result).toEqual(variants);
  });

  it('remove() lança NotFoundException se variante não existe', async () => {
    mockPrisma.productVariant.findFirst.mockResolvedValue(null);
    await expect(service.remove('ghost-id')).rejects.toThrow(NotFoundException);
  });
});
