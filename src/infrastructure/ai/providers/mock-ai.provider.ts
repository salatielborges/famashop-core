import { Injectable, Logger } from '@nestjs/common';
import {
  AIProvider,
  AudioInput,
  DetectedProduct,
  VideoFrameInput,
} from '../ai-provider.interface';

const MOCK_PRODUCTS: DetectedProduct[] = [
  { price: 49.9, quantity: 5, imageBase64: null, confidence: 0.92, rawText: 'R$ 49,90 5 unidades' },
  { price: 89.9, quantity: 3, imageBase64: null, confidence: 0.88, rawText: 'R$ 89,90 3 unidades' },
  { price: 129.9, quantity: 1, imageBase64: null, confidence: 0.95, rawText: 'R$ 129,90 1 unidade' },
];

@Injectable()
export class MockAIProvider implements AIProvider {
  private readonly logger = new Logger(MockAIProvider.name);
  private callCount = 0;

  async analyzeFrame(frame: VideoFrameInput): Promise<DetectedProduct | null> {
    this.callCount++;
    if (this.callCount % 5 !== 0) return null;

    const product = MOCK_PRODUCTS[this.callCount % MOCK_PRODUCTS.length];
    this.logger.debug(`[MOCK] Product detected in frame: R$ ${product.price}`);
    return { ...product, imageBase64: frame.frameBase64 };
  }

  async analyzeAudio(
    _audio: AudioInput,
  ): Promise<{ price: number | null; quantity: number | null; rawText: string }> {
    const product = MOCK_PRODUCTS[this.callCount % MOCK_PRODUCTS.length];
    return {
      price: product.price,
      quantity: product.quantity,
      rawText: product.rawText ?? '',
    };
  }

  async detectProduct(
    frame: VideoFrameInput,
    audio: AudioInput,
  ): Promise<DetectedProduct | null> {
    const frameResult = await this.analyzeFrame(frame);
    if (!frameResult) return null;

    const audioResult = await this.analyzeAudio(audio);
    return {
      price: audioResult.price ?? frameResult.price,
      quantity: audioResult.quantity ?? frameResult.quantity,
      imageBase64: frame.frameBase64,
      confidence: frameResult.confidence,
      rawText: audioResult.rawText,
    };
  }
}
