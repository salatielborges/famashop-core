import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../database/prisma.service';
import { BotStep } from './bot-state.types';
import { SessionService } from './session.service';

const futureDate = new Date(Date.now() + 999999999);
const mockSession = {
  id: 'sess-1',
  customerId: 'c1',
  tenantId: 't1',
  state: { step: BotStep.MENU },
  expiresAt: futureDate,
  updatedAt: new Date(),
};

const mockPrisma = {
  whatsappSession: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
};

describe('SessionService', () => {
  let service: SessionService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SessionService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();
    service = module.get<SessionService>(SessionService);
  });

  it('getOrCreate() cria nova sessão com step INICIO se não existe', async () => {
    mockPrisma.whatsappSession.findFirst.mockResolvedValue(null);
    mockPrisma.whatsappSession.create.mockResolvedValue({
      ...mockSession,
      state: { step: BotStep.INICIO },
    });

    const result = await service.getOrCreate('t1', 'c1');

    expect(mockPrisma.whatsappSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ state: expect.objectContaining({ step: BotStep.INICIO }) }),
      }),
    );
    expect(result.state).toMatchObject({ step: BotStep.INICIO });
  });

  it('getOrCreate() retorna sessão existente se não expirou', async () => {
    mockPrisma.whatsappSession.findFirst.mockResolvedValue(mockSession);

    const result = await service.getOrCreate('t1', 'c1');

    expect(mockPrisma.whatsappSession.create).not.toHaveBeenCalled();
    expect(result.id).toBe('sess-1');
  });

  it('update() persiste o novo state no banco', async () => {
    mockPrisma.whatsappSession.update.mockResolvedValue(mockSession);

    await service.update('sess-1', { step: BotStep.CATALOGO, page: 1 });

    expect(mockPrisma.whatsappSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sess-1' },
        data: expect.objectContaining({ state: expect.objectContaining({ step: BotStep.CATALOGO }) }),
      }),
    );
  });

  it('expire() define expiresAt como now()', async () => {
    mockPrisma.whatsappSession.update.mockResolvedValue(mockSession);

    await service.expire('sess-1');

    expect(mockPrisma.whatsappSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ expiresAt: expect.any(Date) }),
      }),
    );
  });
});
