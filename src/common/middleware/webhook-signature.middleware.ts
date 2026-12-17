import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { NextFunction, Response } from 'express';
import { Redis } from 'ioredis';
import { RawBodyRequest } from './raw-body.middleware';

@Injectable()
export class WebhookSignatureMiddleware implements NestMiddleware {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  async use(req: RawBodyRequest, res: Response, next: NextFunction): Promise<void> {
    // Step 1: Check signature header
    const received = req.headers['x-hub-signature-256'] as string | undefined;
    if (!received) {
      res.status(401).json({ message: 'Missing signature' });
      return;
    }

    // Step 2: Compute expected HMAC and compare with timingSafeEqual
    const secret = process.env.META_APP_SECRET;
    if (!secret) throw new Error('META_APP_SECRET is required');

    const rawBody = (req as RawBodyRequest).rawBody ?? Buffer.alloc(0);
    const expected =
      'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');

    // timingSafeEqual requires buffers of equal length.
    // If received length differs, it's definitely invalid — return 401 immediately.
    const receivedBuf = Buffer.from(received);
    const expectedBuf = Buffer.from(expected);
    if (
      receivedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(receivedBuf, expectedBuf)
    ) {
      res.status(401).json({ message: 'Invalid signature' });
      return;
    }

    // Step 3: Idempotency check via Redis
    let messageId: string | undefined;
    try {
      const parsed = JSON.parse(rawBody.toString('utf8')) as unknown;
      messageId = (parsed as Record<string, unknown> & {
        entry?: Array<{
          changes?: Array<{
            value?: {
              messages?: Array<{ id?: string }>;
            };
          }>;
        }>;
      })?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.id;
    } catch {
      // body may not be JSON (e.g. webhook verification GET), skip idempotency
    }

    if (messageId) {
      const key = `webhook:idempotency:${messageId}`;
      const existing = await this.redis.get(key);
      if (existing) {
        res.status(200).json({ message: 'Duplicate' });
        return;
      }
      await this.redis.set(key, '1', 'EX', 86400); // TTL 24h
    }

    // Step 4: Pass through
    next();
  }
}
