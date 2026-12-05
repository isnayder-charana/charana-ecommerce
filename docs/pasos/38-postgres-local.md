# Paso 38: el catálogo pasa a PostgreSQL (en tu PC)

## Qué hacemos

Empezamos a mudar el catálogo y el stock de **MySQL** (RDS, unos USD 18 al mes) a **PostgreSQL** (Neon, gratis). En este paso el cambio es **solo local**: tu PC, los tests y el CI usan PostgreSQL. La tienda en internet sigue usando RDS sin cambios hasta el paso 42.

```
apps/api/prisma/schema.prisma                         # provider "postgresql", UUID nativo, timestamptz
apps/api/prisma/migrations/20261205000000_init_postgres/  # NUEVA migración inicial (+ CHECK escritos a mano)
apps/api/prisma/migrations/20261110213835_init/        # BORRADA (era SQL de MySQL)
apps/api/src/shared/infrastructure/database/prisma.ts  # @prisma/adapter-pg en vez de adapter-mariadb
apps/api/src/modules/catalog/.../prisma-product.repository.ts  # búsqueda provisional con ILIKE
apps/api/src/config/env.ts                             # DATABASE_URL debe empezar por postgresql://
compose.yaml, infra/local/postgres/                    # servicio postgres:18.7 en lugar de mysql:8.4.13
.github/workflows/ci.yml                               # el CI levanta PostgreSQL para los tests de integración
```

## Las decisiones, una por una

### 1. Solo cambia el adaptador: el dominio ni se entera

Esta es la prueba de fuego de la arquitectura hexagonal del paso 2. El puerto `ProductRepository` no cambió. `Product`, `Money`, `Sku`, los casos de uso y sus 200 tests unitarios tampoco. Solo cambian el adaptador de salida (`PrismaProductRepository`), la conexión (`prisma.ts`) y la infraestructura local.

### 2. Postgres 18, la misma versión que Neon

Neon crea los proyectos nuevos con **PostgreSQL 18** por defecto. Usamos `postgres:18.7` en `compose.yaml` y en el CI para no descubrir diferencias el día del corte.

Detalle de la imagen 18: los datos viven en `/var/lib/postgresql/18/docker`, así que el volumen se monta en `/var/lib/postgresql` (la carpeta padre). Es lo que pide la imagen oficial desde la versión 18.

### 3. Tipos: lo que MySQL tenía y Postgres no (y al revés)

| Columna | MySQL (antes) | PostgreSQL (ahora) | Por qué |
| --- | --- | --- | --- |
| `id` | `CHAR(36)` | `UUID` | Postgres tiene UUID nativo: 16 bytes en vez de 36 y valida el formato |
| `price_cents`, `stock`, `version` | `INTEGER UNSIGNED` | `INTEGER` + `CHECK (… >= 0)` | Postgres no tiene enteros sin signo |
| `created_at`, `updated_at` | `DATETIME(3)` | `TIMESTAMPTZ(3)` | Guarda el instante exacto, sin dudas de zona horaria |
| búsqueda | índice `FULLTEXT` | (paso 39) | Postgres busca texto de otra forma |

Los `CHECK` no se pueden escribir en `schema.prisma`, así que van **a mano** al final de la migración. Comprobé que `prisma migrate dev` no los ve como "diferencias": no intenta borrarlos. Hay un test de integración nuevo que intenta poner `stock = -1` saltándose el dominio y verifica que la base lo rechaza.

### 4. Una migración inicial nueva, no una "migración de MySQL a Postgres"

Las migraciones de Prisma son SQL de **un** motor: las de MySQL (con comillas invertidas, `utf8mb4`, `FULLTEXT`) no corren en Postgres. Como los datos de producción se copiarán aparte en el paso 42, lo más limpio es empezar el historial de nuevo: borrar la carpeta vieja y generar `init_postgres`. Eso se puede hacer **una vez**, antes de que exista ninguna base Postgres en producción.

### 5. `@prisma/adapter-pg`: el conector de siempre

Prisma 7 habla con la base mediante un *driver adapter*. Cambiamos `@prisma/adapter-mariadb` por `@prisma/adapter-pg`, que usa `pg` (node-postgres), el conector más usado en Node. Neon también ofrece su propio driver por HTTP/WebSocket, pero `pg` funciona igual con el Postgres de tu PC, el del CI y Neon, y no ata el código a un proveedor.

`prisma.ts` quedó más corto: con MySQL teníamos que traducir a mano `?sslcert=` a la opción `ssl` del conector. `pg` entiende la URL completa, TLS incluido (`?sslmode=verify-full`). Solo añadimos un `connectionTimeoutMillis` de 10 segundos, pensando en el paso 41: en el plan gratuito, Neon se duerme tras 5 minutos sin uso y la primera conexión lo despierta.

### 6. La búsqueda, provisional

FULLTEXT es de MySQL. Mientras llega la búsqueda de texto completo de Postgres (paso 39), buscamos cada palabra con `ILIKE` (sin distinguir mayúsculas) en el nombre **o** la descripción, y exigimos todas las palabras, como antes. Dos diferencias que el paso 39 corrige:

- `ILIKE '%cable%'` no puede usar un índice: recorre toda la tabla. Con 6 productos da igual; con 100 000, no.
- No ignora tildes: "audifonos" no encuentra "Audífonos". MySQL sí lo hacía (por su *collation* `utf8mb4_unicode_ci`).

`toFulltextQuery` pasa a llamarse `toSearchTerms` y devuelve las palabras sueltas. Como solo deja letras y números, símbolos como `%` o `_` (comodines de `LIKE`) no pueden colarse.

### 7. El CI cambia de base, pero no de nombre

El job de integración ahora levanta `postgres:18.7`. Su nombre ("Tests de integración (MySQL y DynamoDB)") se queda igual **a propósito**: el ruleset de `main` exige ese check por nombre, y si lo cambiamos aquí el PR quedaría bloqueado esperando un check que ya no existe. Lo renombramos en el paso 40, junto con el ruleset.

## Hazlo en tu PC

Todo en **Git Bash**.

### 1. Traer la rama

```bash
cd /d/Projects/charanatech
git fetch origin
git switch claude/project-thread-htkioi
pnpm install
```

`pnpm install` instala `@prisma/adapter-pg` y `pg`, y regenera el cliente de Prisma para PostgreSQL.

### 2. Actualizar tus `.env` (no están en git)

Tus archivos `.env` siguen apuntando a MySQL. En `apps/api/.env` cambia estas dos líneas:

```bash
DATABASE_URL=postgresql://charanatech:charanatech@localhost:5432/charanatech
TEST_DATABASE_URL=postgresql://charanatech:charanatech@localhost:5432/charanatech_test
```

Si tienes un `.env` en la raíz con `MYSQL_PORT`, `MYSQL_PASSWORD` o `MYSQL_ROOT_PASSWORD`, bórralas (los valores por defecto sirven).

### 3. Cambiar MySQL por PostgreSQL en Docker

```bash
docker compose up -d --wait --remove-orphans
docker compose ps
```

`mysql` ya no está en `compose.yaml`, así que para Docker Compose es un contenedor "huérfano": `--remove-orphans` lo para y lo borra. Sus datos quedan en el volumen `charanatech_mysql-data`, por si acaso. `docker compose ps` debe mostrar `postgres` como `healthy`.

### 4. Crear la tabla y cargar los productos

```bash
cd apps/api
pnpm db:deploy
pnpm db:seed
```

Esperado: `All migrations have been successfully applied.` y `Seed: 6 productos listos en charanatech`.

### 5. Los tests

```bash
pnpm test
pnpm test:integration
cd ../..
```

Esperado: todos en verde (202 unitarios y 23 de integración en la API). El de integración incluye el test nuevo del `CHECK`.

### 6. Probar la tienda

```bash
pnpm dev
```

Abre `http://localhost:3000`: deben salir los 6 productos. Busca "cable" y "teclad". Busca también "audifonos" sin tilde: **no** encontrará nada, y es lo esperado hasta el paso 39.

### 7. Mirar la base por dentro (opcional)

```bash
docker compose exec postgres psql -U charanatech -c '\d products'
```

Verás la columna `id` de tipo `uuid` y las tres restricciones `CHECK` al final.

### 8. Cuando fusiones el pull request: rechaza el Deploy

Al fusionar en `main`, el workflow **Deploy** pedirá tu aprobación en el environment `production`. **Recházalo** (botón *Reject*): la imagen nueva ya no sabe hablar con MySQL, y producción sigue en RDS hasta el paso 42. Lo mismo vale para los pasos 39, 40 y 41. En el paso 42 desplegamos la imagen nueva y cambiamos la base en el mismo momento.

Cuando termines, borra el volumen viejo de MySQL si no lo necesitas:

```bash
docker volume rm charanatech_mysql-data
```

## Qué aprendimos

- Con una arquitectura hexagonal, cambiar de motor de base de datos toca el adaptador y la infraestructura, no el negocio.
- Postgres no tiene enteros sin signo: se usan restricciones `CHECK`, que además documentan la regla en la propia base.
- Las migraciones son de un motor concreto; al cambiar de motor antes de tener datos en producción, se empieza el historial de nuevo.
- `ILIKE` sirve para salir del paso, pero no usa índices ni ignora tildes: por eso el paso 39.
