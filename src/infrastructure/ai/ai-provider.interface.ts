export interface DetectedProduct {
  price: number;
  quantity: number | null;
  imageBase64: string | null;
  confidence: number;
  rawText: string | null;
}

export interface AIAnalysisEvent {
  type: 'PRODUCT_DETECTED' | 'NO_PRODUCT' | 'ERROR';
  liveId: string;
  tenantId: string;
  data: DetectedProduct | null;
  timestamp: Date;
}

export interface VideoFrameInput {
  frameBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface AudioInput {
  audioBase64: string;
  mimeType: 'audio/webm' | 'audio/wav' | 'audio/mp4';
  durationMs: number;
}

export interface AIProvider {
  analyzeFrame(frame: VideoFrameInput): Promise<DetectedProduct | null>;
  analyzeAudio(audio: AudioInput): Promise<{ price: number | null; quantity: number | null; rawText: string }>;
  detectProduct(frame: VideoFrameInput, audio: AudioInput): Promise<AIAnalysisEvent['data']>;
}

export const AI_PROVIDER = Symbol('AIProvider');
