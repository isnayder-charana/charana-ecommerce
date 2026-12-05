-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "sku" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "stock" INTEGER NOT NULL,
    "image_url" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- CreateIndex
CREATE INDEX "products_category_name_idx" ON "products"("category", "name");


-- Escrito a mano (Prisma no sabe declarar CHECK en schema.prisma).
-- MySQL tenía INTEGER UNSIGNED; Postgres no tiene enteros sin signo, así que la
-- base rechaza los negativos con restricciones CHECK. El dominio ya lo impide:
-- esto es la segunda línea de defensa si alguien escribe SQL a mano.
ALTER TABLE "products"
    ADD CONSTRAINT "products_price_cents_check" CHECK ("price_cents" >= 0),
    ADD CONSTRAINT "products_stock_check" CHECK ("stock" >= 0),
    ADD CONSTRAINT "products_version_check" CHECK ("version" >= 1);
