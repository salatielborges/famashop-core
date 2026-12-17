import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

export interface JwtPayload {
  sub: string;
  tenantId: string | null;
  role: string;
  jti: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET environment variable is required but not set');
    }
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  validate(payload: unknown): JwtPayload {
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('sub' in payload) ||
      !('jti' in payload) ||
      !('role' in payload) ||
      !('tenantId' in payload)
    ) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const p = payload as Record<string, unknown>;

    if (typeof p.sub !== 'string' || typeof p.jti !== 'string' || typeof p.role !== 'string') {
      throw new UnauthorizedException('Invalid token claims');
    }

    // tenantId must be explicitly string or null — never undefined
    if (p.tenantId !== null && typeof p.tenantId !== 'string') {
      throw new UnauthorizedException('Invalid tenantId claim in token');
    }

    return {
      sub: p.sub,
      tenantId: p.tenantId as string | null,
      role: p.role,
      jti: p.jti,
    };
  }
}
