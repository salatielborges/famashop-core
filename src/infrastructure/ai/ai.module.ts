import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_PROVIDER } from './ai-provider.interface';
import { MockAIProvider } from './providers/mock-ai.provider';
import { AIService } from './ai.service';

@Global()
@Module({
  providers: [
    {
      provide: AI_PROVIDER,
      useFactory: (configService: ConfigService) => {
        const provider = configService.get<string>('ai.provider');
        switch (provider) {
          case 'mock':
          default:
            return new MockAIProvider();
        }
      },
      inject: [ConfigService],
    },
    AIService,
  ],
  exports: [AIService],
})
export class AIModule {}
