import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AiController } from './ai.controller';
import { ClaudeService } from './claude.service';
import { ProductAnalysisService } from './product-analysis.service';

@Module({
  imports: [ConfigModule],
  controllers: [AiController],
  providers: [ClaudeService, ProductAnalysisService],
  exports: [ClaudeService, ProductAnalysisService],
})
export class AiModule {}
