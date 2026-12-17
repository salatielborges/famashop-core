import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ClaudeService } from './claude.service';

const mockCreate = jest.fn().mockResolvedValue({
  content: [{ type: 'text', text: 'mocked response' }],
  stop_reason: 'end_turn',
});

jest.mock('@anthropic-ai/vertex-sdk', () => ({
  AnthropicVertex: jest.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}));

describe('ClaudeService', () => {
  let service: ClaudeService;
  let configService: jest.Mocked<ConfigService>;

  beforeEach(async () => {
    configService = {
      getOrThrow: jest.fn((key: string) => {
        if (key === 'GCP_PROJECT_ID') return 'test-project';
        throw new Error(`Missing config: ${key}`);
      }),
      get: jest.fn((key: string, defaultValue?: string) => {
        const map: Record<string, string> = {
          GCP_REGION: 'global',
          CLAUDE_MODEL: 'claude-sonnet-5-5',
        };
        return map[key] ?? defaultValue;
      }),
    } as unknown as jest.Mocked<ConfigService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ClaudeService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    service = module.get<ClaudeService>(ClaudeService);
    service.onModuleInit();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('complete() returns text from Claude response', async () => {
    const result = await service.complete('Hello');
    expect(result).toBe('mocked response');
  });

  it('chat() forwards messages and options to the client', async () => {
    const result = await service.chat(
      [{ role: 'user', content: 'Test' }],
      { system: 'You are a helpful assistant', maxTokens: 1024 },
    );
    expect(result).toBe('mocked response');
  });
});
