import { HttpService } from '@nestjs/axios';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { of } from 'rxjs';
import { WhatsappApiService } from './whatsapp-api.service';

const mockHttpService = {
  post: jest.fn(),
};

const mockConfig = {
  getOrThrow: jest.fn((key: string) => {
    if (key === 'WHATSAPP_PHONE_NUMBER_ID') return 'phone-123';
    if (key === 'WHATSAPP_API_TOKEN') return 'token-abc';
    return '';
  }),
};

describe('WhatsappApiService', () => {
  let service: WhatsappApiService;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockHttpService.post.mockReturnValue(of({ data: { messages: [{ id: 'msg1' }] } }));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WhatsappApiService,
        { provide: HttpService, useValue: mockHttpService },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();
    service = module.get<WhatsappApiService>(WhatsappApiService);
  });

  it('sendText() faz POST para a URL correta com body e authorization header', async () => {
    await service.sendText('5562999887766', 'Olá!');

    expect(mockHttpService.post).toHaveBeenCalledWith(
      expect.stringContaining('phone-123/messages'),
      expect.objectContaining({ type: 'text', to: '5562999887766' }),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token-abc' }) }),
    );
  });

  it('sendList() envia payload do tipo interactive com sections', async () => {
    const sections = [{ title: 'Produtos', rows: [{ id: '1', title: 'Blusa' }] }];
    await service.sendList('5562999887766', 'Catálogo', 'Escolha um produto', 'Ver', sections);

    expect(mockHttpService.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        type: 'interactive',
        interactive: expect.objectContaining({ type: 'list' }),
      }),
      expect.any(Object),
    );
  });

  it('sendText() não lança se axios retornar 200', async () => {
    await expect(service.sendText('5562', 'msg')).resolves.not.toThrow();
  });
});
