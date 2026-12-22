-- CreateTable
CREATE TABLE "invoice_series" (
    "series" VARCHAR(4) NOT NULL,
    "last_number" INTEGER NOT NULL,

    CONSTRAINT "invoice_series_pkey" PRIMARY KEY ("series")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "order_id" VARCHAR(64) NOT NULL,
    "series" VARCHAR(4) NOT NULL,
    "number" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "line_extension_cents" INTEGER NOT NULL,
    "tax_cents" INTEGER NOT NULL,
    "payable_cents" INTEGER NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "issued_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "sunat_code" VARCHAR(8),
    "sunat_message" TEXT,
    "xml" TEXT,
    "cdr_xml" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_order_id_key" ON "invoices"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_series_number_key" ON "invoices"("series", "number");

-- Reglas que la base también hace cumplir (Prisma no sabe escribir CHECK: van a mano).
-- Si un bug en el código intentara guardar algo así, PostgreSQL lo rechaza.
ALTER TABLE "invoice_series" ADD CONSTRAINT "invoice_series_last_number_check" CHECK ("last_number" > 0);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_number_check" CHECK ("number" BETWEEN 1 AND 99999999);
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_status_check" CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REJECTED'));
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_amounts_check"
  CHECK ("line_extension_cents" >= 0 AND "tax_cents" >= 0 AND "payable_cents" = "line_extension_cents" + "tax_cents");
