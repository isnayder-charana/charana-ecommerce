# Paso 45: el dominio de facturación y su propia base PostgreSQL

## Qué hacemos

Nace `apps/billing`, el microservicio que emitirá las boletas. Hoy aprende a **crear una boleta con número**, sin enviarla todavía (el envío por SOAP es el paso 46). Lo difícil de este paso no es el XML: es que **dos procesos a la vez nunca reciban el mismo número**, que **ningún número se pierda**, y que **un pedido tenga una sola boleta** aunque llegue dos veces.

```
apps/billing/
  prisma/schema.prisma                          # tablas invoice_series e invoices
  prisma/migrations/…_init/migration.sql        # + reglas CHECK escritas a mano
  src/domain/invoice-line.ts                    # precio con IGV → valor de venta + IGV
  src/domain/invoice.ts                         # la boleta y sus estados
  src/application/invoice.repository.ts         # el puerto
  src/application/issue-invoice.use-case.ts     # emitir una sola vez por pedido
  src/infrastructure/persistence/prisma-invoice.repository.ts  # la numeración en PostgreSQL
  src/scripts/issue-demo.ts                     # demostración
  test/integration/…integration-spec.ts         # concurrencia contra PostgreSQL de verdad
infra/local/postgres/02-billing-databases.sql   # crea charanatech_billing y su base de tests
.github/workflows/ci.yml                        # el CI corre los tests de integración de billing
```

## Las decisiones, una por una

### 1. Un microservicio, una base

La facturación no lee la base del catálogo ni la de pedidos: tiene la suya, `charanatech_billing`, en el mismo contenedor de PostgreSQL. Es la regla de los microservicios: **cada uno es dueño de sus datos**, y los demás le hablan por eventos o por su API. Si mañana la facturación se mudara a otro servidor (RDS, por ejemplo), solo cambiaría su `DATABASE_URL`. Lo que necesita del pedido le llegará en el evento `OrderPaid` (paso 47).

### 2. El IGV se calcula restando

Los precios de la tienda ya incluyen IGV. Para la boleta hay que separarlos. Por cada línea:

```
total           = cantidad × precio       3 × 12.99 = 38.97
valor de venta  = round(total / 1.18)      38.97 / 1.18 = 33.0254… → 33.03
IGV             = total − valor de venta   38.97 − 33.03 = 5.94
```

¿Por qué no `IGV = 18 % del valor de venta`? Porque 18 % de 33.03 es 5.9454…, que se redondea a 5.95, y 33.03 + 5.95 = 38.98: **un centavo más** de lo que pagó el cliente. Con la resta, venta + IGV es exactamente el total. Todo va en centavos enteros, como `Money` en la API.

### 3. La boleta tiene tres estados

`PENDING` (numerada, falta que SUNAT responda), `ACCEPTED` o `REJECTED`. Las dos últimas son finales: una boleta rechazada no se corrige, se emite otra con otro número. Mientras está `PENDING` puede registrar intentos fallidos (SUNAT caído) sin cambiar de estado: el paso 47 la reintentará. En el plan había un cuarto estado, "enviada", pero sobraba: una boleta enviada sin respuesta sigue pendiente.

### 4. El número sale de la base, en la misma transacción

La tabla `invoice_series` guarda el último número de cada serie. Para emitir:

```sql
BEGIN;
  INSERT INTO invoice_series (series, last_number) VALUES ('B001', 1)
  ON CONFLICT (series) DO UPDATE SET last_number = invoice_series.last_number + 1
  RETURNING last_number;          -- → 13
  INSERT INTO invoices (… number = 13 …);
COMMIT;
```

Tres cosas pasan aquí:

- **Sin repetidos.** El `UPDATE` bloquea la fila de `B001` hasta el `COMMIT`. Si otro proceso pide número a la vez, **espera** su turno y recibe el 14. No hace falta reintentar, como sí pasaba con el stock del catálogo (bloqueo optimista, paso 38).
- **Sin huecos.** Si el segundo `INSERT` falla, la transacción entera se deshace, el +1 incluido. SUNAT espera los números seguidos. Una secuencia de PostgreSQL (`SERIAL`) **no** sirve para esto: una secuencia nunca retrocede, así que un fallo dejaría un hueco.
- **La primera vez**, la serie no existe y el `ON CONFLICT` la crea con 1.

El precio de esto: las boletas se emiten de una en una. Para una tienda está bien. Una empresa que emite miles por segundo usaría varias series.

### 5. Un pedido, una boleta

SQS entrega cada mensaje **al menos una vez**: el mismo `OrderPaid` puede llegar dos veces. `IssueInvoiceUseCase` primero busca si el pedido ya tiene boleta. Pero dos procesos pueden buscar a la vez, no encontrar nada y los dos intentar crearla. Para eso está `UNIQUE(order_id)`: la base deja pasar a uno y al otro le da un error, que el caso de uso convierte en "devuelvo la que ganó". Y como ese `INSERT` fallido deshace su transacción, el número que había tomado vuelve a estar libre. El test de integración lo comprueba con 5 intentos simultáneos del mismo pedido.

### 6. La base también cuida las reglas

La migración agrega `CHECK` a mano (Prisma no sabe escribirlos): número entre 1 y 99 999 999, estado válido y `payable = venta + IGV`. Si un bug intentara guardar una boleta que no cuadra, PostgreSQL la rechaza.

### 7. Las líneas se guardan como JSON

Una boleta emitida no cambia nunca, y siempre se lee entera. Por eso sus líneas van en una columna `JSONB` (una "foto"), en vez de una tabla aparte con su `JOIN`.

## Hazlo en tu PC

Todo en **Git Bash**, **de uno en uno**.

### 1. Traer la rama e instalar

```bash
cd /d/Projects/charanatech
git switch main && git pull
git fetch origin claude/project-thread-rh000x
git switch claude/project-thread-rh000x
git pull
pnpm install
```

`pnpm install` también genera el cliente de Prisma de billing (`postinstall`).

### 2. Crear las bases

El script `02-billing-databases.sql` solo corre con un volumen nuevo, y el tuyo ya existe. Créalas a mano:

```bash
pnpm infra:up
docker compose exec postgres psql -U charanatech -d charanatech -c "CREATE DATABASE charanatech_billing"
docker compose exec postgres psql -U charanatech -d charanatech -c "CREATE DATABASE charanatech_billing_test"
```

Esperado: `CREATE DATABASE` dos veces.

### 3. Configurar y migrar

```bash
cp apps/billing/.env.example apps/billing/.env
pnpm --filter @charanatech/billing db:deploy
```

Esperado: `All migrations have been successfully applied.`

### 4. Los tests

```bash
pnpm --filter @charanatech/billing test
pnpm --filter @charanatech/billing test:integration
```

Esperado: `Tests: 29 passed` y `Tests: 6 passed`. Entre los de integración están las 20 boletas simultáneas numeradas del 1 al 20 y las 5 del mismo pedido que terminan siendo una.

### 5. Emitir una boleta

```bash
pnpm --filter @charanatech/billing invoice:demo pedido-demo-1
```

Esperado:

```
Intento 1: CREADA B001-00000001 para pedido-demo-1 · venta 72.86 + IGV 13.11 = 85.97 USD · PENDING
Intento 2: ya existía B001-00000001 para pedido-demo-1 · venta 72.86 + IGV 13.11 = 85.97 USD · PENDING
```

### 6. Mirar la base

```bash
docker compose exec postgres psql -U charanatech -d charanatech_billing \
  -c "SELECT series, number, order_id, payable_cents, status FROM invoices" \
  -c "SELECT * FROM invoice_series"
```

Esperado: una fila `B001 | 1 | pedido-demo-1 | 8597 | PENDING` y `B001 | 1`.

## Qué decir en una entrevista

> "En el microservicio de facturación la numeración es correlativa y sin huecos, como exige SUNAT. El número sale de una tabla de series con un `UPDATE … RETURNING` dentro de la misma transacción que inserta la boleta: el bloqueo de fila evita repetidos y el rollback evita huecos, cosa que una secuencia no garantiza. La idempotencia contra mensajes duplicados la da un `UNIQUE(order_id)`, y lo probé con inserciones concurrentes contra PostgreSQL de verdad."

## Siguiente paso

Paso 46: el cliente SOAP. La boleta `PENDING` se convierte en XML UBL, viaja al simulador y vuelve como `ACCEPTED` o `REJECTED`.
