import { Injectable, NestMiddleware } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: { headers: Record<string, string> }, res: { setHeader: (k: string, v: string) => void }, next: () => void) {
    if (!req.headers['x-request-id']) {
      req.headers['x-request-id'] = uuidv4();
    }
    res.setHeader('x-request-id', req.headers['x-request-id']);
    next();
  }
}
