import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { Response } from 'express';
import { PrismaModule } from '../database/prisma.module';
import { TenantContextService } from '../tenant/tenant-context.service';
import { TenantModule } from '../tenant/tenant.module';
import { UsersModule } from '../users/users.module';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

// Load env for test
import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../../.env') });

// Shared Prisma client for test setup/teardown (bypass tenant middleware)
const prismaClient = new PrismaClient({
  datasources: {
    db: { url: process.env.DATABASE_URL },
  },
});

function makeMockResponse(): Response {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  } as unknown as Response;
}

async function cleanupEmail(email: string): Promise<void> {
  const user = await prismaClient.$queryRaw<{ id: string; tenant_id: string | null }[]>`
    SELECT id, tenant_id FROM famashop.users WHERE email = ${email}
  `;
  if (user.length > 0) {
    const uid = user[0].id;
    const tid = user[0].tenant_id;
    await prismaClient.$executeRaw`DELETE FROM famashop.refresh_tokens WHERE user_id = ${uid}`;
    await prismaClient.$executeRaw`DELETE FROM famashop.users WHERE id = ${uid}`;
    if (tid) {
      await prismaClient.$executeRaw`DELETE FROM famashop.tenants WHERE id = ${tid}`;
    }
  }
}

describe('AuthService', () => {
  let authService: AuthService;
  let jwtService: JwtService;
  let tenantCtx: TenantContextService;

  /**
   * Wraps a callback in null (super-admin) tenant context,
   * mimicking what @SkipTenant() + TenantInterceptor does in real requests.
   */
  function runAsNullTenant<T>(fn: () => Promise<T>): Promise<T> {
    return tenantCtx.run(null, fn);
  }

  beforeAll(async () => {
    await prismaClient.$connect();

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        TenantModule,
        PrismaModule,
        UsersModule,
        JwtModule.register({
          secret: process.env.JWT_SECRET,
          signOptions: { expiresIn: '15m' },
        }),
      ],
      providers: [AuthService, UsersService],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    jwtService = module.get<JwtService>(JwtService);
    tenantCtx = module.get<TenantContextService>(TenantContextService);
  });

  afterAll(async () => {
    await prismaClient.$disconnect();
  });

  // ─── register ───────────────────────────────────────────────────────────────

  describe('register', () => {
    const testEmail = `test-register-${Date.now()}@famashop.test`;

    afterEach(async () => {
      await cleanupEmail(testEmail);
    });

    it('hashes password with bcrypt on register (cost >= 12)', async () => {
      const result = await runAsNullTenant(() =>
        authService.register({
          email: testEmail,
          password: 'Password123!',
          name: 'Test Store',
        }),
      );

      expect(result.user.email).toBe(testEmail);
      expect(result.user.role).toBe(Role.OWNER);
      expect(result.user.tenantId).not.toBeNull();

      // Verify hash stored in DB
      const rows = await prismaClient.$queryRaw<{ password_hash: string }[]>`
        SELECT password_hash FROM famashop.users WHERE email = ${testEmail}
      `;
      expect(rows.length).toBe(1);
      const hash = rows[0].password_hash;
      expect(bcrypt.getRounds(hash)).toBeGreaterThanOrEqual(12);
    });

    it('throws ConflictException when email already exists', async () => {
      await runAsNullTenant(() =>
        authService.register({
          email: testEmail,
          password: 'Password123!',
          name: 'Test Store',
        }),
      );

      await expect(
        runAsNullTenant(() =>
          authService.register({
            email: testEmail,
            password: 'Password456!',
            name: 'Another Store',
          }),
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  // ─── login ──────────────────────────────────────────────────────────────────

  describe('login', () => {
    const testEmail = `test-login-${Date.now()}@famashop.test`;
    const testPassword = 'LoginTest99!';

    beforeEach(async () => {
      await runAsNullTenant(() =>
        authService.register({
          email: testEmail,
          password: testPassword,
          name: 'Login Test Store',
        }),
      );
    });

    afterEach(async () => {
      await cleanupEmail(testEmail);
    });

    it('returns access_token on valid login', async () => {
      const res = makeMockResponse();
      const result = await runAsNullTenant(() =>
        authService.login({ email: testEmail, password: testPassword }, res),
      );

      expect(result.access_token).toBeDefined();
      expect(typeof result.access_token).toBe('string');

      // Verify payload
      const payload = jwtService.decode(result.access_token) as {
        sub: string;
        tenantId: string | null;
        role: string;
        jti: string;
      };
      expect(typeof payload.sub).toBe('string');
      // tenantId must be defined (string or null, not undefined)
      expect(payload.tenantId).not.toBeUndefined();
      expect(typeof payload.jti).toBe('string');
    });

    it('throws UnauthorizedException on wrong password', async () => {
      const res = makeMockResponse();
      await expect(
        runAsNullTenant(() =>
          authService.login({ email: testEmail, password: 'WrongPassword!' }, res),
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('throws UnauthorizedException on unknown email', async () => {
      const res = makeMockResponse();
      await expect(
        runAsNullTenant(() =>
          authService.login(
            { email: 'nonexistent@example.com', password: 'SomePass1!' },
            res,
          ),
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  // ─── refresh token rotation ──────────────────────────────────────────────────

  describe('refresh token rotation', () => {
    const testEmail = `test-refresh-${Date.now()}@famashop.test`;
    const testPassword = 'RefreshTest99!';

    beforeEach(async () => {
      await runAsNullTenant(() =>
        authService.register({
          email: testEmail,
          password: testPassword,
          name: 'Refresh Test Store',
        }),
      );
    });

    afterEach(async () => {
      await cleanupEmail(testEmail);
    });

    it('rejects second use of same refresh token (rotation detects reuse)', async () => {
      // Login to get initial refresh token
      const loginRes = makeMockResponse();
      await runAsNullTenant(() =>
        authService.login({ email: testEmail, password: testPassword }, loginRes),
      );

      const cookieMock = loginRes.cookie as jest.MockedFunction<typeof loginRes.cookie>;
      const firstRefreshToken = cookieMock.mock.calls[0][1] as string;

      // First use: OK — produces new refresh token
      const refreshRes1 = makeMockResponse();
      const result1 = await runAsNullTenant(() =>
        authService.refresh(firstRefreshToken, refreshRes1),
      );
      expect(result1.access_token).toBeDefined();

      // Second use of same (now-revoked) token: should fail
      const refreshRes2 = makeMockResponse();
      await expect(
        runAsNullTenant(() => authService.refresh(firstRefreshToken, refreshRes2)),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('revokes entire token family on refresh token reuse', async () => {
      // Login
      const loginRes = makeMockResponse();
      await runAsNullTenant(() =>
        authService.login({ email: testEmail, password: testPassword }, loginRes),
      );

      const cookieMock = loginRes.cookie as jest.MockedFunction<typeof loginRes.cookie>;
      const firstRefreshToken = cookieMock.mock.calls[0][1] as string;

      // Legitimate rotation: use token once
      const refreshRes1 = makeMockResponse();
      await runAsNullTenant(() => authService.refresh(firstRefreshToken, refreshRes1));

      const refreshCookieMock1 = refreshRes1.cookie as jest.MockedFunction<
        typeof refreshRes1.cookie
      >;
      const secondRefreshToken = refreshCookieMock1.mock.calls[0][1] as string;

      // Reuse the original (already-revoked) token → entire family should be revoked
      const refreshRes2 = makeMockResponse();
      await expect(
        runAsNullTenant(() => authService.refresh(firstRefreshToken, refreshRes2)),
      ).rejects.toThrow(UnauthorizedException);

      // The legitimately-rotated token should now also be revoked
      const refreshRes3 = makeMockResponse();
      await expect(
        runAsNullTenant(() => authService.refresh(secondRefreshToken, refreshRes3)),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  // ─── corrupted data ──────────────────────────────────────────────────────────

  describe('corrupted data', () => {
    it('returns 401 for user with role != SUPER_ADMIN and tenantId = null', async () => {
      const corruptEmail = `corrupt-${Date.now()}@famashop.test`;
      const corruptPassword = 'Corrupt99!';
      const corruptHash = await bcrypt.hash(corruptPassword, 12);

      // Insert a user without tenantId but with OWNER role (corrupted state)
      await prismaClient.$executeRaw`
        INSERT INTO famashop.users (id, email, password_hash, role, tenant_id, is_available, created_at)
        VALUES (
          gen_random_uuid(),
          ${corruptEmail},
          ${corruptHash},
          'OWNER',
          NULL,
          false,
          NOW()
        )
      `;

      try {
        const res = makeMockResponse();
        await expect(
          runAsNullTenant(() =>
            authService.login({ email: corruptEmail, password: corruptPassword }, res),
          ),
        ).rejects.toThrow(UnauthorizedException);
      } finally {
        await prismaClient.$executeRaw`DELETE FROM famashop.users WHERE email = ${corruptEmail}`;
      }
    });
  });
});
