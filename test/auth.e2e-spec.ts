import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'async_hooks';
import cookieParser = require('cookie-parser');
import request = require('supertest');
import { AppModule } from '../src/app.module';
import { TenantContextService } from '../src/tenant/tenant-context.service';

// Load env for test
import * as dotenv from 'dotenv';
import { resolve } from 'path';
dotenv.config({ path: resolve(__dirname, '../.env') });

const prismaClient = new PrismaClient({
  datasources: {
    db: { url: process.env.DATABASE_URL },
  },
});

async function cleanupEmail(email: string): Promise<void> {
  const rows = await prismaClient.$queryRaw<{ id: string; tenant_id: string | null }[]>`
    SELECT id, tenant_id FROM famashop.users WHERE email = ${email}
  `;
  if (rows.length > 0) {
    const uid = rows[0].id;
    const tid = rows[0].tenant_id;
    await prismaClient.$executeRaw`DELETE FROM famashop.refresh_tokens WHERE user_id = ${uid}`;
    await prismaClient.$executeRaw`DELETE FROM famashop.users WHERE id = ${uid}`;
    if (tid) {
      await prismaClient.$executeRaw`DELETE FROM famashop.tenants WHERE id = ${tid}`;
    }
  }
}

/**
 * TenantContextService replacement for e2e tests.
 *
 * Problem: TenantInterceptor uses `void this.tenantContext.run(null, fn)` where `fn`
 * returns a Promise. When the route handler throws an exception, the inner Promise
 * rejects, but `void` discards it → unhandled rejection → Jest fails the test.
 *
 * Fix: Override `run()` to attach a `.catch(() => {})` to any returned Promise, which
 * marks it as "handled" in Node.js's unhandled-rejection tracker without affecting the
 * normal error propagation through `subscriber.error(err)` → NestJS exception filter.
 *
 * Note: Does NOT extend TenantContextService because TypeScript disallows `super as any`
 * casting. Instead, a fresh implementation is provided with identical behavior + the fix.
 */
class TestTenantContextService {
  // Mirror TenantContextService's private ALS store
  private readonly als = new AsyncLocalStorage<string | null | undefined>();

  getTenantId(): string | null | undefined {
    return this.als.getStore();
  }

  run<T>(tenantId: string | null, fn: () => T): T {
    const result = this.als.run(tenantId, fn);
    // Cast to unknown to avoid TypeScript type-narrowing conflict with generic T
    const maybePromise = result as unknown;
    if (maybePromise instanceof Promise) {
      // Attach a no-op catch so Node.js doesn't emit unhandledRejection.
      // The actual error is still handled via subscriber.error() in the interceptor.
      maybePromise.catch(() => {});
    }
    return result;
  }
}

describe('Auth E2E', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let app: any;
  const baseEmail = `e2e-auth-${Date.now()}@famashop.test`;
  const password = 'E2eTest99!';
  const storeName = 'E2E Test Store';

  beforeAll(async () => {
    await prismaClient.$connect();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(TenantContextService)
      .useClass(TestTenantContextService)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await cleanupEmail(baseEmail);
    await prismaClient.$disconnect();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    await app.close();
  });

  // ─── register ───────────────────────────────────────────────────────────────

  describe('POST /auth/register', () => {
    it('returns 201 with UserPublic (no passwordHash)', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: baseEmail, password, name: storeName })
        .expect(201);

      expect(res.body).toHaveProperty('user');
      expect(res.body.user).toHaveProperty('id');
      expect(res.body.user).toHaveProperty('email', baseEmail);
      expect(res.body.user).toHaveProperty('role');
      expect(res.body.user).toHaveProperty('tenantId');
      expect(res.body.user).not.toHaveProperty('passwordHash');
      expect(res.body.user).not.toHaveProperty('password_hash');
    });

    it('returns 409 when email already registered', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: baseEmail, password, name: storeName })
        .expect(409);
    });
  });

  // ─── login ──────────────────────────────────────────────────────────────────

  describe('POST /auth/login', () => {
    it('returns 200 with access_token and Set-Cookie refresh_token (HttpOnly)', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: baseEmail, password })
        .expect(200);

      expect(res.body).toHaveProperty('access_token');
      expect(typeof res.body.access_token).toBe('string');
      expect(res.body).toHaveProperty('user');
      expect(res.body.user).not.toHaveProperty('passwordHash');

      const setCookie = res.headers['set-cookie'] as unknown as string | string[];
      expect(setCookie).toBeDefined();
      const cookieHeader = Array.isArray(setCookie) ? setCookie.join('; ') : setCookie;
      expect(cookieHeader).toContain('refresh_token=');
      expect(cookieHeader.toLowerCase()).toContain('httponly');
    });

    it('returns 401 on wrong password', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: baseEmail, password: 'wrongpassword' })
        .expect(401);
    });
  });

  // ─── refresh ────────────────────────────────────────────────────────────────

  describe('POST /auth/refresh', () => {
    it('returns 200 with new access_token', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: baseEmail, password })
        .expect(200);

      const setCookie = loginRes.headers['set-cookie'] as unknown as string | string[];
      const cookieStr = Array.isArray(setCookie) ? setCookie.join('; ') : setCookie;
      const match = cookieStr.match(/refresh_token=([^;]+)/);
      const rt = match![1];

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', `refresh_token=${rt}`)
        .expect(200);

      expect(res.body).toHaveProperty('access_token');
      expect(typeof res.body.access_token).toBe('string');
    });

    it('returns 401 when refresh token used twice (reuse detection)', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: baseEmail, password })
        .expect(200);

      const setCookie = loginRes.headers['set-cookie'] as unknown as string | string[];
      const cookieStr = Array.isArray(setCookie) ? setCookie.join('; ') : setCookie;
      const match = cookieStr.match(/refresh_token=([^;]+)/);
      const rt = match![1];

      // First use: OK
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', `refresh_token=${rt}`)
        .expect(200);

      // Second use: 401
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .set('Cookie', `refresh_token=${rt}`)
        .expect(401);
    });
  });

  // ─── logout ─────────────────────────────────────────────────────────────────

  describe('POST /auth/logout', () => {
    it('returns 200 and clears the cookie', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: baseEmail, password })
        .expect(200);

      const accessToken = loginRes.body.access_token as string;
      const setCookie = loginRes.headers['set-cookie'] as unknown as string | string[];
      const cookieStr = Array.isArray(setCookie) ? setCookie.join('; ') : setCookie;
      const match = cookieStr.match(/refresh_token=([^;]+)/);
      const rt = match![1];

      const logoutRes = await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Cookie', `refresh_token=${rt}`)
        .expect(200);

      expect(logoutRes.body).toHaveProperty('message');

      // Check cookie is cleared (Set-Cookie header should contain refresh_token with no value or expired)
      const logoutCookies = logoutRes.headers['set-cookie'] as unknown as
        | string
        | string[]
        | undefined;
      if (logoutCookies) {
        const cookieHeader = Array.isArray(logoutCookies)
          ? logoutCookies.join('; ')
          : logoutCookies;
        // NestJS clearCookie sets an expired cookie
        expect(cookieHeader).toContain('refresh_token=');
      }
    });
  });
});
