# FamaShop — Backend Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Scaffold the NestJS monolith with the full PostgreSQL schema, multi-tenant isolation (AsyncLocalStorage + Prisma middleware), JWT authentication with httpOnly refresh tokens and rotation, and security infrastructure (Helmet, rate limiting, CORS, input validation, webhook HMAC-SHA256 verification) — the foundation all feature modules build on.

**Architecture:** NestJS 10 Monolito Modular. `TenantContextService` usa `AsyncLocalStorage` para propagar `tenantId` pelo request sem passar explicitamente entre camadas. `TenantInterceptor` envolve cada handler no contexto correto. Prisma `$use` middleware intercepta todas as queries e injeta `where: { tenantId }` automaticamente nos 16 modelos tenant-scoped. JWT access token 15min + refresh token 30 dias em cookie `httpOnly;Secure;SameSite=Strict` com token rotation (família de tokens: reuso do token detecta roubo e revoga toda a família).

**Tech Stack:** NestJS 10, Prisma 5, PostgreSQL 16, Redis 7 (ioredis), `@nestjs/jwt`, `@nestjs/passport`, `passport-jwt`, `bcrypt`, `@nestjs/throttler`, `helmet`, `class-validator`, `class-transformer`, `ioredis`, `cookie-parser`

**Spec:** `docs/superpowers/specs/2026-12-17-famashop-design.md`

## Global Constraints

- TypeScript `"strict": true` em `tsconfig.json` — sem `any` implícito
- NestJS 10.x estável; Prisma 5.x — sem versões alpha/rc
- Zero interpolação de string em queries SQL — Prisma parametrizado ou `Prisma.sql` tagged templates exclusivamente
- Nenhum secret em código-fonte: todas as configs via variáveis de ambiente conforme `.env.example`
- `tenant_id` NOT NULL em toda tabela exceto `tenants` e usuários `SUPER_ADMIN` (onde é nullable)
- Senhas: `bcrypt` cost factor 12 mínimo
- JWT: access token 15min, refresh token 30 dias, `jti` UUID único por token
- Rate limit global: 100 req/min por IP; rotas de auth: 10 req/min por IP

## Review Focus

1. **AsyncLocalStorage leak entre requests concorrentes**: contexto do tenant A não pode vazar para o tenant B quando dois requests chegam simultaneamente. Task 3 — adicionar test que roda dois `tenantContext.run()` em paralelo com um yield artificial no meio e verifica que cada um retorna seu próprio `tenantId`.
2. **Refresh token rotation — rejeitar token após primeiro uso**: se o mesmo refresh token é usado duas vezes, a segunda deve retornar 401 e revogar toda a família do token (detecta roubo). Task 6 — test que usa o mesmo refreshToken duas vezes e verifica 401 na segunda chamada com revogação da família.
3. **`undefined` vs `null` no TenantContext**: `undefined` = fora de contexto (bug de programação); `null` = SUPER_ADMIN (legítimo). Prisma middleware deve lançar `Error('TenantContext not initialized')` para `undefined` e passar sem filtro para `null`. Task 4 — test explícito para ambos os casos.
4. **Raw body para HMAC antes do JSON parser**: a verificação HMAC deve operar sobre o `rawBody` em Buffer — se o body foi parsado por JSON middleware antes de chegar ao verificador, o hash não bate. Task 8 — test que verifica que a verificação HMAC passa com body idêntico ao payload Meta e falha com body levemente alterado.
5. **Login com credenciais corretas mas dados de tenant inválidos**: usuário com `role != SUPER_ADMIN` e `tenantId = null` (dado corrompido) não deve vazar detalhes internos no erro. Task 6 — test que verifica retorno genérico `401` nesses casos.

---

## File Structure

```
famashop-core/
├── src/
│   ├── main.ts                           # Bootstrap, Helmet, CORS, ValidationPipe, cookieParser
│   ├── app.module.ts                     # Root module, ThrottlerModule, middleware config
│   ├── database/
│   │   ├── prisma.module.ts              # @Global() PrismaModule
│   │   └── prisma.service.ts             # PrismaService com $use middleware de tenant
│   ├── tenant/
│   │   ├── tenant.module.ts              # @Global() TenantModule
│   │   ├── tenant-context.service.ts     # AsyncLocalStorage wrapper
│   │   └── tenant.interceptor.ts         # Envolve handler no TenantContext correto
│   ├── common/
│   │   ├── decorators/
│   │   │   └── skip-tenant.decorator.ts  # @SkipTenant() — opt-out do TenantInterceptor
│   │   └── middleware/
│   │       ├── raw-body.middleware.ts     # Captura rawBody em Buffer para rota /webhooks/*
│   │       └── webhook-signature.middleware.ts  # HMAC-SHA256 + idempotência Redis
│   ├── auth/
│   │   ├── auth.module.ts
│   │   ├── auth.service.ts               # register, login, refresh, logout
│   │   ├── auth.controller.ts            # POST /auth/register|login|refresh|logout
│   │   ├── strategies/
│   │   │   └── jwt.strategy.ts           # Valida access token, popula request.user
│   │   ├── guards/
│   │   │   └── jwt-auth.guard.ts
│   │   └── dto/
│   │       ├── register.dto.ts
│   │       └── login.dto.ts
│   └── users/
│       ├── users.module.ts
│       └── users.service.ts              # findById, findByEmail
├── prisma/
│   ├── schema.prisma                     # 18 modelos (design doc + RefreshToken)
│   └── migrations/                       # Gerado por prisma migrate dev
├── test/
│   └── auth.e2e-spec.ts
├── .env.example
├── .gitignore
├── Dockerfile
├── package.json
├── tsconfig.json
└── nest-cli.json
```

---

### Task 1: Project Scaffold & Dependencies

**Files:**
- Create: `package.json`, `tsconfig.json`, `nest-cli.json`
- Create: `src/main.ts`, `src/app.module.ts`
- Create: `.env.example`, `.gitignore`, `Dockerfile`

**Interfaces:**
- Produces: aplicação NestJS rodando em `process.env.PORT || 3000` com rota de health `GET /health → 200 OK`

- [ ] **Step 1: Scaffold via NestJS CLI**

```bash
cd C:\Projetos\famashop-core
npx @nestjs/cli@10 new . --package-manager npm --language typescript --skip-git
```

- [ ] **Step 2: Instalar dependências de produção**

```bash
npm install @nestjs/jwt @nestjs/passport passport passport-jwt @nestjs/throttler \
  @prisma/client prisma helmet class-validator class-transformer ioredis bcrypt \
  uuid @nestjs/config cookie-parser
```

- [ ] **Step 3: Instalar dependências de desenvolvimento**

```bash
npm install --save-dev @types/passport-jwt @types/bcrypt @types/cookie-parser \
  @types/uuid @types/node supertest @nestjs/testing
```

- [ ] **Step 4: Configurar `tsconfig.json`**

Garantir: `"strict": true`, `"strictNullChecks": true`, `"esModuleInterop": true`, `"experimentalDecorators": true`, `"emitDecoratorMetadata": true`.

- [ ] **Step 5: Criar `.env.example`**

```
DATABASE_URL=postgresql://user:pass@localhost:5432/famashop
REDIS_URL=redis://localhost:6379
JWT_SECRET=change-me-minimum-32-chars-long-secret
JWT_REFRESH_SECRET=change-me-different-secret-also-32-chars
TENANT_ENCRYPTION_KEY=change-me-64-hex-chars-representing-32-bytes
META_APP_SECRET=change-me
META_WEBHOOK_VERIFY_TOKEN=change-me
PORT=3000
NODE_ENV=development
```

- [ ] **Step 6: Criar `Dockerfile`** (imagem mínima, usuário não-root)

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:20-alpine
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
USER appuser
EXPOSE 3000
CMD ["node", "dist/main"]
```

- [ ] **Step 7: Adicionar rota `GET /health` em `src/app.module.ts`** retornando `{ status: 'ok' }`

- [ ] **Step 8: Verificar que a aplicação sobe**

```bash
npm run start:dev
```

Expected: `NestApplication successfully started` no log.

```bash
curl http://localhost:3000/health
```

Expected: `{"status":"ok"}`

- [ ] **Step 9: Commit**

```bash
git add .
git commit -m "feat: scaffold NestJS project with all dependencies and Dockerfile"
```

---

### Task 2: Prisma Schema (Schema Completo)

**Files:**
- Create: `prisma/schema.prisma`

**Interfaces:**
- Produces: Prisma Client com todos os tipos do design doc
- Consumes: `DATABASE_URL` env var

Modelos a criar (baseados exatamente no design doc + `RefreshToken`):
`Tenant`, `Subscription`, `User`, `RefreshToken`, `Scenario`, `Product`, `ProductVariant`, `ProductPhoto`, `Inventory`, `InventoryMovement`, `GradeConfig`, `PricingRule`, `Promotion`, `Customer`, `WhatsappSession`, `Handoff`, `Order`, `OrderItem`, `FinancialTransaction`

Enums (nomes exatos do design doc):
`Plan (BASIC PRO ENTERPRISE)`, `SubscriptionStatus (TRIAL ATIVO INADIMPLENTE CANCELADO)`, `Role (SUPER_ADMIN OWNER MANAGER OPERATOR)`, `ProductStatus (RASCUNHO ATIVO INATIVO)`, `GenderTarget (FEMININO MASCULINO INFANTIL UNISSEX)`, `GradeType (FECHADA ABERTA)`, `InventoryMovementType (ENTRADA SAIDA AJUSTE RESERVA LIBERACAO)`, `OrderStatus (RASCUNHO CONFIRMADO EM_SEPARACAO ENVIADO ENTREGUE CANCELADO)`, `PaymentStatus (PENDENTE PAGO ESTORNADO)`, `HandoffStatus (AGUARDANDO EM_ATENDIMENTO RESOLVIDO)`, `FinancialTransactionType (VENDA ESTORNO AJUSTE TAXA_PLATAFORMA)`

Modelo `RefreshToken` adicional (não no design doc, necessário para rotação):

```prisma
model RefreshToken {
  id        String    @id @default(uuid())
  userId    String    @map("user_id")
  jti       String    @unique
  family    String    // UUID compartilhado por toda a cadeia de refresh; reuso revoga família
  expiresAt DateTime  @map("expires_at")
  revokedAt DateTime? @map("revoked_at")
  createdAt DateTime  @default(now()) @map("created_at")

  user User @relation(fields: [userId], references: [id])

  @@map("refresh_tokens")
}
```

Modelo `WhatsappSession` inclui `orderId UUID FK orders NULLABLE` (conforme design doc v2):

```prisma
model WhatsappSession {
  id         String    @id @default(uuid())
  customerId String    @map("customer_id")
  tenantId   String    @map("tenant_id")
  orderId    String?   @map("order_id")  // rascunho vinculado para job de limpeza
  state      Json
  expiresAt  DateTime  @map("expires_at")
  updatedAt  DateTime  @updatedAt @map("updated_at")

  customer Customer @relation(fields: [customerId], references: [id])
  tenant   Tenant   @relation(fields: [tenantId], references: [id])
  order    Order?   @relation(fields: [orderId], references: [id])

  @@map("whatsapp_sessions")
}
```

- [ ] **Step 1: Escrever `prisma/schema.prisma` completo**

Implementar todos os 19 modelos com:
- `@@map("snake_case_table_name")` em cada modelo
- `@map("snake_case_col_name")` em cada campo camelCase
- Índices: `@@index([tenantId])` em todos os modelos tenant-scoped
- Unique constraints conforme design doc: `Tenant.slug`, `Tenant.whatsappNumber`, `ProductVariant(productId, color, size)`, `PricingRule(productId, minQty)`, `Customer(tenantId, phone)`, `Inventory.variantId`, `GradeConfig.productId`

- [ ] **Step 2: Executar migration inicial**

```bash
npx prisma migrate dev --name init
```

Expected: `Your database is now in sync with your schema.`

- [ ] **Step 3: Gerar Prisma Client**

```bash
npx prisma generate
```

Expected: `Generated Prisma Client` sem erros.

- [ ] **Step 4: Smoke test — verificar conexão**

Criar `test/prisma-smoke.spec.ts`:

```typescript
it('connects and queries empty tenants table', async () => {
  const prisma = new PrismaClient();
  await prisma.$connect();
  const result = await prisma.tenant.findMany();
  expect(result).toEqual([]);
  await prisma.$disconnect();
});
```

```bash
npx jest test/prisma-smoke.spec.ts
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add prisma/
git commit -m "feat: add full Prisma schema with all FamaShop models and enums"
```

---

### Task 3: TenantContextService (AsyncLocalStorage)

**Files:**
- Create: `src/tenant/tenant-context.service.ts`
- Create: `src/tenant/tenant.module.ts`
- Test: `src/tenant/tenant-context.service.spec.ts`

**Interfaces:**
- Produces:
  ```typescript
  class TenantContextService {
    // tenantId: string = tenant normal, null = super-admin, undefined = fora de contexto
    run<T>(tenantId: string | null, fn: () => Promise<T>): Promise<T>
    getTenantId(): string | null | undefined
  }
  ```

- [ ] **Step 1: Escrever os testes**

```typescript
// src/tenant/tenant-context.service.spec.ts
describe('TenantContextService', () => {
  let svc: TenantContextService;

  beforeEach(() => { svc = new TenantContextService(); });

  it('isolates tenantId between concurrent runs', async () => {
    const [a, b] = await Promise.all([
      svc.run('tenant-A', async () => {
        await new Promise(r => setTimeout(r, 10)); // yield para o outro contexto
        return svc.getTenantId();
      }),
      svc.run('tenant-B', async () => {
        await new Promise(r => setTimeout(r, 5));
        return svc.getTenantId();
      }),
    ]);
    expect(a).toBe('tenant-A');
    expect(b).toBe('tenant-B');
  });

  it('returns undefined when called outside of run()', () => {
    expect(svc.getTenantId()).toBeUndefined();
  });

  it('propagates null for super-admin context', async () => {
    const result = await svc.run(null, async () => svc.getTenantId());
    expect(result).toBeNull();
  });

  it('propagates context through nested async calls', async () => {
    const inner = async () => svc.getTenantId();
    const result = await svc.run('tenant-X', async () => inner());
    expect(result).toBe('tenant-X');
  });
});
```

- [ ] **Step 2: Rodar para verificar que falha**

```bash
npx jest src/tenant/tenant-context.service.spec.ts
```

Expected: FAIL — `TenantContextService` not found

- [ ] **Step 3: Implementar `TenantContextService`**

Usar `AsyncLocalStorage<{ tenantId: string | null }>` de `node:async_hooks`. `run` chama `this.storage.run({ tenantId }, fn)`. `getTenantId` retorna `this.storage.getStore()?.tenantId` — retorna `undefined` quando não há store (nenhuma chamada a `run` no call stack).

- [ ] **Step 4: Rodar testes**

```bash
npx jest src/tenant/tenant-context.service.spec.ts
```

Expected: PASS (4 testes)

- [ ] **Step 5: Criar `tenant.module.ts`** com `@Global()`, providers e exports `[TenantContextService]`

- [ ] **Step 6: Commit**

```bash
git add src/tenant/tenant-context.service.ts src/tenant/tenant.module.ts
git commit -m "feat: add TenantContextService with AsyncLocalStorage isolation"
```

---

### Task 4: PrismaService + Tenant Middleware

**Files:**
- Create: `src/database/prisma.service.ts`
- Create: `src/database/prisma.module.ts`
- Test: `src/database/prisma-middleware.spec.ts`

**Interfaces:**
- Consumes: `TenantContextService.getTenantId()` (Task 3)
- Produces: `PrismaService extends PrismaClient` com middleware de tenant ativo em todas as queries

Modelos tenant-scoped (middleware filtra estes, em camelCase Prisma):
```typescript
const TENANTED_MODELS = new Set([
  'Subscription', 'Scenario', 'Product', 'ProductVariant', 'ProductPhoto',
  'Inventory', 'InventoryMovement', 'GradeConfig', 'PricingRule', 'Promotion',
  'Customer', 'WhatsappSession', 'Handoff', 'Order', 'OrderItem', 'FinancialTransaction',
]);
```

- [ ] **Step 1: Escrever testes do middleware**

```typescript
// src/database/prisma-middleware.spec.ts
// Helper: captura params.args.where passado para next()
function buildMiddlewareAndCapture(tenantId: string | null | undefined) { ... }

it('throws if TenantContext is uninitialized (undefined)', async () => {
  const { invoke } = buildMiddlewareAndCapture(undefined);
  await expect(invoke({ model: 'Product', action: 'findMany', args: { where: {} } }))
    .rejects.toThrow('TenantContext not initialized');
});

it('passes without adding tenantId when tenantId is null (super-admin)', async () => {
  const { invoke, capturedArgs } = buildMiddlewareAndCapture(null);
  await invoke({ model: 'Product', action: 'findMany', args: { where: {} } });
  expect(capturedArgs.where).not.toHaveProperty('tenantId');
});

it('injects tenantId into where clause on findMany for tenant-scoped model', async () => {
  const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');
  await invoke({ model: 'Product', action: 'findMany', args: { where: { status: 'ATIVO' } } });
  expect(capturedArgs.where).toMatchObject({ tenantId: 'uuid-loja', status: 'ATIVO' });
});

it('injects tenantId into data on create for tenant-scoped model', async () => {
  const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');
  await invoke({ model: 'Product', action: 'create', args: { data: { name: 'T-shirt' } } });
  expect(capturedArgs.data).toMatchObject({ tenantId: 'uuid-loja', name: 'T-shirt' });
});

it('does NOT inject tenantId for non-tenant-scoped model (Tenant)', async () => {
  const { invoke, capturedArgs } = buildMiddlewareAndCapture('uuid-loja');
  await invoke({ model: 'Tenant', action: 'findMany', args: { where: {} } });
  expect(capturedArgs.where).not.toHaveProperty('tenantId');
});
```

- [ ] **Step 2: Rodar para verificar falha**

```bash
npx jest src/database/prisma-middleware.spec.ts
```

- [ ] **Step 3: Implementar `PrismaService`** em `src/database/prisma.service.ts`

Extende `PrismaClient`. Injeta `TenantContextService` no constructor. No `onModuleInit`, chama `await this.$connect()`. No constructor, registra:

```typescript
this.$use(async (params, next) => {
  if (!TENANTED_MODELS.has(params.model ?? '')) return next(params);

  const tenantId = this.tenantContext.getTenantId();

  if (tenantId === undefined) {
    throw new Error('TenantContext not initialized for this request');
  }
  if (tenantId === null) return next(params); // super-admin: sem filtro

  const writeActions = new Set(['create', 'createMany', 'upsert']);
  const readUpdateDeleteActions = new Set([
    'findMany', 'findFirst', 'findUnique', 'findUniqueOrThrow', 'findFirstOrThrow',
    'update', 'updateMany', 'delete', 'deleteMany', 'count', 'aggregate',
  ]);

  if (writeActions.has(params.action)) {
    params.args.data = { ...params.args.data, tenantId };
  } else if (readUpdateDeleteActions.has(params.action)) {
    params.args.where = { ...params.args.where, tenantId };
  }

  return next(params);
});
```

No `onModuleDestroy`, chama `await this.$disconnect()`.

- [ ] **Step 4: Rodar testes**

```bash
npx jest src/database/prisma-middleware.spec.ts
```

Expected: PASS (5 testes)

- [ ] **Step 5: Criar `prisma.module.ts`** com `@Global()`, providers e exports `[PrismaService]`

- [ ] **Step 6: Commit**

```bash
git add src/database/
git commit -m "feat: add PrismaService with automatic tenant isolation middleware"
```

---

### Task 5: TenantInterceptor + @SkipTenant Decorator

**Files:**
- Create: `src/common/decorators/skip-tenant.decorator.ts`
- Create: `src/tenant/tenant.interceptor.ts`
- Test: `src/tenant/tenant.interceptor.spec.ts`
- Modify: `src/app.module.ts` (register interceptor as global)

**Interfaces:**
- Consumes: `TenantContextService.run()` (Task 3)
- Produces:
  - `@SkipTenant()` decorator (SetMetadata `'skipTenant'`)
  - `TenantInterceptor implements NestInterceptor` — envolve handler em `tenantContext.run(user.tenantId, ...)`

- [ ] **Step 1: Escrever testes**

```typescript
// src/tenant/tenant.interceptor.spec.ts
it('wraps handler in correct TenantContext', async () => {
  const mockUser = { tenantId: 'uuid-loja', role: 'OWNER' };
  // mock ExecutionContext retorna mockUser em request.user
  // mock CallHandler captura tenantContext.getTenantId() dentro do handle()
  // verificar que captured === 'uuid-loja'
});

it('wraps with null tenantId for SUPER_ADMIN', async () => {
  const mockUser = { tenantId: null, role: 'SUPER_ADMIN' };
  // verificar que tenantContext.run(null, ...) foi chamado
});

it('skips wrapping for route with @SkipTenant()', async () => {
  // mock Reflector retorna true para SKIP_TENANT_KEY
  // verificar que tenantContext.run() NÃO foi chamado
});
```

- [ ] **Step 2: Rodar para verificar falha**

```bash
npx jest src/tenant/tenant.interceptor.spec.ts
```

- [ ] **Step 3: Implementar `@SkipTenant()` decorator**

```typescript
// src/common/decorators/skip-tenant.decorator.ts
export const SKIP_TENANT_KEY = 'skipTenant';
export const SkipTenant = () => SetMetadata(SKIP_TENANT_KEY, true);
```

- [ ] **Step 4: Implementar `TenantInterceptor`**

`NestInterceptor`. Injeta `TenantContextService` e `Reflector`. No `intercept`:
1. Checa `Reflector.getAllAndOverride(SKIP_TENANT_KEY, [handler, class])` — se true: retorna `next.handle()`
2. Lê `request.user.tenantId`
3. Envolve em Observable para preservar o contexto AsyncLocalStorage:

```typescript
return new Observable(subscriber => {
  this.tenantContext.run(tenantId, () =>
    next.handle().subscribe(subscriber)
  );
});
```

- [ ] **Step 5: Rodar testes**

```bash
npx jest src/tenant/tenant.interceptor.spec.ts
```

Expected: PASS (3 testes)

- [ ] **Step 6: Registrar como interceptor global em `app.module.ts`**

```typescript
{ provide: APP_INTERCEPTOR, useClass: TenantInterceptor }
```

- [ ] **Step 7: Atualizar `tenant.module.ts`** para exportar também `TenantInterceptor`

- [ ] **Step 8: Commit**

```bash
git add src/tenant/tenant.interceptor.ts src/common/decorators/ src/app.module.ts
git commit -m "feat: add TenantInterceptor wrapping every handler in correct tenant context"
```

---

### Task 6: Auth Module (JWT + Refresh Token Rotation)

**Files:**
- Create: `src/users/users.module.ts`, `src/users/users.service.ts`
- Create: `src/auth/auth.module.ts`, `src/auth/auth.service.ts`, `src/auth/auth.controller.ts`
- Create: `src/auth/strategies/jwt.strategy.ts`
- Create: `src/auth/guards/jwt-auth.guard.ts`
- Create: `src/auth/dto/register.dto.ts`, `src/auth/dto/login.dto.ts`
- Test: `src/auth/auth.service.spec.ts`
- Test: `test/auth.e2e-spec.ts`

**Interfaces:**
- Consumes: `PrismaService` (Task 4)
- Produces:
  ```typescript
  interface JwtPayload {
    sub: string;         // user.id
    tenantId: string | null;
    role: Role;
    jti: string;         // UUID único por access token
  }

  interface UserPublic {
    id: string;
    email: string;
    role: Role;
    tenantId: string | null;
  }

  class AuthService {
    register(dto: RegisterDto): Promise<{ user: UserPublic }>
    login(dto: LoginDto, res: Response): Promise<{ access_token: string; user: UserPublic }>
    refresh(refreshToken: string, res: Response): Promise<{ access_token: string }>
    logout(refreshToken: string, res: Response): Promise<void>
  }

  // RegisterDto
  class RegisterDto {
    @IsEmail() email: string
    @IsString() @MinLength(8) password: string
    @IsString() @MaxLength(100) name: string  // nome da loja
  }

  // LoginDto
  class LoginDto {
    @IsEmail() email: string
    @IsString() password: string
  }
  ```

- [ ] **Step 1: Escrever testes unitários de `AuthService`**

```typescript
// src/auth/auth.service.spec.ts
it('hashes password with bcrypt on register (cost >= 12)', async () => {
  await authService.register({ email: 'test@test.com', password: 'Password123!', name: 'Loja' });
  const user = await prisma.user.findUnique({ where: { email: 'test@test.com' } });
  const rounds = bcrypt.getRounds(user.passwordHash);
  expect(rounds).toBeGreaterThanOrEqual(12);
  expect(await bcrypt.compare('Password123!', user.passwordHash)).toBe(true);
});

it('returns access_token on valid login', async () => {
  const { access_token } = await setupAndLogin();
  const payload = jwtService.verify(access_token) as JwtPayload;
  expect(payload.sub).toMatch(/^[0-9a-f-]{36}$/); // UUID
  expect(payload.tenantId).toBeDefined();
});

it('throws UnauthorizedException on wrong password', async () => {
  await createUser({ email: 'x@x.com', password: 'Correct1!' });
  await expect(authService.login({ email: 'x@x.com', password: 'Wrong!' }, mockRes))
    .rejects.toThrow(UnauthorizedException);
});

it('rejects second use of same refresh token (rotation detects reuse)', async () => {
  const refreshToken = await setupUserAndGetRefreshToken();
  await authService.refresh(refreshToken, mockRes); // primeiro uso — OK
  await expect(authService.refresh(refreshToken, mockRes))
    .rejects.toThrow(UnauthorizedException); // segundo uso — 401, família revogada
});

it('revokes entire token family on refresh token reuse', async () => {
  const refreshToken = await setupUserAndGetRefreshToken();
  const { secondToken } = await authService.refresh(refreshToken, mockRes);
  // reutilizar o token original (detecta roubo)
  await authService.refresh(refreshToken, mockRes).catch(() => {});
  // o segundo token (da rotação legítima) também deve estar revogado
  const dbToken = await prisma.refreshToken.findFirst({ where: { jti: extractJti(secondToken) } });
  expect(dbToken?.revokedAt).not.toBeNull();
});
```

- [ ] **Step 2: Rodar para verificar falha**

```bash
npx jest src/auth/auth.service.spec.ts
```

- [ ] **Step 3: Implementar `UsersService`**

Métodos: `findById(id: string): Promise<User | null>`, `findByEmail(email: string): Promise<User | null>`. Usa `PrismaService` com `skipTenant` (consultas cross-tenant para auth — usar `prisma.$queryRaw` OU passar `tenantId` explicitamente ao fazer findByEmail no login).

**Nota de implementação**: o login ocorre antes de o TenantContext ser inicializado. `UsersService.findByEmail` deve receber `tenantId?: string` e passar explicitamente, OU o `AuthService` deve usar uma instância `PrismaClient` raw sem o middleware de tenant para consultas de autenticação. Decisão do builder: preferir um `PrismaRawService` sem middleware injetado apenas no `AuthModule`.

- [ ] **Step 4: Implementar `AuthService`**

- `register`: `bcrypt.hash(password, 12)` → `prisma.user.create(...)` → retorna `UserPublic`
- `login`: `findByEmail` → `bcrypt.compare` → se inválido: `throw new UnauthorizedException()` → gera `accessToken` (JWT, 15min, payload `JwtPayload`) e `refreshToken` (JWT, 30 dias) → salva `RefreshToken` no banco com `family = randomUUID()` → `res.cookie('refresh_token', refreshToken, { httpOnly: true, secure: true, sameSite: 'strict', maxAge: 30 * 24 * 60 * 60 * 1000 })` → retorna `{ access_token, user: UserPublic }`
- `refresh`: verifica JWT do refresh token → busca `RefreshToken` pelo `jti` → se `revokedAt !== null`: revoga toda a família (`UPDATE WHERE family = X SET revokedAt = NOW()`) e lança `UnauthorizedException` → se válido: revoga token atual → cria novo `RefreshToken` na mesma `family` → seta novo cookie → retorna `{ access_token }`
- `logout`: revoga o refresh token atual via `jti` → limpa cookie com `res.clearCookie('refresh_token')`

- [ ] **Step 5: Implementar `JwtStrategy`**

Extrai token de `Authorization: Bearer`. Chama `jwtService.verify(token, { secret: JWT_SECRET })`. Popula `request.user = payload`.

- [ ] **Step 6: Implementar `AuthController`**

Rotas:
- `POST /auth/register` — sem guards — `RegisterDto`
- `POST /auth/login` — sem guards — `LoginDto`
- `POST /auth/refresh` — `@SkipTenant()` — lê cookie `refresh_token` via `@Req() req`
- `POST /auth/logout` — `@UseGuards(JwtAuthGuard)` + `@SkipTenant()` — lê cookie

- [ ] **Step 7: Escrever e2e tests**

```typescript
// test/auth.e2e-spec.ts
it('POST /auth/register → 201 com UserPublic', async () => {
  const res = await request(app.getHttpServer())
    .post('/auth/register')
    .send({ email: 'e2e@test.com', password: 'Password123!', name: 'Loja E2E' });
  expect(res.status).toBe(201);
  expect(res.body.user).toMatchObject({ email: 'e2e@test.com', role: 'OWNER' });
  expect(res.body.user).not.toHaveProperty('passwordHash');
});

it('POST /auth/login → 200 com access_token e cookie refresh_token', async () => {
  await createUser('e2e2@test.com', 'Password123!');
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email: 'e2e2@test.com', password: 'Password123!' });
  expect(res.status).toBe(200);
  expect(res.body.access_token).toBeDefined();
  expect(res.headers['set-cookie']).toEqual(expect.arrayContaining([expect.stringContaining('refresh_token')]));
  expect(res.headers['set-cookie'][0]).toContain('HttpOnly');
});

it('POST /auth/refresh → 200 com novo access_token', ...);
it('POST /auth/refresh com token já usado → 401', ...);
it('POST /auth/logout → 200 e cookie limpo', ...);
```

- [ ] **Step 8: Rodar testes unitários**

```bash
npx jest src/auth/auth.service.spec.ts
```

Expected: PASS (5 testes)

- [ ] **Step 9: Rodar e2e tests**

```bash
npm run test:e2e -- --testPathPattern auth
```

Expected: PASS (5 testes)

- [ ] **Step 10: Commit**

```bash
git add src/auth/ src/users/
git commit -m "feat: add JWT auth with bcrypt, httpOnly cookies, and refresh token rotation"
```

---

### Task 7: Security Layer (Helmet, Rate Limiting, CORS, Validation)

**Files:**
- Modify: `src/main.ts`
- Create: `src/common/middleware/raw-body.middleware.ts`
- Modify: `src/app.module.ts` (ThrottlerModule, middleware config)

**Interfaces:**
- Produces: API com Helmet headers, rate limiting via Redis, CORS restrito, global `ValidationPipe`, e `req.rawBody: Buffer` disponível em `/webhooks/*`

- [ ] **Step 1: Configurar `main.ts`** com middlewares globais

Adicionar em ordem:
1. `app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", '*.r2.cloudflarestorage.com'] } } }))`
2. `app.use(cookieParser())`
3. `app.enableCors({ origin: ['https://app.famashop.com.br', /\.famashop\.com\.br$/], credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] })`
4. `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))`

- [ ] **Step 2: Configurar `ThrottlerModule`** com Redis storage em `app.module.ts`

```typescript
ThrottlerModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    throttlers: [
      { name: 'global', ttl: 60_000, limit: 100 },
    ],
    storage: new ThrottlerStorageRedisService(
      new Redis(config.get('REDIS_URL'))
    ),
  }),
})
```

Aplicar `ThrottlerGuard` como `APP_GUARD`. Em `AuthController`, usar `@Throttle({ global: { ttl: 60_000, limit: 10 } })` nas rotas de auth.

- [ ] **Step 3: Criar `RawBodyMiddleware`**

```typescript
// src/common/middleware/raw-body.middleware.ts
export class RawBodyMiddleware implements NestMiddleware {
  use(req: Request & { rawBody?: Buffer }, res: Response, next: NextFunction) {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      req.rawBody = Buffer.concat(chunks);
      next();
    });
  }
}
```

Registrar em `app.module.ts` para rota `/webhooks/*`:

```typescript
consumer.apply(RawBodyMiddleware).forRoutes('/webhooks/*');
```

**Importante**: este middleware deve ser aplicado **antes** do `express.json()` para a rota de webhook. Configurar `app.use(express.json())` apenas para rotas não-webhook no `main.ts`, ou usar `NestMiddleware` ordering adequado.

- [ ] **Step 4: Verificar headers de segurança**

```bash
npm run start:dev
curl -I http://localhost:3000/health
# Verificar presença de:
# X-Frame-Options: SAMEORIGIN
# X-Content-Type-Options: nosniff
# X-DNS-Prefetch-Control: off
```

- [ ] **Step 5: Verificar rate limiting**

```bash
# 11 requests em sequência para /auth/login (limite: 10/min)
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/auth/login \
    -H "Content-Type: application/json" -d '{}'
done
# Esperado: primeiros 10 retornam 400 (body inválido), 11º retorna 429
```

- [ ] **Step 6: Commit**

```bash
git add src/main.ts src/app.module.ts src/common/middleware/raw-body.middleware.ts
git commit -m "feat: add Helmet, rate limiting, CORS, ValidationPipe, raw-body middleware"
```

---

### Task 8: Webhook Signature Verification Middleware

**Files:**
- Create: `src/common/middleware/webhook-signature.middleware.ts`
- Test: `src/common/middleware/webhook-signature.middleware.spec.ts`
- Modify: `src/app.module.ts` (registrar middleware na rota `/webhooks/*` após `RawBodyMiddleware`)

**Interfaces:**
- Consumes: `req.rawBody: Buffer` (Task 7), `META_APP_SECRET` env var, Redis para idempotência
- Produces: Middleware que rejeita requests com assinatura inválida e ignora mensagens duplicadas

- [ ] **Step 1: Escrever testes**

```typescript
// src/common/middleware/webhook-signature.middleware.spec.ts
const APP_SECRET = 'test-secret';

function makeSignature(body: Buffer): string {
  return 'sha256=' + createHmac('sha256', APP_SECRET).update(body).digest('hex');
}

it('calls next() for request with valid signature', async () => {
  const body = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'msg-123' }] } }] }] }));
  const req = mockReq({ rawBody: body, headers: { 'x-hub-signature-256': makeSignature(body) } });
  const next = jest.fn();
  await middleware.use(req, mockRes(), next);
  expect(next).toHaveBeenCalled();
});

it('returns 401 for missing x-hub-signature-256 header', async () => {
  const body = Buffer.from('{}');
  const req = mockReq({ rawBody: body, headers: {} });
  const res = mockRes();
  await middleware.use(req, res, jest.fn());
  expect(res.status).toHaveBeenCalledWith(401);
});

it('returns 401 for tampered body', async () => {
  const original = Buffer.from('{"test":1}');
  const tampered = Buffer.from('{"test":2}');
  const req = mockReq({ rawBody: tampered, headers: { 'x-hub-signature-256': makeSignature(original) } });
  const res = mockRes();
  await middleware.use(req, res, jest.fn());
  expect(res.status).toHaveBeenCalledWith(401);
});

it('returns 200 without calling next() for duplicate message_id', async () => {
  // primeiro request: registra message_id no Redis
  // segundo request: mesmo message_id → next() não é chamado
  const body = Buffer.from(JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 'dup-456' }] } }] }] }));
  const req = mockReq({ rawBody: body, headers: { 'x-hub-signature-256': makeSignature(body) } });
  await middleware.use(req, mockRes(), jest.fn()); // primeiro — registra
  const next2 = jest.fn();
  const res2 = mockRes();
  await middleware.use(req, res2, next2);         // segundo — duplicado
  expect(next2).not.toHaveBeenCalled();
  expect(res2.status).toHaveBeenCalledWith(200);
});
```

- [ ] **Step 2: Rodar para verificar falha**

```bash
npx jest src/common/middleware/webhook-signature.middleware.spec.ts
```

- [ ] **Step 3: Implementar `WebhookSignatureMiddleware`**

Lógica em ordem:
1. Lê `x-hub-signature-256` do header. Se ausente: `res.status(401).json({ message: 'Missing signature' })` e retorna.
2. Calcula `expected = 'sha256=' + createHmac('sha256', META_APP_SECRET).update(req.rawBody).digest('hex')`
3. `timingSafeEqual(Buffer.from(received), Buffer.from(expected))` — se falso: `res.status(401).json({ message: 'Invalid signature' })` e retorna.
4. Parseia `req.rawBody` como JSON. Extrai `messageId = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0]?.id`.
5. Se `messageId`: checa Redis `GET webhook:idempotency:{messageId}`. Se existe: `res.status(200).json({ message: 'Duplicate' })` e retorna.
6. Se `messageId`: seta `SET webhook:idempotency:{messageId} 1 EX 86400` (TTL 24h).
7. Chama `next()`.

- [ ] **Step 4: Rodar testes**

```bash
npx jest src/common/middleware/webhook-signature.middleware.spec.ts
```

Expected: PASS (4 testes)

- [ ] **Step 5: Registrar middleware** em `app.module.ts` para `/webhooks/*` (após `RawBodyMiddleware`)

- [ ] **Step 6: Rodar todos os testes para garantir que nada quebrou**

```bash
npm run test
npm run test:e2e
```

Expected: todos PASS

- [ ] **Step 7: Commit final**

```bash
git add src/common/middleware/webhook-signature.middleware.ts src/app.module.ts
git commit -m "feat: add Meta webhook HMAC-SHA256 verification with Redis idempotency"
```

---

## Self-Review

**Spec coverage verificada:**
- ✅ NestJS monolito modular
- ✅ PostgreSQL com todos os modelos do design doc + `RefreshToken`
- ✅ `tenant_id` em todos os modelos tenant-scoped, middleware automático
- ✅ `AsyncLocalStorage` para TenantContext, isolamento entre requests
- ✅ `@SkipTenant()` para opt-out (webhook handler usará isso)
- ✅ Workers BullMQ receberão `tenantId` no payload (planos futuros)
- ✅ JWT: access 15min, refresh 30 dias, httpOnly cookie, rotação com detecção de roubo
- ✅ bcrypt cost 12
- ✅ AES-256-GCM para WABA token (campo `wabaTokenEnc` no schema, criptografia implementada nos planos de Auth futuros ao conectar WhatsApp)
- ✅ Helmet, CORS, rate limiting, ValidationPipe
- ✅ Raw body para HMAC do webhook Meta
- ✅ X-Hub-Signature-256 com `timingSafeEqual`
- ✅ Idempotência de mensagens do webhook via Redis
- ✅ Dockerfile com usuário não-root

**Gaps detectados e incorporados:**
- `RefreshToken` table adicionada (não estava no design doc original)
- Task 6 nota o problema de TenantContext não inicializado no login (antes do interceptor rodar) e dá ao builder a decisão de usar `PrismaRawService` ou solução equivalente
- Review Focus item 3 (undefined vs null) incorporado como test explícito no Task 4
- Review Focus item 4 (raw body para HMAC) incorporado no Task 8 test 3

**Type consistency:** `JwtPayload`, `UserPublic` definidos no Task 6 Interfaces; referenciados consistentemente em `jwt.strategy.ts` e `auth.controller.ts`.
