-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'SELLER');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'OUT_OF_STOCK');

-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LiveStatus" AS ENUM ('SCHEDULED', 'LIVE', 'FINISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('LIVE', 'WHATSAPP', 'INSTAGRAM', 'WEBSITE', 'MANUAL');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('INTERESTED', 'RESERVED', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'CONFIRMED', 'PAID', 'CANCELLED', 'COMPLETED');

-- CreateTable: Tenant
CREATE TABLE "Tenant" (
    "id"        TEXT NOT NULL,
    "name"      TEXT NOT NULL,
    "slug"      TEXT NOT NULL,
    "status"    "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");
CREATE INDEX "Tenant_slug_idx" ON "Tenant"("slug");

-- CreateTable: User
CREATE TABLE "User" (
    "id"           TEXT NOT NULL,
    "tenantId"     TEXT NOT NULL,
    "email"        TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name"         TEXT NOT NULL,
    "role"         "UserRole" NOT NULL DEFAULT 'SELLER',
    "status"       "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_tenantId_email_key" ON "User"("tenantId", "email");
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateTable: RefreshToken
CREATE TABLE "RefreshToken" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");
CREATE INDEX "RefreshToken_tokenHash_idx" ON "RefreshToken"("tokenHash");

-- CreateTable: Store
CREATE TABLE "Store" (
    "id"          TEXT NOT NULL,
    "tenantId"    TEXT NOT NULL,
    "name"        TEXT NOT NULL,
    "slug"        TEXT NOT NULL,
    "description" TEXT,
    "logoUrl"     TEXT,
    "phone"       TEXT,
    "email"       TEXT,
    "instagram"   TEXT,
    "whatsapp"    TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Store_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Store_tenantId_key" ON "Store"("tenantId");
CREATE UNIQUE INDEX "Store_slug_key" ON "Store"("slug");
CREATE INDEX "Store_slug_idx" ON "Store"("slug");

-- CreateTable: Product
CREATE TABLE "Product" (
    "id"             TEXT NOT NULL,
    "tenantId"       TEXT NOT NULL,
    "name"           TEXT NOT NULL,
    "slug"           TEXT NOT NULL,
    "description"    TEXT,
    "sku"            TEXT,
    "price"          DECIMAL(10,2) NOT NULL,
    "compareAtPrice" DECIMAL(10,2),
    "stock"          INTEGER NOT NULL DEFAULT 0,
    "status"         "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "images"         TEXT[] DEFAULT ARRAY[]::TEXT[],
    "deletedAt"      TIMESTAMP(3),
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Product_tenantId_slug_key" ON "Product"("tenantId", "slug");
CREATE INDEX "Product_tenantId_idx" ON "Product"("tenantId");
CREATE INDEX "Product_tenantId_status_idx" ON "Product"("tenantId", "status");

-- CreateTable: Customer
CREATE TABLE "Customer" (
    "id"        TEXT NOT NULL,
    "tenantId"  TEXT NOT NULL,
    "name"      TEXT NOT NULL,
    "phone"     TEXT NOT NULL,
    "email"     TEXT,
    "status"    "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Customer_tenantId_phone_key" ON "Customer"("tenantId", "phone");
CREATE INDEX "Customer_tenantId_idx" ON "Customer"("tenantId");
CREATE INDEX "Customer_tenantId_phone_idx" ON "Customer"("tenantId", "phone");

-- CreateTable: Live
CREATE TABLE "Live" (
    "id"          TEXT NOT NULL,
    "tenantId"    TEXT NOT NULL,
    "title"       TEXT NOT NULL,
    "description" TEXT,
    "slug"        TEXT NOT NULL,
    "status"      "LiveStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startedAt"   TIMESTAMP(3),
    "endedAt"     TIMESTAMP(3),
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Live_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Live_tenantId_slug_key" ON "Live"("tenantId", "slug");
CREATE INDEX "Live_tenantId_idx" ON "Live"("tenantId");
CREATE INDEX "Live_tenantId_status_idx" ON "Live"("tenantId", "status");

-- CreateTable: LiveProduct
CREATE TABLE "LiveProduct" (
    "id"            TEXT NOT NULL,
    "liveId"        TEXT NOT NULL,
    "productId"     TEXT NOT NULL,
    "displayOrder"  INTEGER NOT NULL DEFAULT 0,
    "highlightedAt" TIMESTAMP(3),
    "detectedByAI"  BOOLEAN NOT NULL DEFAULT false,
    "aiConfidence"  DECIMAL(4,3),
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveProduct_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveProduct_liveId_productId_key" ON "LiveProduct"("liveId", "productId");
CREATE INDEX "LiveProduct_liveId_idx" ON "LiveProduct"("liveId");

-- CreateTable: Lead
CREATE TABLE "Lead" (
    "id"         TEXT NOT NULL,
    "tenantId"   TEXT NOT NULL,
    "liveId"     TEXT,
    "customerId" TEXT,
    "productId"  TEXT,
    "source"     "LeadSource" NOT NULL DEFAULT 'LIVE',
    "status"     "LeadStatus" NOT NULL DEFAULT 'INTERESTED',
    "notes"      TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Lead_tenantId_idx" ON "Lead"("tenantId");
CREATE INDEX "Lead_tenantId_status_idx" ON "Lead"("tenantId", "status");
CREATE INDEX "Lead_tenantId_liveId_idx" ON "Lead"("tenantId", "liveId");

-- CreateTable: Order
CREATE TABLE "Order" (
    "id"         TEXT NOT NULL,
    "tenantId"   TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status"     "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "subtotal"   DECIMAL(10,2) NOT NULL,
    "discount"   DECIMAL(10,2) NOT NULL DEFAULT 0,
    "shipping"   DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total"      DECIMAL(10,2) NOT NULL,
    "notes"      TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Order_tenantId_idx" ON "Order"("tenantId");
CREATE INDEX "Order_tenantId_status_idx" ON "Order"("tenantId", "status");
CREATE INDEX "Order_tenantId_customerId_idx" ON "Order"("tenantId", "customerId");
CREATE INDEX "Order_tenantId_createdAt_idx" ON "Order"("tenantId", "createdAt");

-- CreateTable: OrderItem
CREATE TABLE "OrderItem" (
    "id"        TEXT NOT NULL,
    "orderId"   TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity"  INTEGER NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "total"     DECIMAL(10,2) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- AddForeignKey
ALTER TABLE "User"         ADD CONSTRAINT "User_tenantId_fkey"         FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey"   FOREIGN KEY ("userId")    REFERENCES "User"("id")    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Store"        ADD CONSTRAINT "Store_tenantId_fkey"        FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Product"      ADD CONSTRAINT "Product_tenantId_fkey"      FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Customer"     ADD CONSTRAINT "Customer_tenantId_fkey"     FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Live"         ADD CONSTRAINT "Live_tenantId_fkey"         FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveProduct"  ADD CONSTRAINT "LiveProduct_liveId_fkey"    FOREIGN KEY ("liveId")    REFERENCES "Live"("id")    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveProduct"  ADD CONSTRAINT "LiveProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Lead"         ADD CONSTRAINT "Lead_tenantId_fkey"         FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Lead"         ADD CONSTRAINT "Lead_liveId_fkey"           FOREIGN KEY ("liveId")    REFERENCES "Live"("id")    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Lead"         ADD CONSTRAINT "Lead_customerId_fkey"       FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Lead"         ADD CONSTRAINT "Lead_productId_fkey"        FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order"        ADD CONSTRAINT "Order_tenantId_fkey"        FOREIGN KEY ("tenantId")  REFERENCES "Tenant"("id")  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order"        ADD CONSTRAINT "Order_customerId_fkey"      FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem"    ADD CONSTRAINT "OrderItem_orderId_fkey"     FOREIGN KEY ("orderId")   REFERENCES "Order"("id")   ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItem"    ADD CONSTRAINT "OrderItem_productId_fkey"   FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
