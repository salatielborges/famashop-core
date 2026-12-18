import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../database/prisma.service';
import { CustomerService } from './customer.service';

const mockPrisma = {
  customer: {
    upsert: jest.fn(),
  },
};

describe('CustomerService', () => {
  let service: CustomerService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    service = module.get<CustomerService>(CustomerService);
  });

  it('upsert() cria novo Customer se phone não existe para o tenant', async () => {
    const customer = { id: 'c1', tenantId: 't1', phone: '5562999', name: 'João' };
    mockPrisma.customer.upsert.mockResolvedValue(customer);

    const result = await service.upsert('t1', '5562999', 'João');

    expect(mockPrisma.customer.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId_phone: { tenantId: 't1', phone: '5562999' } },
        create: expect.objectContaining({ tenantId: 't1', phone: '5562999', name: 'João' }),
      }),
    );
    expect(result).toEqual(customer);
  });

  it('upsert() retorna Customer existente se phone já existe (upsert idempotente)', async () => {
    const existing = { id: 'c1', tenantId: 't1', phone: '5562999', name: 'João' };
    mockPrisma.customer.upsert.mockResolvedValue(existing);

    const result = await service.upsert('t1', '5562999');

    expect(result.id).toBe('c1');
  });

  it('upsert() atualiza o name se fornecido e diferente', async () => {
    mockPrisma.customer.upsert.mockResolvedValue({ id: 'c1', name: 'João Novo' });

    await service.upsert('t1', '5562999', 'João Novo');

    expect(mockPrisma.customer.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ name: 'João Novo' }) }),
    );
  });
});
