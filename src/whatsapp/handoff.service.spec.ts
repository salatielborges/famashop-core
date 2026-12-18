import { Test, TestingModule } from '@nestjs/testing';
import { HandoffStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { HandoffService } from './handoff.service';

const mockHandoff = {
  id: 'h1',
  tenantId: 't1',
  customerId: 'c1',
  orderId: null,
  sellerId: null,
  status: HandoffStatus.AGUARDANDO,
  createdAt: new Date(),
  resolvedAt: null,
};

const mockPrisma = {
  handoff: {
    create: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
  },
};

describe('HandoffService', () => {
  let service: HandoffService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HandoffService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    service = module.get<HandoffService>(HandoffService);
  });

  it('create() cria handoff com status AGUARDANDO', async () => {
    mockPrisma.handoff.create.mockResolvedValue(mockHandoff);

    const result = await service.create('t1', 'c1');

    expect(mockPrisma.handoff.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: HandoffStatus.AGUARDANDO, tenantId: 't1', customerId: 'c1' }),
      }),
    );
    expect(result.status).toBe(HandoffStatus.AGUARDANDO);
  });

  it('accept() verifica tenant antes de atualizar status para EM_ATENDIMENTO', async () => {
    mockPrisma.handoff.findFirst.mockResolvedValue(mockHandoff);
    const updated = { ...mockHandoff, status: HandoffStatus.EM_ATENDIMENTO, sellerId: 'seller1' };
    mockPrisma.handoff.update.mockResolvedValue(updated);

    const result = await service.accept('h1', 't1', 'seller1');

    expect(mockPrisma.handoff.findFirst).toHaveBeenCalledWith({ where: { id: 'h1', tenantId: 't1' } });
    expect(mockPrisma.handoff.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'h1' },
        data: expect.objectContaining({ status: HandoffStatus.EM_ATENDIMENTO, sellerId: 'seller1' }),
      }),
    );
    expect(result.status).toBe(HandoffStatus.EM_ATENDIMENTO);
  });

  it('accept() lança NotFoundException se handoff não pertence ao tenant', async () => {
    mockPrisma.handoff.findFirst.mockResolvedValue(null);

    await expect(service.accept('h1', 'outro-tenant', 'seller1')).rejects.toThrow('Handoff não encontrado');
    expect(mockPrisma.handoff.update).not.toHaveBeenCalled();
  });

  it('resolve() verifica tenant antes de atualizar status para RESOLVIDO', async () => {
    mockPrisma.handoff.findFirst.mockResolvedValue(mockHandoff);
    const resolved = { ...mockHandoff, status: HandoffStatus.RESOLVIDO, resolvedAt: new Date() };
    mockPrisma.handoff.update.mockResolvedValue(resolved);

    const result = await service.resolve('h1', 't1');

    expect(mockPrisma.handoff.findFirst).toHaveBeenCalledWith({ where: { id: 'h1', tenantId: 't1' } });
    expect(mockPrisma.handoff.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'h1' },
        data: expect.objectContaining({ status: HandoffStatus.RESOLVIDO, resolvedAt: expect.any(Date) }),
      }),
    );
    expect(result.resolvedAt).toBeTruthy();
  });

  it('listPending() retorna apenas handoffs AGUARDANDO do tenant', async () => {
    mockPrisma.handoff.findMany.mockResolvedValue([mockHandoff]);

    const result = await service.listPending('t1');

    expect(mockPrisma.handoff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 't1', status: HandoffStatus.AGUARDANDO }),
      }),
    );
    expect(result).toHaveLength(1);
  });
});
