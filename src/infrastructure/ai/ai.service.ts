import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AI_PROVIDER,
  AIAnalysisEvent,
  AIProvider,
  AudioInput,
  VideoFrameInput,
} from './ai-provider.interface';

@Injectable()
export class AIService {
  private readonly logger = new Logger(AIService.name);

  constructor(@Inject(AI_PROVIDER) private readonly provider: AIProvider) {}

  async processLiveFrame(
    liveId: string,
    tenantId: string,
    frame: VideoFrameInput,
    audio: AudioInput,
  ): Promise<AIAnalysisEvent> {
    try {
      const detected = await this.provider.detectProduct(frame, audio);

      if (!detected) {
        return { type: 'NO_PRODUCT', liveId, tenantId, data: null, timestamp: new Date() };
      }

      this.logger.log(
        `[AI] Product detected — live: ${liveId} price: R$ ${detected.price} qty: ${detected.quantity} confidence: ${detected.confidence}`,
      );

      return { type: 'PRODUCT_DETECTED', liveId, tenantId, data: detected, timestamp: new Date() };
    } catch (err) {
      this.logger.error('[AI] Error processing frame', err);
      return { type: 'ERROR', liveId, tenantId, data: null, timestamp: new Date() };
    }
  }
}
