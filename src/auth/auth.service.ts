import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Plan, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { Response } from 'express';
import { randomUUID } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './strategies/jwt.strategy';

export interface UserPublic {
  id: string;
  email: string;
  role: string;
  tenantId: string | null;
}

const REFRESH_COOKIE_NAME = 'refresh_token';
const BCRYPT_ROUNDS = 12;
const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days in seconds

function toUserPublic(user: {
  id: string;
  email: string;
  role: Role;
  tenantId: string | null;
}): UserPublic {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
  };
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {
    if (!process.env.JWT_REFRESH_SECRET) {
      throw new Error('JWT_REFRESH_SECRET environment variable is required but not set');
    }
  }

  async register(dto: RegisterDto): Promise<{ user: UserPublic }> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already in use');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const tenantId = randomUUID();
    const userId = randomUUID();
    const slugBase = slugify(dto.name) || 'store';
    const slug = `${slugBase}-${tenantId.slice(0, 8)}`;

    // Create tenant and user in a transaction
    const user = await this.prisma.$transaction(async (tx) => {
      await tx.tenant.create({
        data: {
          id: tenantId,
          slug,
          name: dto.name,
          whatsappNumber: `pending-${tenantId}`,
          plan: Plan.BASIC,
        },
      });

      return tx.user.create({
        data: {
          id: userId,
          email: dto.email,
          passwordHash,
          role: Role.OWNER,
          tenantId,
        },
      });
    });

    return { user: toUserPublic(user) };
  }

  async login(
    dto: LoginDto,
    res: Response,
  ): Promise<{ access_token: string; user: UserPublic }> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Edge case: corrupted data — non-SUPER_ADMIN without tenantId
    if (user.role !== Role.SUPER_ADMIN && user.tenantId === null) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const { accessToken, refreshToken, refreshJti, family } =
      await this.mintTokenPair(user.id, user.tenantId, user.role);

    // Persist refresh token (new family)
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        jti: refreshJti,
        family,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      },
    });

    this.setRefreshCookie(res, refreshToken);

    return { access_token: accessToken, user: toUserPublic(user) };
  }

  async refresh(
    rawRefreshToken: string,
    res: Response,
  ): Promise<{ access_token: string }> {
    // Verify signature
    let payload: { sub: string; jti: string; tenantId: string | null; role: string };
    try {
      payload = await this.jwtService.verifyAsync<{
        sub: string;
        jti: string;
        tenantId: string | null;
        role: string;
      }>(rawRefreshToken, {
        secret: process.env.JWT_REFRESH_SECRET,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Find token in DB
    const stored = await this.prisma.refreshToken.findUnique({
      where: { jti: payload.jti },
    });

    if (!stored) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: token was already revoked → revoke entire family
    if (stored.revokedAt !== null) {
      await this.prisma.refreshToken.updateMany({
        where: { family: stored.family },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Expired check
    if (stored.expiresAt < new Date()) {
      await this.prisma.refreshToken.delete({ where: { id: stored.id } });
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Revoke old token
    await this.prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    // Mint new token pair (same family = rotation chain)
    const { accessToken, refreshToken, refreshJti } = await this.mintTokenPair(
      payload.sub,
      payload.tenantId,
      payload.role,
      stored.family,
    );

    // Store new refresh token
    await this.prisma.refreshToken.create({
      data: {
        userId: stored.userId,
        jti: refreshJti,
        family: stored.family,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      },
    });

    this.setRefreshCookie(res, refreshToken);

    return { access_token: accessToken };
  }

  async logout(rawRefreshToken: string, res: Response): Promise<void> {
    try {
      const payload = await this.jwtService.verifyAsync<{ jti: string }>(
        rawRefreshToken,
        { secret: process.env.JWT_REFRESH_SECRET },
      );

      await this.prisma.refreshToken.updateMany({
        where: { jti: payload.jti, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // If token is invalid/expired, just clear the cookie — no error exposed
    }

    res.clearCookie(REFRESH_COOKIE_NAME);
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  private async mintTokenPair(
    userId: string,
    tenantId: string | null,
    role: string,
    existingFamily?: string,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    refreshJti: string;
    family: string;
  }> {
    const accessJti = randomUUID();
    const refreshJti = randomUUID();
    const family = existingFamily ?? randomUUID();

    if (tenantId === undefined) {
      throw new Error('tenantId must be string or null, never undefined');
    }

    const jwtPayload: JwtPayload = {
      sub: userId,
      tenantId,
      role,
      jti: accessJti,
    };

    const accessToken = await this.jwtService.signAsync(jwtPayload, {
      expiresIn: ACCESS_TOKEN_TTL,
    });

    const refreshPayload = {
      sub: userId,
      tenantId,
      role,
      jti: refreshJti,
    };

    const refreshToken = await this.jwtService.signAsync(refreshPayload, {
      secret: process.env.JWT_REFRESH_SECRET,
      expiresIn: `${REFRESH_TOKEN_TTL_SECONDS}s`,
    });

    return { accessToken, refreshToken, refreshJti, family };
  }

  private setRefreshCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
    });
  }
}
