import { createHmac } from 'crypto';
import { Redis } from 'ioredis';
import { NextFunction, Response } from 'express';
import { RawBodyRequest } from './raw-body.middleware';
import { WebhookSignatureMiddleware } from './webhook-signature.middleware';

const APP_SECRET = 'test-secret';

function makeSignature(body: Buffer): string {
  return 'sha256=' + createHmac('sha256', APP_SECRET).update(body).digest('hex');
}

function makeRequest(
  body: Buffer,
  signature?: string,
): Partial<RawBodyRequest> {
  return {
    headers: signature ? { 'x-hub-signature-256': signature } : {},
    rawBody: body,
  };
}

function makeResponse(): { status: jest.Mock; json: jest.Mock } {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  return res;
}

describe('WebhookSignatureMiddleware', () => {
  let middleware: WebhookSignatureMiddleware;
  let mockRedis: { get: jest.Mock; set: jest.Mock };

  beforeEach(() => {
    mockRedis = { get: jest.fn(), set: jest.fn() };
    process.env.META_APP_SECRET = APP_SECRET;
    middleware = new WebhookSignatureMiddleware(mockRedis as unknown as Redis);
  });

  afterEach(() => {
    delete process.env.META_APP_SECRET;
    jest.clearAllMocks();
  });

  it('calls next() for request with valid signature', async () => {
    const body = Buffer.from(
      JSON.stringify({
        entry: [{ changes: [{ value: { messages: [{ id: 'msg-123' }] } }] }],
      }),
    );
    const sig = makeSignature(body);
    const req = makeRequest(body, sig);
    const res = makeResponse();
    const next = jest.fn();

    mockRedis.get.mockResolvedValue(null);
    mockRedis.set.mockResolvedValue('OK');

    await middleware.use(
      req as RawBodyRequest,
      res as unknown as Response,
      next as NextFunction,
    );

    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
    expect(mockRedis.set).toHaveBeenCalledWith(
      'webhook:idempotency:msg-123',
      '1',
      'EX',
      86400,
    );
  });

  it('returns 401 for missing x-hub-signature-256 header', async () => {
    const body = Buffer.from('{}');
    const req = makeRequest(body, undefined);
    const res = makeResponse();
    const next = jest.fn();

    await middleware.use(
      req as RawBodyRequest,
      res as unknown as Response,
      next as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: 'Missing signature' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 for tampered body', async () => {
    const originalBody = Buffer.from('{"entry":[]}');
    const tamperedBody = Buffer.from('{"entry":[],"tampered":true}');
    const sig = makeSignature(originalBody); // signature for the original, not tampered
    const req = makeRequest(tamperedBody, sig);
    const res = makeResponse();
    const next = jest.fn();

    await middleware.use(
      req as RawBodyRequest,
      res as unknown as Response,
      next as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ message: 'Invalid signature' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 200 without calling next() for duplicate message_id', async () => {
    const body = Buffer.from(
      JSON.stringify({
        entry: [{ changes: [{ value: { messages: [{ id: 'dup-456' }] } }] }],
      }),
    );
    const sig = makeSignature(body);
    const req = makeRequest(body, sig);
    const res = makeResponse();
    const next = jest.fn();

    // Simulate already-seen message
    mockRedis.get.mockResolvedValue('1');

    await middleware.use(
      req as RawBodyRequest,
      res as unknown as Response,
      next as NextFunction,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ message: 'Duplicate' });
    expect(next).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
  });
});
