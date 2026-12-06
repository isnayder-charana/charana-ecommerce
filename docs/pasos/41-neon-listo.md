# Paso 41: PostgreSQL en Neon, listo pero sin tráfico

## Qué hacemos

Creamos la base de datos de producción en **Neon** (PostgreSQL gratis), le aplicamos el esquema y comprobamos que la API sabe conectarse. La tienda en internet **sigue usando RDS**: el cambio de verdad es el paso 42.

```
apps/api/src/config/env.ts                          # nueva variable DATABASE_POOL_MAX (5 por defecto)
apps/api/src/shared/infrastructure/database/        # el pool de pg respeta ese máximo
infra/terraform/api.tf                              # la Lambda de la API usa DATABASE_POOL_MAX=2
infra/terraform/variables.tf                        # nueva variable neon_database_url (se usa en el paso 42)
infra/terraform/terraform.tfvars.example            # ejemplo de neon_database_url
```

## Las decisiones, una por una

### 1. Región: la misma que la Lambda

La API corre en Lambda en **us-east-2 (Ohio)**. Neon tiene esa misma región en AWS (`aws-us-east-2`). Así cada consulta viaja unos pocos milisegundos dentro de la misma zona; desde otra región serían decenas de milisegundos **por consulta**.

### 2. Dos cadenas de conexión: *pooled* y directa

Neon te da dos direcciones para la misma base:

| Cadena | Host | Pasa por | La usa |
| --- | --- | --- | --- |
| **Pooled** | `ep-…-pooler.us-east-2.aws.neon.tech` | PgBouncer (un "repartidor" de conexiones) | La API en Lambda |
| **Directa** | `ep-….us-east-2.aws.neon.tech` | Nada: va directo a PostgreSQL | `prisma migrate deploy`, desde tu PC |

**Por qué la Lambda usa la pooled:** cada instancia de Lambda es un proceso aparte con sus propias conexiones. Si llegan muchas peticiones, AWS arranca muchas instancias, y PostgreSQL tiene un límite de conexiones. PgBouncer recibe miles de conexiones de clientes y las reparte sobre unas pocas conexiones reales al servidor.

**Por qué las migraciones usan la directa:** PgBouncer en Neon trabaja en modo *transacción*: entre una transacción y la siguiente, tu conexión puede pasar a otro servidor. Las migraciones de Prisma necesitan una sola conexión de principio a fin (por ejemplo, para tomar un candado mientras migran).

### 3. Pocas conexiones por instancia: `DATABASE_POOL_MAX=2`

`pg` abre hasta 10 conexiones por proceso si no le dices nada. Una Lambda atiende **una petición a la vez**, y cada petición hace sus consultas una detrás de otra, así que 2 alcanzan con margen. Lo dejamos configurable con la variable `DATABASE_POOL_MAX` (5 por defecto en tu PC, 2 en Lambda). Con el límite de API Gateway del paso 30 (40 peticiones a la vez) son, como mucho, 80 conexiones hacia PgBouncer.

### 4. TLS: `sslmode=verify-full`

Neon solo acepta conexiones cifradas. La consola te da la cadena con `sslmode=require`, pero la cambiamos a **`sslmode=verify-full`**:

- `require`: cifra, pero (en el estándar de PostgreSQL) no comprueba **con quién** hablas.
- `verify-full`: cifra **y** comprueba que el certificado lo firme una autoridad de confianza y sea del host al que te conectas.

Neon usa certificados de una autoridad pública (como cualquier web con HTTPS), que Node ya trae. Por eso, a diferencia de RDS (paso 30), no hace falta meter ningún certificado en la imagen Docker. Lo probé contra un PostgreSQL con TLS: `pg` con `verify-full` rechaza un certificado que no reconoce.

Un detalle honesto: el CLI de Prisma (`prisma migrate deploy`) cifra la conexión, pero en mis pruebas no rechazó un certificado desconocido. Lo usamos solo desde tu PC y para migrar; la API, que es lo que corre siempre, sí verifica.

### 5. La base "se duerme"

En el plan gratuito, Neon apaga el servidor tras **5 minutos sin uso** y lo vuelve a encender con la primera conexión. Por eso el paso 38 dejó un `connectionTimeoutMillis` de 10 segundos. La primera visita tras un rato tarda un poco más; las siguientes, no. Es el precio de pagar 0 en vez de USD 18 al mes.

### 6. Neon no entra en Terraform

Existe un proveedor de Terraform para Neon, pero es de la comunidad y necesitaría otra clave de API guardada. Para un proyecto y una base, la consola es suficiente. Lo que **sí** queda en Terraform es la URL, como variable secreta (`neon_database_url`, `ephemeral`: no se guarda en el estado), lista para el paso 42.

### 7. Sin datos todavía

No corremos `pnpm db:seed` en Neon. Los productos de producción (con su stock real y su `version`) se copian desde RDS en el paso 42. Si sembráramos ahora, la copia chocaría con los mismos ids.

## Hazlo en tu PC

Todo en **Git Bash**, salvo la consola de Neon.

### 1. Crear el proyecto en Neon

1. Entra en [console.neon.tech](https://console.neon.tech) y crea una cuenta (puedes usar tu cuenta de GitHub). Si al terminar te ofrece comandos `neon init` / `neon env pull`, no hacen falta: escriben las cadenas en un `.env` y aquí las usamos solo cuando hacen falta. Elige ir a la consola.
2. **New Project**:
   - **Project name**: `charanatech`
   - **Postgres version**: **18** (la misma que `compose.yaml`)
   - **Cloud provider**: **AWS**
   - **Region**: **AWS US East 2 (Ohio)**
3. **Create**. Neon crea la base `neondb` y el usuario `neondb_owner`. Los usamos tal cual.

### 2. Copiar las dos cadenas

En el panel del proyecto, botón **Connect**:

1. Con **Connection pooling** desactivado, copia la cadena: es la **directa** (el host no lleva `-pooler`).
2. Activa **Connection pooling** y copia la otra: es la **pooled** (el host lleva `-pooler`).
3. En **las dos**, cambia `sslmode=require` por `sslmode=verify-full`.

Guárdalas en tu gestor de contraseñas. Llevan la contraseña dentro: **nunca** las pegues en el chat, en un commit ni en un issue.

### 3. Traer la rama

```bash
cd /d/Projects/charanatech
git fetch origin
git switch claude/project-thread-htkioi
git pull
pnpm install
```

### 4. Crear las tablas en Neon (cadena directa)

Corre estos comandos **de uno en uno** (si pegas varios juntos, `read` se traga la línea siguiente y la variable queda vacía):

```bash
cd apps/api
```

```bash
read -rs NEON_DIRECT
```

Pega la cadena **directa** y pulsa Enter. No se ve nada al pegar: `read -rs` guarda la cadena en una variable sin mostrarla ni dejarla en el historial de Git Bash. Comprueba que se guardó (muestra cuántos caracteres tiene, no la contraseña):

```bash
echo ${#NEON_DIRECT}
```

Debe salir un número de más de 100. Si sale `0`, repite el `read`.

```bash
DATABASE_URL="$NEON_DIRECT" pnpm db:deploy
```

Esperado: `Applying migration 20261205000000_init_postgres`, `Applying migration 20261205210000_product_search` y `All migrations have been successfully applied.` La primera vez puede tardar unos segundos más: Neon se está despertando.

### 5. Mirar la base por dentro

```bash
docker run --rm postgres:18.7-alpine \
  psql "$NEON_DIRECT&sslrootcert=system" -c '\d products'
```

`sslrootcert=system` le dice a `psql` que confíe en las autoridades públicas del sistema (con `verify-full` las necesita). Usamos la variante **alpine** de la imagen porque la normal (`postgres:18.7`) no trae esas autoridades instaladas y falla con `certificate verify failed`. Debes ver la tabla con sus 3 `CHECK` y el índice `products_search_idx`, igual que en tu PC.

### 6. La API de tu PC contra Neon (cadena pooled)

Esto prueba lo mismo que hará la Lambda: pooled, `verify-full` y despertar la base.

```bash
read -rs NEON_POOLED
```

Pega la cadena **pooled** y pulsa Enter. Luego:

```bash
DATABASE_URL="$NEON_POOLED" PERSISTENCE=database pnpm dev
```

En **otra** ventana de Git Bash:

```bash
curl -s http://localhost:3000/api/products
curl -s "http://localhost:3000/api/products?q=cable"
```

Esperado en las dos: `{"items":[],"page":1,"pageSize":12,"total":0,"totalPages":0}`. Vacío es lo correcto (todavía no hay datos), y la segunda prueba que la función de búsqueda existe en Neon. Si en cambio ves un error 500, mira la primera ventana y pégame el mensaje **sin la cadena de conexión**.

Para la API con `Ctrl+C`. Tu `apps/api/.env` no cambió: al volver a correr `pnpm dev` sin `DATABASE_URL=...` delante, vuelve a tu PostgreSQL local.

### 7. Fusionar y rechazar el Deploy

Fusiona el pull request y **rechaza el Deploy**, como en los pasos 38 a 40. Producción sigue en RDS.

### 8. Terraform: la URL de Neon y el pool de la Lambda

```bash
cd /d/Projects/charanatech
git switch main
git pull
```

En `infra/terraform/terraform.tfvars` agrega (con tu cadena **pooled**, ya con `verify-full`):

```hcl
# --- Paso 41 ---
neon_database_url = "postgresql://neondb_owner:...@ep-...-pooler.us-east-2.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require"
```

```bash
aws login --profile charanatech
cd infra/terraform
terraform plan
```

Esperado: **`Plan: 0 to add, 1 to change, 0 to destroy`**: la Lambda de la API recibe `DATABASE_POOL_MAX = "2"`. Si dice otra cosa, para y pégame el plan. Si la URL no tiene la forma correcta, Terraform lo dice antes de planear (por ejemplo, si te olvidaste del `-pooler` o del `verify-full`).

```bash
terraform apply
```

La imagen que corre hoy en Lambda (la de MySQL) ignora esa variable, así que la tienda no nota nada.

## Qué aprendimos

- Una base "serverless" como Neon separa el cómputo del almacenamiento: puede apagarse sola y cobrar 0 cuando nadie la usa, a cambio de un arranque en frío.
- Con Lambda, las conexiones se multiplican por instancias: se usa un pooler (PgBouncer) y pocas conexiones por proceso.
- Las migraciones van por la conexión directa; la aplicación, por la pooled.
- `sslmode=require` cifra; `verify-full` además comprueba con quién hablas.
