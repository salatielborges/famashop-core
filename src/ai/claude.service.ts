import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';

export interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ClaudeOptions {
  model?: string;
  maxTokens?: number;
  system?: string;
}

@Injectable()
export class ClaudeService implements OnModuleInit {
  private readonly logger = new Logger(ClaudeService.name);
  private client!: AnthropicVertex;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const projectId = this.config.getOrThrow<string>('GCP_PROJECT_ID');
    const region = this.config.get<string>('GCP_REGION', 'global');

    this.client = new AnthropicVertex({ projectId, region });
    this.logger.log(`Claude client ready (project=${projectId}, region=${region})`);
  }

  async chat(messages: ClaudeMessage[], options: ClaudeOptions = {}): Promise<string> {
    const {
      model = this.config.get<string>('CLAUDE_MODEL', 'claude-sonnet-5-5'),
      maxTokens = 4096,
      system,
    } = options;

    const response = await this.client.messages.create({
      model,
      max_tokens: maxTokens,
      ...(system ? { system } : {}),
      messages,
    });

    for (const block of response.content) {
      if (block.type === 'text') return block.text;
    }
    return '';
  }

  async complete(prompt: string, options: ClaudeOptions = {}): Promise<string> {
    return this.chat([{ role: 'user', content: prompt }], options);
  }
}
