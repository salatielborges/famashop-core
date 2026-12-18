import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GenderTarget } from '@prisma/client';
import { ClaudeService } from './claude.service';
import { ProductAnalysisService } from './product-analysis.service';

const mockClaudeService = {
  chat: jest.fn(),
};

describe('ProductAnalysisService', () => {
  let service: ProductAnalysisService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductAnalysisService,
        { provide: ClaudeService, useValue: mockClaudeService },
      ],
    }).compile();
    service = module.get<ProductAnalysisService>(ProductAnalysisService);
  });

  it('analyze() chama ClaudeService.chat() com mensagem contendo a URL da imagem', async () => {
    const validJson = JSON.stringify({
      name: 'Blusa Floral',
      category: 'Blusa',
      description: 'Blusa floral verão',
      genderTarget: 'FEMININO',
    });
    mockClaudeService.chat.mockResolvedValue(validJson);

    await service.analyze('https://example.com/product.jpg');

    expect(mockClaudeService.chat).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ content: expect.stringContaining('https://example.com/product.jpg') }),
      ]),
      expect.objectContaining({ model: 'claude-sonnet-5-5' }),
    );
  });

  it('analyze() parseia JSON retornado pelo Claude e retorna ProductAnalysis', async () => {
    const validJson = JSON.stringify({
      name: 'Calça Jeans',
      category: 'Calça',
      description: 'Calça jeans feminina slim',
      genderTarget: 'FEMININO',
    });
    mockClaudeService.chat.mockResolvedValue(validJson);

    const result = await service.analyze('https://example.com/jeans.jpg');

    expect(result).toEqual({
      name: 'Calça Jeans',
      category: 'Calça',
      description: 'Calça jeans feminina slim',
      genderTarget: GenderTarget.FEMININO,
    });
  });

  it('analyze() lança BadRequestException se Claude retornar JSON inválido', async () => {
    mockClaudeService.chat.mockResolvedValue('isso não é json válido');
    await expect(service.analyze('https://example.com/img.jpg')).rejects.toThrow(BadRequestException);
  });
});
