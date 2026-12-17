# FamaShop — Design Document
*2026-12-17 — v2 (pós builder-check)*

---

## Intenção e motivação

Lojistas do varejo de moda atacadista (perfil: Região da 44, Goiânia) chegam com lotes de peças e precisam fazer três coisas ao mesmo tempo: fotografar os produtos, criar posts atraentes para o Instagram, e controlar o estoque por cor, modelo, tamanho e faixa etária. Hoje essas três frentes são manuais e lentas — o controle de estoque muitas vezes simplesmente não acontece porque o volume é grande demais.

O FamaShop é um SaaS multi-loja que automatiza o cadastro de produtos com IA (câmera → foto publicável no Instagram) e a venda B2B pelo WhatsApp (bot consulta estoque em tempo real, suporta carrinho com múltiplos produtos e fecha o pedido no atacado). O lojista usa o app mobile para cadastrar; os clientes (outros lojistas e revendedores) compram pelo WhatsApp; o dono acompanha tudo no painel web.

---

## Objetivos

### Goals
- Reduzir o tempo de cadastro de um produto (foto + estoque) de ~10 minutos para menos de 2 minutos.
- Gerar posts prontos para o Instagram a partir de uma foto tirada com o celular.
- Controlar estoque por cor, tamanho, faixa etária com suporte a grade fechada e grade aberta.
- Permitir configuração de tabelas de preço atacado com grade mínima e faixas de quantidade.
- Atender clientes no WhatsApp com bot que suporta **carrinho completo** (múltiplos produtos por conversa).
- Handoff humano: encaminhar para um dos vendedores disponíveis quando cliente pedir atendimento.
- Ser um SaaS: cada loja tem seus dados isolados, seu próprio bot e seu próprio plano.

### Non-goals
- Venda B2C (consumidor final) — o modelo de negócio é atacado B2B.
- PDV físico (caixa registradora, integração de hardware).
- Marketplaces (Shopee, Mercado Livre) — fora do escopo desta versão.
- App nativo separado por plataforma (iOS e Android compartilham o mesmo código Expo).

### Anti-goals
- Complexidade desnecessária na interface: lojistas não são técnicos. Fluxos devem ser óbvios.
- Dependência de BSP intermediário para WhatsApp — usamos Meta Cloud API diretamente.
- Arquitetura de microservices prematura — começa como monolito modular, escala depois.

---

## Restrições

- Stack em TypeScript do início ao fim (backend, frontend, mobile, shared types).
- WhatsApp via Meta Cloud API oficial (Embedded Signup) — sem Evolution API ou BSP.
- Dados de cada loja completamente isolados via coluna `tenant_id` em todas as tabelas.
- Fotos armazenadas no Cloudflare R2 (compatível com S3, sem custo de egress).
- IA de imagem via APIs externas (fal.ai) — sem GPU própria.
- Pagamento de conversas WhatsApp direto da loja à Meta — FamaShop não intermedia.
- Estoque reservado **somente na confirmação do pedido** (não no carrinho/rascunho).

---

## Abordagens consideradas

### A — Monolito Modular NestJS + Expo + Next.js *(escolhida)*
Um único backend NestJS com módulos bem delimitados (cada módulo é uma fronteira de serviço futura). App mobile em Expo (React Native). Painel web em Next.js. Stack única TypeScript.

**Por quê foi escolhida:** o time já vive em Node.js/TypeScript; NestJS modular dá estrutura de microservices sem o custo operacional; Expo é o caminho mais rápido para iOS + Android no Brasil; debug e deploy são simples.

### B — Microservices desde o início
**Descartada:** 3–4× mais lento para construir o MVP; overhead operacional injustificável antes de milhares de lojas ativas.

### C — BaaS (Supabase + serverless)
**Descartada:** Edge Functions têm limites de execução que travam a lógica de estado do bot WhatsApp e o pipeline de IA assíncrono.

---

## Arquitetura

### Stack

| Camada | Tecnologia | Justificativa |
|--------|-----------|---------------|
| Backend API | NestJS (TypeScript) | Modular, decorators, DI, testável |
| ORM | Prisma | Type-safe, migrations, suporte a PostgreSQL |
| Banco de dados | PostgreSQL 16 | Multi-tenant via tenant_id, transações ACID |
| Cache / filas | Redis 7 | Sessões do bot (source of truth), jobs assíncronos (BullMQ) |
| App mobile | Expo SDK 52 (React Native) | iOS + Android, single codebase, OTA updates |
| Painel web | Next.js 15 (App Router) | SSR, rotas por tenant |
| Estilo | Tailwind CSS + shadcn/ui | Rápido, consistente |
| Storage | Cloudflare R2 | S3-compatible, sem custo de egress |
| IA — geração de cenários | fal.ai / Flux Dev | Texto → imagem de alta qualidade |
| IA — remoção de fundo | fal.ai / birefnet | Recorte de produto |
| IA — composição de imagem | Sharp (Node.js) | Overlay do cutout sobre o cenário |
| IA — seleção de cenário | OpenAI GPT-4o Vision | Analisa produto, escolhe cenário da galeria |
| WhatsApp | Meta Cloud API (Embedded Signup) | Oficial, sem risco de bloqueio |
| Infra | Railway (MVP) → AWS ECS (escala) | Simple start |

---

### Multi-tenancy

Cada loja é um **tenant**. Todas as tabelas têm `tenant_id UUID NOT NULL` com FK para `tenants`. Nenhuma query é executada sem filtrar por `tenant_id`.

**TenantGuard** (NestJS Guard): extrai `tenant_id` do JWT e injeta em `AsyncLocalStorage` via `TenantContext`. O Prisma middleware lê o contexto e adiciona `WHERE tenant_id = X` automaticamente em todas as queries.

**Workers BullMQ**: não têm acesso ao `AsyncLocalStorage` do request HTTP. Todo job **deve receber `tenantId` explicitamente no payload**. O worker usa `tenantId` do payload diretamente, sem depender do `TenantContext`.

**Webhook handler** (`POST /webhooks/whatsapp`): rota sem JWT. Recebe mensagem da Meta → extrai o número de telefone do receptor → faz lookup `SELECT id FROM tenants WHERE whatsapp_number = $1` → injeta `tenant_id` manualmente no `AsyncLocalStorage` antes de chamar o `WhatsAppEngine`. Rota decorada com `@SkipTenantGuard()`.

**Super-admin**: usuários com role `SUPER_ADMIN` (sem `tenant_id` no JWT) injetam `tenantId = null` no contexto. O Prisma middleware, ao detectar `null`, **não adiciona filtro de tenant** — permite queries cross-tenant para suporte e analytics. Requer permissão explícita no JWT claim `role`.

Subdomínio por loja: `loja-fulano.famashop.com.br` → resolve para o tenant.

---

### Módulos NestJS

#### 1. Auth & Tenancy
- Cadastro e login (email/senha)
- JWT: access token 15min + refresh token 30 dias em httpOnly cookie
- Roles: `OWNER`, `MANAGER`, `OPERATOR`, `SUPER_ADMIN`
- Embedded Signup: recebe WABA token → criptografa AES-256-GCM (chave de 32 bytes em variável de ambiente `TENANT_ENCRYPTION_KEY`) → armazena em `tenants.waba_token_enc`. IV aleatório armazenado junto como prefixo hexadecimal separado por `:`.
- Planos e limites via módulo de assinaturas

#### 2. Catalog (Catálogo)
- CRUD de produtos: nome, categoria, público-alvo (`FEMININO | MASCULINO | INFANTIL | UNISSEX`)
- Variantes: combinações de cor + tamanho. Tamanhos aceitos: `PP, P, M, G, GG, XG` (adulto) ou `2, 4, 6, 8, 10, 12, 14` (infantil) ou personalizado
- Fotos: até 10 por produto, geradas pelo AI Pipeline. `is_primary` define qual o bot usa
- Status: `RASCUNHO | ATIVO | INATIVO`

#### 3. Inventory (Estoque)
- Quantidade por variante em `inventory.quantity`
- `reserved_quantity`: incrementado **apenas na confirmação do pedido** (status `CONFIRMADO`). Decrementado na entrega ou cancelamento. Dois clientes que chegam à confirmação simultânea: o segundo recebe erro de estoque insuficiente (check pessimista com SELECT FOR UPDATE no momento da confirmação).
- Movimentações: `ENTRADA | SAIDA | AJUSTE | RESERVA | LIBERACAO`
  - `RESERVA` criada automaticamente ao **confirmar** pedido — incrementa `reserved_quantity`, não desconta `quantity`
  - `SAIDA` criada ao marcar pedido como **ENTREGUE** — desconta `quantity` efetivamente e corresponde à liberação física do estoque
  - `LIBERACAO` criada ao **cancelar** pedido — decrementa `reserved_quantity`, revertendo a `RESERVA`
  - `AJUSTE` usado para correções manuais de estoque (reconciliação por contagem física)
  - `ENTRADA` usada para reposição de lote (fluxo via app mobile e painel web)
  - Todos os movimentos têm `order_id` (nullable) e `user_id` para rastreabilidade

**Fluxo de reposição**: lojista acessa "Estoque" no painel web ou app → seleciona produto existente → informa quantidade por variante → cria movimentos `ENTRADA` e atualiza `inventory.quantity`.

#### 4. Pricing (Preços Atacado)

Dois conceitos separados:

**Grade (regras de compra mínima)** — `grade_configs`:
- `min_total_qty`: quantidade total mínima de peças do produto por pedido
- `type`: `FECHADA` ou `ABERTA`
- `grade_def JSONB`:
  - FECHADA: `{"kit": [{"size": "P", "qty": 2}, {"size": "M", "qty": 3}, {"size": "G", "qty": 3}, {"size": "GG", "qty": 2}]}` — o pedido deve ser múltiplo deste kit
  - ABERTA: `{"min_per_size": 3}` — para cada tamanho que o cliente incluir, mínimo 3 unidades daquele tamanho. Total ainda deve ser >= `min_total_qty`.

**Tabela de preços** — `pricing_rules` (faixas de quantidade):
```
min_qty=12  max_qty=23   unit_price=29.90
min_qty=24  max_qty=47   unit_price=25.90
min_qty=48  max_qty=null unit_price=22.00
```
O preço aplicado é determinado pela quantidade total de peças **daquele produto** no pedido.

**Promoções** — `promotions`: sobrescreve `pricing_rules` durante um período. Tem `starts_at`, `ends_at`, `discount_percent` ou `fixed_price`, e `applies_to` (produto específico ou categoria).

#### 5. AI Pipeline

Jobs assíncronos via BullMQ. Payload sempre inclui `tenantId` explícito.

**Dimensão padrão das fotos de post**: 1080×1350px (4:5 — formato Retrato do Instagram, compatível com Feed e Stories).

**Modo A — Cenário escolhido / Aleatório**:
1. App envia foto bruta → salva em R2 `raw/{tenantId}/{productId}/{uuid}.jpg`
2. Job `remove-background`: chama fal.ai `birefnet` → retorna PNG com transparência → salva em R2 `cutout/{tenantId}/{productId}/{uuid}.png`
3. Se modo aleatório: job `select-scenario` → envia `cutout_url` + metadados do produto (categoria, público-alvo) + lista de `{scenario_id, prompt}` para GPT-4o Vision → retorna `scenario_id` vencedor. O campo `scenarios.prompt` é a **descrição do cenário** (usada para o GPT-4o escolher), não o prompt de geração.
4. Job `compose-image`: usa **Sharp (Node.js)** para:
   - Carrega imagem do cenário do R2 (já em 1080×1350)
   - Carrega cutout PNG do produto
   - Redimensiona cutout para 65% da altura do frame, centralizado horizontalmente, alinhado ao fundo (margem 40px do rodapé)
   - Composita cutout sobre cenário com `blend: "over"`
   - Exporta JPEG 85% → salva em R2 `posts/{tenantId}/{productId}/{uuid}.jpg`
5. Retorna `post_url` ao app

**Modo B — Gerar cenário com IA**:
1. Usuário descreve: "ambiente moderno com plantas, luz natural, tons neutros"
2. Job `generate-scenario`: chama fal.ai Flux Dev com prompt enriquecido e parâmetro `image_size: { width: 1080, height: 1350 }` (formato 4:5 retrato Instagram). O prompt base inclui sufixo textual: `", product photography style, clean background, professional lighting, no people"` mas sem flags estilo Midjourney.
3. Imagem gerada (1080×1350) salva em R2 `scenarios/{tenantId}/{uuid}.jpg` e inserida em `scenarios` com `is_ai_generated=true`
4. Seguindo para composição (Modo A, passo 4)

**Nota**: não é inpainting (produto não é gerado dentro da cena pelo Flux). O produto é sempre recortado e colado por cima do cenário. Inpainting produziria resultado mais realista mas é 5–10× mais caro e lento — avaliado para versão futura.

#### 6. Orders (Pedidos)

**Carrinho**: o `state JSONB` da sessão do bot mantém o carrinho em andamento. Um `Order` com status `RASCUNHO` é criado no banco quando o cliente entra no fluxo de confirmação. O `Order` tem:
- `payment_status`: `PENDENTE | PAGO | ESTORNADO`
- `shipping_address JSONB`: `{street, city, state, zip, notes}`
- `notes TEXT`: observações livres

**Validação de estoque na confirmação**:
```sql
BEGIN;
SELECT quantity - reserved_quantity AS disponivel
FROM inventory
WHERE variant_id = $1 AND tenant_id = $2
FOR UPDATE;
-- se disponivel >= qty_pedida: prossegue
-- senão: ROLLBACK e retorna erro
UPDATE inventory SET reserved_quantity = reserved_quantity + $qty WHERE variant_id = $1;
INSERT INTO inventory_movements (variant_id, type, quantity, order_id) VALUES (...);
UPDATE orders SET status = 'CONFIRMADO' WHERE id = $order_id;
COMMIT;
```

**Cancelamento**:
- Quem pode cancelar: `OWNER`, `MANAGER`, e (se pedido ainda `CONFIRMADO` sem separação iniciada) o próprio cliente via bot
- Ao cancelar: `UPDATE inventory SET reserved_quantity = reserved_quantity - qty` para cada item + `INSERT inventory_movements type=LIBERACAO` + `UPDATE orders SET status=CANCELADO`
- Bot notifica o cliente com mensagem template "Cancelamento"

#### 7. Financial (Financeiro)
- Dashboard: faturamento do dia, semana, mês
- Relatórios: por produto, categoria, período
- Exportação CSV
- `financial_transactions.type` enum: `VENDA | ESTORNO | AJUSTE | TAXA_PLATAFORMA`

#### 8. WhatsApp Engine (Bot)

**Arquitetura de sessão**:
- Redis é a **source of truth** da sessão ativa (TTL 24h por sessão de cliente)
- PostgreSQL (`whatsapp_sessions`) armazena snapshot a cada transição de estado, para auditoria e recuperação pós-restart
- Se Redis falha: o worker recarrega último snapshot do PostgreSQL. A sessão pode perder mensagens em trânsito mas não o estado do carrinho

**Estados da máquina**:
```
IDLE               — sem sessão ativa
GREETED            — saudação enviada, aguardando escolha no menu
MENU               — menu principal exibido
CATALOG_FILTER     — selecionando filtro de gênero
CATALOG_BROWSE     — navegando lista de produtos (paginada)
PRODUCT_DETAIL     — visualizando produto (foto, preços, disponibilidade)
ENTERING_VARIANTS  — informando cor/tamanho/quantidade para o produto atual
CART_REVIEW        — revisando carrinho (pode adicionar mais ou ir para resumo)
ORDER_SUMMARY      — resumo do pedido com valor total calculado
AWAITING_CONFIRM   — aguardando "Confirmar" ou "Cancelar"
AWAITING_PAYMENT   — instruções de pagamento enviadas
HUMAN_HANDOFF      — aguardando vendedor disponível
COMPLETED          — pedido confirmado e encerrado
```

**Estrutura do `state JSONB` em Redis**:
```json
{
  "step": "ENTERING_VARIANTS",
  "cart": [
    {
      "product_id": "uuid",
      "product_name": "Camiseta Feminina Básica",
      "entries": [
        {"color": "azul", "size": "P", "qty": 10},
        {"color": "azul", "size": "M", "qty": 15}
      ],
      "unit_price": 29.90,
      "subtotal": 745.00
    }
  ],
  "current_product_id": "uuid",
  "current_color": "azul",
  "catalog_page": 1,
  "catalog_filter": "FEMININO",
  "handoff_seller_id": null
}
```

**Fluxo do bot com carrinho completo**:
```
1. Saudação → Menu
2. Ver catálogo → filtro → lista produtos (3 por mensagem, botão "Ver mais")
3. Cliente seleciona produto
   → Foto (post_url do is_primary=true), nome, preços por faixa, disponibilidade
4. "Adicionar ao pedido"
   → Bot pede cor e tamanho/quantidade ("Informe: cor tamanho quantidade. Ex: azul P 10 M 15")
   → Parser processa → bot confirma o que entendeu
5. "Adicionar outro produto?" [Sim / Revisar pedido / Finalizar]
   → Sim: volta para catálogo
   → Revisar: mostra CART_REVIEW com todos os itens + total
   → Finalizar: vai para ORDER_SUMMARY
6. ORDER_SUMMARY: lista todos os itens, valor total, instrução de pagamento
7. "Confirmar pedido" → validação de estoque (SELECT FOR UPDATE) → CONFIRMADO
8. Aguarda pagamento → (futuro: webhook de Pix confirmado)
```

**Handoff para vendedor**:
- Trigger: cliente digita "Falar com atendente" ou similar, ou o bot não entende 3 mensagens seguidas (fallback)
- Lógica: busca `users` com `tenant_id = X AND is_available = true AND role IN ('OPERATOR', 'MANAGER', 'OWNER')` ordenado por `last_handoff_at ASC` (menos recentemente atendeu = prioridade)
- Se nenhum disponível: bot responde "Todos os vendedores estão ocupados agora. Deixe seu contato e retornaremos em breve" → cria handoff com `seller_id = null`
- Se vendedor disponível: bot envia ao cliente "Um vendedor entrará em contato em breve!"
- Sistema envia mensagem WhatsApp para o número cadastrado do vendedor (`users.whatsapp_number`):
  ```
  [FamaShop] Nova conversa aguardando atendimento!
  Cliente: {nome}
  WhatsApp: {numero}
  Carrinho atual: {resumo}
  Acesse o painel: https://app.famashop.com.br/handoffs/{id}
  ```
- Vendedor contata o cliente diretamente pelo WhatsApp deles (número pessoal/comercial)
- No painel web, vendedor vê a fila de handoffs e pode marcar como "Resolvido"
- Ao resolver: bot pode retomar controle ou encerrar a sessão

**Fallback de mensagem inesperada**: se bot recebe mensagem fora do fluxo esperado:
- 1ª vez: "Não entendi. " + repete o último prompt
- 2ª vez: "Ainda não entendi. Deseja falar com um vendedor?" [Sim / Recomeçar]
- 3ª vez: auto-handoff para vendedor disponível

**"Ver pedidos" no bot**:
- Bot lista os últimos 5 pedidos do cliente (por phone): status, data, valor
- Cliente pode selecionar um para ver detalhes

**Expiração de sessão com RASCUNHO**: ao expirar TTL do Redis (24h), um job de limpeza (`cleanup-expired-sessions`, rodando a cada hora) verifica `whatsapp_sessions` com `expires_at < NOW()` que tenham `orders` em status `RASCUNHO` vinculados → cancela os rascunhos (sem impacto em estoque, pois reserva só ocorre em CONFIRMADO).

**Foto enviada pelo bot para o produto**: `product_photos` onde `is_primary = true`, campo `post_url` (imagem com cenário). Se não houver `post_url`, usa `raw_url`.

#### 9. Subscriptions (Planos)

**Tabela `subscriptions`** (ver schema abaixo) controla:
- `plan`: `BASIC | PRO | ENTERPRISE`
- `status`: `ATIVO | INADIMPLENTE | CANCELADO | TRIAL`
- `current_period_start`, `current_period_end`
- Contadores mensais que resetam ao virar o período:
  - `products_count`: produtos ativos
  - `whatsapp_conversations_count`: conversas do mês
  - `ai_generations_count`: imagens geradas por IA

Limites por plano (checados pelo `SubscriptionGuard`):

| Plano | Produtos | Conversas/mês | IA/mês | Preço |
|-------|----------|---------------|--------|-------|
| Basic | 100 | 500 | 200 | R$ 149/mês |
| Pro | 1.000 | 5.000 | 2.000 | R$ 349/mês |
| Enterprise | Ilimitado | Ilimitado | Ilimitado | R$ 749/mês |

---

### Schema do banco (completo)

```sql
-- Tenants
tenants (
  id UUID PK,
  slug VARCHAR UNIQUE,            -- ex: "loja-fulano"
  name VARCHAR,
  whatsapp_number VARCHAR UNIQUE, -- número registrado na Meta
  waba_token_enc TEXT,            -- AES-256-GCM: "iv_hex:ciphertext_hex"
  plan ENUM(BASIC, PRO, ENTERPRISE),
  created_at TIMESTAMPTZ
)

-- Assinaturas
subscriptions (
  id UUID PK,
  tenant_id UUID FK tenants,
  plan ENUM(BASIC, PRO, ENTERPRISE),
  status ENUM(TRIAL, ATIVO, INADIMPLENTE, CANCELADO),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  products_count INT DEFAULT 0,
  whatsapp_conversations_count INT DEFAULT 0,
  ai_generations_count INT DEFAULT 0,
  created_at TIMESTAMPTZ
)

-- Usuários
users (
  id UUID PK,
  tenant_id UUID FK tenants NULLABLE, -- null para SUPER_ADMIN
  email VARCHAR,
  password_hash VARCHAR,
  role ENUM(SUPER_ADMIN, OWNER, MANAGER, OPERATOR),
  whatsapp_number VARCHAR,          -- para receber handoffs
  is_available BOOLEAN DEFAULT false, -- disponível para handoff
  last_handoff_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)

-- Cenários de IA
scenarios (
  id UUID PK,
  tenant_id UUID FK tenants,
  name VARCHAR,
  image_url TEXT,                   -- R2: scenarios/{tenantId}/{uuid}.jpg
  description TEXT,                 -- descrição para GPT-4o selecionar
  prompt TEXT,                      -- prompt de geração (se is_ai_generated)
  is_ai_generated BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ
)

-- Produtos
products (
  id UUID PK,
  tenant_id UUID FK tenants,
  name VARCHAR,
  category VARCHAR,
  gender_target ENUM(FEMININO, MASCULINO, INFANTIL, UNISSEX),
  description TEXT,
  status ENUM(RASCUNHO, ATIVO, INATIVO),
  created_at TIMESTAMPTZ
)

-- Variantes (cor + tamanho)
product_variants (
  id UUID PK,
  product_id UUID FK products,
  tenant_id UUID FK tenants,
  color VARCHAR,                    -- ex: "azul marinho"
  size VARCHAR,                     -- ex: "P", "M", "10" (infantil)
  sku VARCHAR,
  UNIQUE(product_id, color, size)
)

-- Fotos do produto
product_photos (
  id UUID PK,
  product_id UUID FK products,
  tenant_id UUID FK tenants,
  scenario_id UUID FK scenarios NULLABLE,
  raw_url TEXT,                     -- R2: raw/...
  cutout_url TEXT,                  -- R2: cutout/...
  post_url TEXT,                    -- R2: posts/... (foto final com cenário)
  is_primary BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ
)

-- Estoque por variante
inventory (
  id UUID PK,
  variant_id UUID FK product_variants UNIQUE,
  tenant_id UUID FK tenants,
  quantity INT DEFAULT 0,
  reserved_quantity INT DEFAULT 0,  -- reservado em pedidos CONFIRMADOS
  min_alert_quantity INT DEFAULT 0,
  updated_at TIMESTAMPTZ
)

-- Histórico de movimentações
inventory_movements (
  id UUID PK,
  variant_id UUID FK product_variants,
  tenant_id UUID FK tenants,
  order_id UUID FK orders NULLABLE,  -- FK para rastreabilidade
  user_id UUID FK users NULLABLE,    -- quem realizou o ajuste manual
  type ENUM(ENTRADA, SAIDA, AJUSTE, RESERVA, LIBERACAO),
  quantity INT,                      -- positivo = entrada, negativo = saída
  note TEXT,
  created_at TIMESTAMPTZ
)

-- Configuração de grade por produto
grade_configs (
  id UUID PK,
  product_id UUID FK products UNIQUE,
  tenant_id UUID FK tenants,
  min_total_qty INT,                -- qtd mínima total do produto por pedido
  type ENUM(FECHADA, ABERTA),
  -- FECHADA: {"kit": [{"size":"P","qty":2},{"size":"M","qty":3},...]}
  -- ABERTA: {"min_per_size": 3}
  grade_def JSONB NOT NULL
)

-- Tabela de preços por faixa de quantidade
pricing_rules (
  id UUID PK,
  product_id UUID FK products,
  tenant_id UUID FK tenants,
  min_qty INT NOT NULL,
  max_qty INT NULLABLE,             -- null = sem limite superior
  unit_price DECIMAL(10,2),
  UNIQUE(product_id, min_qty)
)

-- Promoções
promotions (
  id UUID PK,
  tenant_id UUID FK tenants,
  name VARCHAR,
  product_id UUID FK products NULLABLE,  -- null = aplica a toda a loja
  category VARCHAR NULLABLE,
  discount_percent DECIMAL(5,2) NULLABLE,
  fixed_price DECIMAL(10,2) NULLABLE,    -- sobrescreve pricing_rules
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ
)

-- Clientes (WhatsApp)
customers (
  id UUID PK,
  tenant_id UUID FK tenants,
  phone VARCHAR,
  name VARCHAR NULLABLE,
  notes TEXT,
  created_at TIMESTAMPTZ,
  UNIQUE(tenant_id, phone)
)

-- Sessões do bot (snapshot durável — Redis é source of truth)
whatsapp_sessions (
  id UUID PK,
  customer_id UUID FK customers,
  tenant_id UUID FK tenants,
  order_id UUID FK orders NULLABLE, -- rascunho vinculado (para job de limpeza)
  state JSONB NOT NULL,             -- snapshot do estado (ver estrutura acima)
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)

-- Handoffs para vendedores humanos
handoffs (
  id UUID PK,
  tenant_id UUID FK tenants,
  customer_id UUID FK customers,
  seller_id UUID FK users NULLABLE, -- null se nenhum disponível
  order_id UUID FK orders NULLABLE,
  status ENUM(AGUARDANDO, EM_ATENDIMENTO, RESOLVIDO),
  context_summary TEXT,             -- resumo do carrinho/conversa
  created_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ NULLABLE
)

-- Pedidos
orders (
  id UUID PK,
  tenant_id UUID FK tenants,
  customer_id UUID FK customers,
  status ENUM(RASCUNHO, CONFIRMADO, EM_SEPARACAO, ENVIADO, ENTREGUE, CANCELADO),
  payment_status ENUM(PENDENTE, PAGO, ESTORNADO) DEFAULT PENDENTE,
  total DECIMAL(10,2),
  shipping_address JSONB,           -- {street, city, state, zip, notes}
  notes TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)

-- Itens do pedido
-- Cada variante vira uma linha, inclusive em grade fechada
-- Ex: 2 kits de (P×2, M×3) → 3 linhas: variant_P qty=4, variant_M qty=6, variant_G qty=6
order_items (
  id UUID PK,
  order_id UUID FK orders,
  tenant_id UUID FK tenants,
  variant_id UUID FK product_variants,
  quantity INT,
  unit_price DECIMAL(10,2),         -- preço no momento do pedido (snapshot)
  subtotal DECIMAL(10,2)
)

-- Transações financeiras
financial_transactions (
  id UUID PK,
  tenant_id UUID FK tenants,
  order_id UUID FK orders NULLABLE,
  type ENUM(VENDA, ESTORNO, AJUSTE, TAXA_PLATAFORMA),
  amount DECIMAL(10,2),
  created_at TIMESTAMPTZ
)
```

---

### Parser de entrada de estoque (voz/texto)

**Voz**: usa Expo `expo-speech-recognition` (reconhecimento nativo do dispositivo, sem custo e sem latência de API). O texto transcrito é passado para o mesmo parser de texto.

**Parser de texto** — algoritmo determinístico (regex, não LLM):

Formato aceito: `{cor} {tamanho} {qty} [{tamanho} {qty} ...] [/ {cor} ...]`

Exemplos:
- `"azul P 10 M 15 G 10"` → azul: {P:10, M:15, G:10}
- `"azul P 10 M 15 / preto M 8 G 5"` → azul: {P:10, M:15}, preto: {M:8, G:5}
- `"azul marinho P 10"` → cor "azul marinho": {P:10} *(tudo antes do primeiro tamanho é o nome da cor)*

Regras do parser:
1. Split por `/` separa blocos de cor
2. Dentro de cada bloco: varredura esquerda-para-direita. O primeiro token que casa com um tamanho conhecido (`PP|P|M|G|GG|XG|2|4|6|8|10|12|14`) inicia a sequência de tamanho/quantidade. Tudo antes é o nome da cor.
3. Após um tamanho, o próximo número inteiro é a quantidade
4. Números por extenso não são suportados na V1 (usuário deve usar dígitos)
5. Se tamanho não reconhecido ou quantidade ausente: bot mostra o que entendeu e pede confirmação

Validação pós-parse: verifica se o total de peças da cor respeita `grade_configs`. Se não, bot informa o mínimo.

---

### Pipeline de IA — dimensionamento de custos

| Operação | API | Custo estimado |
|----------|-----|---------------|
| Remoção de fundo | fal.ai birefnet | ~$0.003/imagem |
| Composição (Sharp) | local | $0 |
| Geração de cenário | fal.ai Flux Dev | ~$0.05/imagem |
| Seleção de cenário | GPT-4o Vision | ~$0.01/seleção |

Custo médio por produto cadastrado com 1 foto: ~$0.013. Com geração de cenário: ~$0.063.

---

### Infraestrutura (MVP)

```
Railway:
  - famashop-api         (NestJS, Dockerfile)
  - famashop-postgres    (PostgreSQL 16)
  - famashop-redis       (Redis 7)

Cloudflare:
  - R2 Bucket famashop-media

fal.ai:
  - API key por tenant ou global (global no MVP)

Meta for Developers:
  - App verificado com permissões whatsapp_business_messaging
  - Webhook: POST /webhooks/whatsapp
  - Embedded Signup flow no onboarding do FamaShop

Expo EAS:
  - Build + distribuição iOS/Android
  - OTA updates (expo-updates)
```

---

## Fluxos principais

### Fluxo 1 — Cadastro de produto via app mobile
```
1. Lojista → "Cadastrar produto"
2. Nome, categoria, público-alvo
3. Escolhe modo:
   a. Tirar foto → cenário da galeria (escolhido)
   b. Tirar foto → cenário aleatório (GPT-4o seleciona)
   c. Tirar foto → gerar cenário (descreve em texto → Flux gera)
4. Câmera → foto → upload para API
5. App mostra loading enquanto IA processa:
   - Remove fundo (fal.ai birefnet)
   - [modo c] Gera cenário (fal.ai Flux)
   - Composita com Sharp (1080×1350)
6. Preview → ajusta ou confirma
7. Entrada de estoque: fala ou digita "azul P 10 M 15 G 10 / preto P 5 M 8"
8. App parseia → confirma → salva variantes e inventory
9. Configura grade mínima e tabela de preços
10. Produto → status ATIVO
```

### Fluxo 2 — Venda pelo WhatsApp (bot com carrinho)
```
1. Cliente → "Oi"
2. Saudação → Menu: [Ver catálogo / Ver pedidos / Falar com atendente]
3. Catálogo → filtro → lista (3 produtos/msg, foto do is_primary)
4. Seleciona produto → vê foto, tabela de preços, disponibilidade
5. "Adicionar" → informa variantes: "azul P 10 M 15"
6. Validação de grade mínima e aberta (min_per_size)
7. "Adicionar outro produto?" → pode continuar comprando
8. Revisão do carrinho → ORDER_SUMMARY com total
9. "Confirmar" → SELECT FOR UPDATE em inventory → CONFIRMADO
10. Instrução de pagamento → AWAITING_PAYMENT
11. Painel web do lojista mostra novo pedido em tempo real (Server-Sent Events)
```

### Fluxo 3 — Handoff para vendedor
```
1. Cliente pede atendimento humano (ou fallback automático após 3 erros)
2. Sistema busca vendedor disponível (is_available=true, menor last_handoff_at)
3. Vendedor encontrado:
   - Bot → cliente: "Um vendedor entrará em contato!"
   - Sistema → WhatsApp do vendedor: mensagem com contato do cliente + resumo do carrinho + link para handoffs/{id} no painel
   - Cria handoff status=AGUARDANDO
4. Vendedor contata cliente diretamente pelo próprio WhatsApp
5. Vendedor marca handoff como Resolvido no painel web
6. Sessão do bot encerrada
```

### Fluxo 4 — Onboarding de nova loja
```
1. famashop.com.br → "Criar conta"
2. Dados + plano + pagamento
3. Passo "Conectar WhatsApp":
   - Embedded Signup Meta (dentro do FamaShop)
   - Lojista autoriza → WABA token recebido → AES-256-GCM → salvo
4. Número WhatsApp Business adicionado → webhook registrado
5. Conta ativa → painel web → download do app
```

---

## O que fica para o builder

- Implementação completa das migrations Prisma a partir do schema acima
- `TenantContext` via `AsyncLocalStorage` + Prisma middleware
- `TenantGuard` + `@SkipTenantGuard()` decorator para o webhook
- BullMQ: filas `remove-background`, `select-scenario`, `generate-scenario`, `compose-image`, `cleanup-expired-sessions`
- Integração fal.ai: birefnet (remoção de fundo) e Flux Dev (geração de cenário)
- Sharp para composição: posicionamento, redimensionamento, blend
- Integração Meta Cloud API: Embedded Signup flow, webhook handler, envio de mensagens, registro de templates
- Motor do bot: implementação da máquina de estados com as transições acima
- Parser de estoque: regex por tamanhos conhecidos, split por `/`, validação de grade
- `expo-speech-recognition` no app mobile
- App Expo: câmera (expo-camera), upload, preview, entrada de estoque
- Painel Next.js: SSE para pedidos em tempo real, fila de handoffs, toggle de disponibilidade do vendedor
- `SubscriptionGuard`: checa limites de plano antes de criar produto/iniciar conversa/gerar IA
- CI/CD: GitHub Actions → Railway deploy
- Testes: unitários do parser, do motor do bot (cada transição de estado), e2e do fluxo de venda

---

## Segurança

Segurança é requisito fundamental, não funcionalidade opcional. Cada camada do FamaShop tem controles específicos.

### 1. Autenticação

**JWT + cookies httpOnly**
- Access token: 15 min de vida, assinado com `HS256` ou `RS256` (chave em env var)
- Refresh token: 30 dias, armazenado em cookie `httpOnly; Secure; SameSite=Strict` — inacessível ao JavaScript da página
- Rotação de refresh token a cada uso (token rotation): o token antigo é invalidado imediatamente. Tokens usados mais de uma vez indicam roubo → revogação de toda a família do token
- Revogação armazenada em Redis (`revoked_tokens:{jti}`, TTL = tempo restante do token)
- Refresh tokens de longa duração têm `jti` (JWT ID) único e são registrados em `refresh_tokens` no banco para revogação explícita (logout, troca de senha, suspeita de comprometimento)

**Proteção contra força-bruta no login**
- Rate limit: 5 tentativas por email por 15 minutos (Redis sliding window)
- Após 10 tentativas: lockout de 1 hora + notificação por email ao usuário
- Captcha implícito no onboarding (Cloudflare Turnstile)

**Senhas**
- Hash com `bcrypt` (cost factor 12) ou `argon2id` (memory: 64MB, iterations: 3)
- Nenhuma senha armazenada em plaintext, log ou variável de ambiente

---

### 2. Autorização (RBAC + Isolamento de Tenant)

**Hierarquia de roles**:
```
SUPER_ADMIN > OWNER > MANAGER > OPERATOR
```

| Role | Pode fazer |
|------|-----------|
| SUPER_ADMIN | Tudo, cross-tenant (suporte e analytics) |
| OWNER | Tudo dentro do próprio tenant |
| MANAGER | Produtos, estoque, pedidos, handoffs — sem cancelar assinatura |
| OPERATOR | Ver pedidos, marcar handoff como resolvido, toggle disponibilidade |

**TenantGuard** (obrigatório em todas as rotas autenticadas):
- Extrai `tenant_id` do JWT
- Injeta em `AsyncLocalStorage` via `TenantContext`
- Prisma middleware adiciona `WHERE tenant_id = X` automaticamente em **toda** query
- Nenhuma rota autenticada pode omitir o guard: usar `AllGuards([AuthGuard, TenantGuard])` globalmente com opt-out explícito via `@SkipTenantGuard()`

**Cross-tenant protection**:
- Nenhum ID de outra loja é aceito — a cláusula `tenant_id` torna impossível acessar dados de outro tenant mesmo com IDs corretos
- O `SUPER_ADMIN` é o único que pode injetar `tenantId = null` (sem filtro). O claim `role` no JWT é verificado criptograficamente — não pode ser adulterado

**Validação de ownership em operações críticas**:
- Antes de cancelar pedido, confirmar pagamento ou alterar estoque: verificar que `order.tenant_id === jwt.tenant_id` (dupla verificação, além do Prisma middleware)

---

### 3. Segurança da API

**Rate limiting global** (NestJS Throttler + Redis):
- Padrão: 100 req/min por IP
- Rotas de autenticação: 10 req/min por IP
- Webhook WhatsApp: 1.000 req/min (Meta envia em rajadas)
- Rotas de IA (upload de foto): 20 req/min por tenant

**Input validation** (class-validator + class-transformer em todos os DTOs):
- Nenhum campo aceita HTML raw sem sanitização
- Strings de texto livre: `@IsString()` + `@MaxLength()` + strip de tags HTML via DOMPurify server-side
- UUIDs validados com `@IsUUID()` — nenhum ID concatenado diretamente em query SQL
- Numbers: `@IsNumber()`, `@Min()`, `@Max()` — evita overflow em cálculos de preço

**SQL injection**: Prisma usa queries parametrizadas por padrão — nenhuma string interpolada em queries. `$queryRaw` proibido exceto com `Prisma.sql` tagged templates.

**CORS**:
- Painel web Next.js: `origin: ['https://app.famashop.com.br', 'https://*.famashop.com.br']`
- API: mesma lista + app mobile (via `capacitor://` ou `exp://` em dev)
- Webhook: sem CORS (server-to-server, Meta não usa browser)

**Headers de segurança** (NestJS Helmet):
```
Content-Security-Policy: default-src 'self'; img-src 'self' *.r2.cloudflarestorage.com
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Strict-Transport-Security: max-age=31536000; includeSubDomains
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

**CSRF**: não aplicável — API usa JWT em header `Authorization: Bearer`, não em cookie de sessão. O refresh token (cookie httpOnly) só é usado na rota `/auth/refresh`, que não muda estado além de emitir tokens.

---

### 4. Segurança do Webhook WhatsApp

**Verificação de assinatura Meta (X-Hub-Signature-256)**:
```typescript
// middleware obrigatório antes de qualquer processamento
const signature = req.headers['x-hub-signature-256'];
const expected = 'sha256=' + createHmac('sha256', process.env.META_APP_SECRET)
  .update(rawBody)  // body raw em Buffer, antes de qualquer parse
  .digest('hex');

if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
  throw new UnauthorizedException('Invalid webhook signature');
}
```
- `timingSafeEqual` previne timing attacks
- `rawBody` capturado via middleware antes do `json()` parser
- Requests sem assinatura ou com assinatura inválida são rejeitados com 401 imediatamente

**Verificação do desafio de verificação** (`hub.verify_token`):
- Token de verificação do webhook é diferente por ambiente (env var `META_WEBHOOK_VERIFY_TOKEN`)
- Rotacionado a cada trimestre

**Idempotência de mensagens**:
- `message_id` da Meta armazenado em Redis (TTL 24h): mensagens duplicadas (reentrega) são ignoradas silenciosamente
- Protege contra double-processing em caso de retry da Meta

---

### 5. Gerenciamento de Segredos

**WABA Token de cada loja**:
- Nunca armazenado em plaintext
- Criptografado com AES-256-GCM: `tenants.waba_token_enc = iv_hex:ciphertext_hex`
- Chave de criptografia: `TENANT_ENCRYPTION_KEY` (32 bytes, gerada com `crypto.randomBytes(32).toString('hex')`)
- IV único por operação (`crypto.randomBytes(16)`) — nunca reutilizado
- Descriptografia apenas no momento do uso (envio de mensagem), nunca em listagens ou logs

**Variáveis de ambiente sensíveis**:
- Nunca commitadas no repositório (`.env` no `.gitignore`)
- Em produção: Railway Secret Variables (criptografadas em repouso)
- Rotação obrigatória: `TENANT_ENCRYPTION_KEY`, `JWT_SECRET`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` → rotação trimestral com janela de migração

**Estratégia de rotação de `TENANT_ENCRYPTION_KEY`**:
1. Nova chave `TENANT_ENCRYPTION_KEY_NEW` adicionada ao ambiente
2. Job de migração (uma vez): descriptografa com chave antiga, recriptografa com nova, salva
3. Remove chave antiga do ambiente

**Chaves de API externas** (fal.ai, OpenAI):
- Separadas por ambiente (dev, staging, prod)
- Escopo mínimo: apenas permissões necessárias (fal.ai: inferência apenas; OpenAI: apenas `chat.completions`)
- Monitoramento de uso para alertas de anomalia

**Auditoria de secrets**: nenhum secret deve aparecer em:
- Logs de aplicação (configurar filtro global de sanitização)
- Headers de resposta HTTP
- URLs (query params)
- Mensagens de erro retornadas ao cliente

---

### 6. Segurança de Storage (Cloudflare R2)

**Bucket privado**: nenhum arquivo do R2 tem acesso público direto.

**URLs assinadas (Presigned URLs)**:
- Todas as URLs de imagem retornadas pela API são presigned, com expiração de 1 hora
- URLs geradas sob demanda, nunca armazenadas no banco (armazena apenas o path: `raw/{tenantId}/...`)
- Isolamento: o `tenantId` faz parte do path; a presigned URL é gerada apenas para tenants com acesso

**Upload direto do app mobile**:
- App solicita à API uma presigned URL de upload (PUT, 15 min de vida)
- API gera a URL com escopo restrito ao path correto (`raw/{tenantId}/{productId}/{uuid}.jpg`)
- App faz upload diretamente ao R2, sem trafegar o arquivo pelo servidor da API
- API confirma upload antes de enfileirar jobs de IA (verifica ETag ou HEAD no R2)

**Validação de tipo de arquivo**:
- Magic bytes verificados no servidor antes de enfileirar jobs (não apenas extensão)
- Tipos aceitos: `image/jpeg`, `image/png`, `image/webp`
- Tamanho máximo: 20MB por upload

---

### 7. Segurança do Bot (Anti-spam)

**Rate limiting por número de telefone**:
- Máximo 60 mensagens por minuto por número (Redis counter com TTL 60s)
- Acima do limite: mensagem de "aguarde" enviada, novas mensagens ignoradas por 5 minutos

**Flood protection**:
- Sessões com mais de 200 mensagens em 1 hora são suspensas e encaminhadas para revisão

**Sanitização de input do usuário**:
- Texto do cliente nunca é executado como código ou interpolado em queries
- Parser de estoque opera apenas com regex em allowlist de tokens conhecidos

**Proteção contra enumeração**:
- Bot responde identicamente para clientes novos e existentes (sem vazar existência de conta)
- Erros de pedido retornam mensagens genéricas sem detalhes internos

---

### 8. Integridade Financeira

**`financial_transactions` é append-only**:
- Nenhum registro de transação é atualizado ou deletado após criação
- Erros são corrigidos com novas linhas de tipo `ESTORNO` ou `AJUSTE`
- Restrição de banco: sem `UPDATE` ou `DELETE` permissions para o usuário da aplicação nesta tabela

**Preço snapshot nos `order_items`**:
- `unit_price` e `subtotal` são gravados no momento da confirmação do pedido
- Mudanças futuras em `pricing_rules` não afetam pedidos já confirmados

**Reserva pessimista (SELECT FOR UPDATE)**:
- Garante que dois clientes não confirmem o mesmo estoque simultaneamente
- Transação com timeout de 5 segundos para evitar lock starvation

---

### 9. Conformidade LGPD (Lei nº 13.709/2018)

**Dados pessoais coletados e base legal**:

| Dado | Tabela | Base legal |
|------|--------|-----------|
| Email do lojista | `users.email` | Contrato (Art. 7, V) |
| Telefone do cliente WhatsApp | `customers.phone` | Legítimo interesse + contrato (Art. 7, IX) |
| Nome do cliente | `customers.name` | Legítimo interesse |
| Endereço de entrega | `orders.shipping_address` | Execução de contrato |
| Histórico de pedidos | `orders`, `order_items` | Obrigação legal (5 anos) |

**Direitos dos titulares** (implementar na V1):
- Acesso: endpoint `GET /me/data` (lojista) e fluxo bot "Meus dados"
- Exclusão: `DELETE /me` anonimiza email → `deleted+{uuid}@famashop.invalid`, phone → hash unidirecional, name → null
- Portabilidade: export JSON com todos os dados pessoais
- Histórico financeiro **não pode ser deletado** (obrigação legal 5 anos — Lei 9.613/98)

**Retenção de dados**:
- Sessões do bot (`whatsapp_sessions`): TTL 90 dias após `expires_at`
- Logs de acesso: 90 dias
- Registros financeiros: 5 anos (imutáveis)
- Dados de cliente inativo (sem pedidos em 24 meses): notificação + anonimização após 30 dias

**Anonimização vs exclusão**:
- Nunca deletar `orders` ou `financial_transactions` — anonimizar os campos de PII (`customer_id` substituído por referência a registro anônimo)

**DPO**: nomear Encarregado (DPO) antes de lançamento — contato publicado no site e na política de privacidade.

---

### 10. Logs e Auditoria

**Eventos auditados** (tabela `audit_logs` ou serviço externo como Datadog):

| Evento | Detalhes gravados |
|--------|------------------|
| Login bem-sucedido | `user_id`, IP, user-agent, timestamp |
| Falha de login | email tentado (hasheado), IP, timestamp |
| Mudança de role | quem mudou, de qual para qual, timestamp |
| Cancelamento de pedido | quem cancelou, `order_id`, motivo |
| Ajuste de estoque | `user_id`, `variant_id`, quantidade antes/depois |
| Rotação de WABA token | `tenant_id`, timestamp |
| Export de dados (LGPD) | `user_id`, IP, timestamp |

**Logs de aplicação**:
- Nível `ERROR` e `WARN` alertam via Datadog / Railway logs
- Nenhum campo sensível (token, senha, CPF, telefone) nos logs — filtro global de sanitização no logger NestJS

**Rastreabilidade de pedidos**: todos os status changes de pedido têm `updated_at` e `updated_by` (via `order_history` ou campos na tabela `orders`)

---

### 11. Segurança de Infraestrutura

**HTTPS obrigatório**: Railway força HTTPS. Nenhuma rota HTTP sem redirect.

**Banco de dados**:
- Conexão via SSL/TLS obrigatória (`sslmode=require`)
- Usuário da aplicação sem permissão de `DROP`, `TRUNCATE`, `ALTER` em produção
- Usuário separado para migrations (permissão de DDL, não disponível para a aplicação em runtime)
- Backups automáticos diários com retenção de 30 dias

**Redis**:
- `requirepass` configurado (senha forte)
- Bind apenas em interface interna (não exposto publicamente)
- TLS habilitado para conexão app → Redis

**Dependências**:
- `npm audit` automatizado no CI — falhas críticas bloqueiam o deploy
- Dependabot ativado para atualizações de segurança automáticas
- `package-lock.json` commitado e verificado no CI (integridade de supply chain)

**Container / Railway**:
- Imagem base mínima (`node:20-alpine`)
- Usuário não-root dentro do container
- Sem secrets em Dockerfile ou imagem (somente via env vars em runtime)

---

### 12. Resumo dos controles por superfície de ataque

| Superfície | Controle principal |
|-----------|-------------------|
| API REST | JWT + TenantGuard + Rate limit + Helmet headers |
| Webhook WhatsApp | HMAC-SHA256 (X-Hub-Signature-256) + idempotência |
| Senhas | bcrypt/argon2id + lockout após falhas |
| Tokens no banco | AES-256-GCM com IV aleatório por operação |
| Storage de mídia | R2 privado + presigned URLs com expiração |
| Bot | Rate limit por número + sanitização de input |
| Estoque | SELECT FOR UPDATE + transações ACID |
| Dados financeiros | Append-only + snapshot de preço |
| LGPD | Anonimização + retenção controlada + DPO |
| Infra | HTTPS + SSL/TLS + usuário sem DDL + Dependabot |
