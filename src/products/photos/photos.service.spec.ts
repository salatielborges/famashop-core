import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../database/prisma.service';
import { TenantContextService } from '../../tenant/tenant-context.service';
import { PhotosService } from './photos.service';

const mockTx = {
  productPhoto: {
    updateMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
};

const mockPrisma = {
  productPhoto: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
  },
  $transaction: jest.fn(),
};

const mockTenantContext = {
  getTenantId: jest.fn().mockReturnValue('tenant-123'),
};

describe('PhotosService', () => {
  let service: PhotosService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PhotosService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: TenantContextService, useValue: mockTenantContext },
      ],
    }).compile();
    service = module.get<PhotosService>(PhotosService);
  });

  it('create() com isPrimary=true desmarca fotos primárias anteriores do mesmo produto', async () => {
    const createdPhoto = { id: 'photo-1', productId: 'prod-1', isPrimary: true };
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockTx) => Promise<unknown>) => {
      mockTx.productPhoto.updateMany.mockResolvedValue({ count: 1 });
      mockTx.productPhoto.create.mockResolvedValue(createdPhoto);
      return fn(mockTx);
    });

    await service.create('prod-1', { isPrimary: true, rawUrl: 'https://example.com/img.jpg' });

    expect(mockPrisma.$transaction).toHaveBeenCalled();
    expect(mockTx.productPhoto.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ productId: 'prod-1', isPrimary: true }) }),
    );
  });

  it('setPrimary() usa transação — updateMany + update no mesmo tx', async () => {
    const photo = { id: 'photo-2', productId: 'prod-1', isPrimary: false };
    mockPrisma.productPhoto.findFirst.mockResolvedValue(photo);
    const updatedPhoto = { ...photo, isPrimary: true };
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: typeof mockTx) => Promise<unknown>) => {
      mockTx.productPhoto.updateMany.mockResolvedValue({ count: 0 });
      mockTx.productPhoto.update.mockResolvedValue(updatedPhoto);
      return fn(mockTx);
    });

    const result = await service.setPrimary('photo-2');

    expect(mockPrisma.$transaction).toHaveBeenCalled();
    expect(mockTx.productPhoto.updateMany).toHaveBeenCalled();
    expect(mockTx.productPhoto.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isPrimary: true } }),
    );
    expect(result).toEqual(updatedPhoto);
  });

  it('findAll() retorna apenas fotos do produto informado', async () => {
    const photos = [{ id: 'p1', productId: 'prod-1' }];
    mockPrisma.productPhoto.findMany.mockResolvedValue(photos);

    const result = await service.findAll('prod-1');

    expect(mockPrisma.productPhoto.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ productId: 'prod-1' }) }),
    );
    expect(result).toEqual(photos);
  });
});
