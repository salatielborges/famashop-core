import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@Injectable()
export class RawBodyMiddleware implements NestMiddleware {
  use(req: RawBodyRequest, _res: Response, next: NextFunction): void {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      req.rawBody = Buffer.concat(chunks);
      next();
    });
    req.on('error', (err) => next(err));
  }
}
