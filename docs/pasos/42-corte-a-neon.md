# Paso 42: el corte a Neon

## Qué hacemos

Hoy la tienda en internet deja de usar MySQL (RDS) y pasa a PostgreSQL (Neon). Es el único paso de la migración que toca producción, y lo hacemos con una **ventana de mantenimiento** de unos 15 minutos con la API pausada:

```
scripts/copy-catalog-to-neon.sh     # NUEVO: copia products de RDS a Neon y compara las dos bases
infra/terraform/ssm.tf              # /charanatech/prod/database-url ahora es la cadena pooled de Neon
infra/terraform/variables.tf        # neon_database_url pasa a ser obligatoria
scripts/smoke-prod.sh               # "el catálogo sale de PostgreSQL"
docs/pasos/41-neon-listo.md         # arreglos: read -rs de uno en uno, imagen alpine para psql
```

## El plan del corte

```
  tú                              la tienda
  ──────────────────────────────  ─────────────────────────────────────
  0. Fusionar el PR               sigue igual (RDS); el Deploy espera
  1. Anotar imagen y URL actuales sigue igual
  2. Pausar la API                ── sin catálogo ni compras ──┐
  3. Copiar datos a Neon                                       │ ~15 min
  4. terraform apply (SSM → Neon)                              │
  5. Quitar la pausa + aprobar Deploy                          │
  6. Deploy termina               ── vuelve, ahora con Neon ───┘
  7. Prueba de humo y una compra
  8. Apagar RDS (no borrarla)
```

## Las decisiones, una por una

### 1. ¿Por qué pausar la API?

Mientras copiamos, alguien podría comprar: el stock bajaría en MySQL **después** de copiarlo, y Neon quedaría con un stock viejo. Pausar la Lambda (concurrencia reservada en **0**) garantiza que nadie escribe durante la copia. Es lo más simple y seguro para una demo; una empresa con tráfico real usaría replicación continua (por ejemplo, AWS DMS) para cortar en segundos.

Mientras tanto:

- La tienda muestra error al cargar productos. Vercel sigue sirviendo las páginas.
- Los webhooks de Stripe fallan y **Stripe los reintenta** durante días: no se pierde ningún pago.
- Si había un pedido avanzando de estado, el worker reintenta desde SQS. Si tarda demasiado puede caer en la DLQ y llegarte el correo de alarma del paso 32: no compres nada durante la ventana y no pasará.

### 2. ¿Por qué copiar y no volver a sembrar?

Los pedidos en DynamoDB guardan el `productId` de cada línea, y el stock y la `version` en RDS reflejan las compras de prueba. Con `pnpm db:seed` los ids serían los mismos (el seed usa ids fijos), pero el **stock** volvería al inicial. Por eso copiamos la tabla tal cual.

### 3. El script de copia

`scripts/copy-catalog-to-neon.sh` usa solo Docker, con las mismas imágenes del proyecto:

1. Comprueba que la tabla de Neon esté **vacía** (si no, se niega: no mezcla datos).
2. Exporta `products` de MySQL con TLS verificado (`VERIFY_IDENTITY` y la autoridad de RDS, como en el paso 29). El formato de `mysql --batch` (tabuladores, `\n` escapado) es el mismo que entiende `COPY` de PostgreSQL.
3. Importa con `\copy` usando la cadena **directa** de Neon: o entran todas las filas o ninguna.
4. Compara las dos bases: número de productos, suma del stock y suma de las versiones. Si no coinciden, para y te dice que **no** cambies la URL.

Lo probé en mi entorno con un MySQL 8.4.13 y un PostgreSQL 18.7 con TLS, con tildes, comillas, saltos de línea, un `image_url` nulo y fechas con milisegundos: llegan iguales.

### 4. Cambiar la URL sin tocar nada más

El parámetro de SSM mantiene su nombre (`/charanatech/prod/database-url`), así que la Lambda y sus permisos no cambian: solo el valor. Como es `value_wo` (Terraform no guarda el valor), le subimos la versión **solo a ese parámetro** (`secrets_version + 1`), para que no reenvíe los demás secretos ni la contraseña de RDS.

### 5. ¿Por qué quitar la pausa antes de que termine el Deploy?

El Deploy, al final, comprueba `/api/health`. Si la API siguiera pausada, esa comprobación fallaría y el Deploy saldría en rojo aunque la imagen nueva estuviera puesta. Por eso quitamos la pausa y aprobamos el Deploy a la vez. Durante los minutos que tarda en construir la imagen, la imagen vieja (la de MySQL) no arranca con una URL de PostgreSQL (`DATABASE_URL` debe empezar por `mysql://` en ese código), así que la tienda sigue sin catálogo igual que con la pausa, hasta que la imagen nueva entra.

### 6. RDS se apaga, no se borra

Al final apagamos RDS. Mientras exista, volver atrás es rápido (ver "Si algo sale mal"). AWS la **vuelve a encender sola a los 7 días**: antes de eso hacemos el paso 43, que la borra con una copia final (snapshot).

## Hazlo en tu PC

Todo en **Git Bash**. Corre los comandos **de uno en uno**. Ten a mano la cadena **directa** de Neon (la del paso 41).

### 0. Antes de empezar

```bash
cd /d/Projects/charanatech
aws login --profile charanatech
```

RDS debe estar encendida (la copia lee de ahí):

```bash
aws rds describe-db-instances --db-instance-identifier charanatech \
  --query 'DBInstances[0].DBInstanceStatus' --output text --profile charanatech
```

Debe decir `available`. Si dice `stopped`, enciéndela y espera unos 5 minutos:

```bash
aws rds start-db-instance --db-instance-identifier charanatech --profile charanatech
```

```bash
aws rds wait db-instance-available --db-instance-identifier charanatech --profile charanatech
```

Fusiona el pull request de este paso. Al terminar el CI, el **Deploy** pedirá aprobación: **todavía no lo apruebes**, déjalo esperando.

```bash
git switch main
git pull
```

### 1. Anotar lo que hay ahora (para volver atrás si hace falta)

```bash
OLD_IMAGE=$(aws lambda get-function --function-name charanatech-api \
  --query Code.ImageUri --output text --profile charanatech)
```

```bash
echo "$OLD_IMAGE"
```

Copia esa línea en un bloc de notas: es la imagen actual (MySQL).

```bash
MYSQL_URL=$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /charanatech/prod/database-url \
  --with-decryption --query Parameter.Value --output text --profile charanatech)
```

```bash
echo ${#MYSQL_URL}
```

Debe salir un número de más de 100 (es la URL actual de RDS, con contraseña: no la imprimas).

### 2. Pausar la API (empieza la ventana)

```bash
aws lambda put-function-concurrency --function-name charanatech-api \
  --reserved-concurrent-executions 0 --profile charanatech
```

Abre la tienda: el catálogo ya no carga. Es lo esperado.

### 3. Copiar los productos a Neon

```bash
read -rs NEON_URL
```

Pega la cadena **directa** de Neon (sin `-pooler`, con `sslmode=verify-full`) y pulsa Enter.

```bash
echo ${#NEON_URL}
```

```bash
MYSQL_URL="$MYSQL_URL" NEON_URL="$NEON_URL" scripts/copy-catalog-to-neon.sh
```

Esperado al final:

```
4/4 Comparando las dos bases (filas, suma de stock, suma de versiones)...
    MySQL: 6 productos, stock total …, versiones …
    Neon:  6 productos, stock total …, versiones …
OK: las dos bases tienen lo mismo.
```

Si dice **NO COINCIDEN** o falla antes, **para aquí**: quita la pausa (punto 5, solo el primer comando) y la tienda vuelve tal cual estaba, con RDS. Pégame el mensaje.

### 4. Cambiar la URL en SSM

```bash
cd infra/terraform
terraform plan
```

Esperado: **`Plan: 0 to add, 1 to change, 0 to destroy`**, solo `aws_ssm_parameter.database_url` (cambia `value_wo_version`). Si sale cualquier otra cosa, para y pégamelo.

```bash
terraform apply
```

```bash
cd ../..
```

### 5. Quitar la pausa y aprobar el Deploy

```bash
aws lambda delete-function-concurrency --function-name charanatech-api --profile charanatech
```

Enseguida, en GitHub: **Actions → Deploy** (el que está esperando) → **Review deployments** → marca `production` → **Approve and deploy**.

Tarda unos 5 minutos: construye las imágenes, las sube a ECR, cambia las Lambdas y comprueba `/api/health`. Espera a que salga en verde.

### 6. Prueba de humo

```bash
API=$(terraform -chdir=infra/terraform output -raw api_url)
```

```bash
scripts/smoke-prod.sh "$API" https://charana-ecommerce.vercel.app
```

Debe salir todo en verde, con **"el catálogo sale de PostgreSQL (6 productos)"**. La primera petición puede tardar unos segundos más: Neon se está despertando.

### 7. Una compra de verdad (de prueba)

En [charana-ecommerce.vercel.app](https://charana-ecommerce.vercel.app):

1. Busca "audifonos" (sin tilde): ahora sí lo encuentra.
2. Mira el stock de un producto, cómpralo con la tarjeta `4242 4242 4242 4242` y espera a que el pedido llegue a **Entregado**.
3. Vuelve al producto: el stock bajó. Esa escritura ya fue a Neon.

### 8. Apagar RDS

```bash
aws rds stop-db-instance --db-instance-identifier charanatech --profile charanatech
```

Desde aquí, RDS no cobra la instancia (sí el disco, unos centavos al día). Se vuelve a encender sola en 7 días: haremos el paso 43 antes.

Borra las variables con secretos de la sesión de Git Bash:

```bash
unset MYSQL_URL NEON_URL
```

## Si algo sale mal

**Antes del punto 4** (la URL todavía es la de RDS): quita la pausa y listo, nada cambió.

```bash
aws lambda delete-function-concurrency --function-name charanatech-api --profile charanatech
```

**Después del punto 4** (con RDS todavía encendida), en este orden:

1. Volver a poner la URL de RDS en SSM (usa la `MYSQL_URL` del punto 1; si cerraste Git Bash, la contraseña está en tu `terraform.tfvars`):

   ```bash
   MSYS_NO_PATHCONV=1 aws ssm put-parameter --name /charanatech/prod/database-url \
     --type SecureString --overwrite --value "$MYSQL_URL" --profile charanatech
   ```

2. Volver a la imagen anterior (la que anotaste en el punto 1):

   ```bash
   aws lambda update-function-code --function-name charanatech-api \
     --image-uri "$OLD_IMAGE" --profile charanatech
   ```

3. Avísame: revertimos el PR para que el código y Terraform vuelvan a coincidir con lo que corre.

**Si RDS ya está apagada**, enciéndela primero (punto 0) y luego lo mismo.

## Qué aprendimos

- Un corte de base de datos tiene tres partes: congelar las escrituras, copiar y **verificar**, y cambiar a dónde apunta la aplicación.
- Verificar con números (filas, suma del stock) antes de cambiar la URL es lo que convierte una copia en una migración segura.
- Mantener el nombre del parámetro de SSM hizo que el cambio de base fuera un solo valor, sin tocar la Lambda ni sus permisos.
- Siempre con un camino de vuelta: imagen anterior anotada, URL anterior guardada y RDS apagada, no borrada.
