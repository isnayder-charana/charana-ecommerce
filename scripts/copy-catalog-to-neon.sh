#!/usr/bin/env bash
# Paso 42: copia la tabla `products` de MySQL (RDS) a PostgreSQL (Neon), una
# sola vez, durante el corte. Copia ids, stock y `version` tal cual: los pedidos
# de DynamoDB guardan esos productId, así que no basta con volver a sembrar.
#
# Uso (desde la raíz del repo, en Git Bash, con la API pausada):
#   MYSQL_URL=$(MSYS_NO_PATHCONV=1 aws ssm get-parameter --name /charanatech/prod/database-url \
#     --with-decryption --query Parameter.Value --output text --profile charanatech)
#   read -rs NEON_URL     # pega la cadena DIRECTA de Neon (sin -pooler)
#   MYSQL_URL="$MYSQL_URL" NEON_URL="$NEON_URL" scripts/copy-catalog-to-neon.sh
#
# Solo usa Docker (las mismas imágenes del proyecto): no hace falta instalar
# los clientes de MySQL ni de PostgreSQL.
#
# Variables opcionales (para pruebas):
#   MYSQL_CA_FILE   certificado de la autoridad de MySQL (por defecto, el de RDS us-east-2)
#   DOCKER_NETWORK  red de Docker para los contenedores (por defecto, la normal)

set -euo pipefail
# Git Bash convierte los argumentos que empiezan por "/" en rutas de Windows.
export MSYS_NO_PATHCONV=1

: "${MYSQL_URL:?Falta MYSQL_URL (la URL actual de SSM, mysql://...)}"
: "${NEON_URL:?Falta NEON_URL (la cadena DIRECTA de Neon)}"

MYSQL_IMAGE=mysql:8.4.13
POSTGRES_IMAGE=postgres:18.7-alpine # la variante alpine trae las autoridades públicas
RDS_CA_URL=https://truststore.pki.rds.amazonaws.com/us-east-2/us-east-2-bundle.pem
# No se llama COLUMNS: bash reescribe esa variable con el ancho de la terminal.
PRODUCT_COLUMNS="id, sku, name, description, category, price_cents, currency, stock, image_url, version, created_at, updated_at"

# --- 1. Leer la URL de MySQL ------------------------------------------------
re='^mysql://([^:/@]+):([^@]+)@([^:/]+)(:([0-9]+))?/([^?]+)'
if [[ ! "$MYSQL_URL" =~ $re ]]; then
  echo "MYSQL_URL no tiene la forma mysql://usuario:clave@host:puerto/base" >&2
  exit 2
fi
mysql_user="${BASH_REMATCH[1]}"
mysql_password="${BASH_REMATCH[2]}"
mysql_host="${BASH_REMATCH[3]}"
mysql_port="${BASH_REMATCH[5]:-3306}"
mysql_db="${BASH_REMATCH[6]}"

if [[ "$NEON_URL" == *-pooler.* ]]; then
  echo "NEON_URL es la cadena pooled: usa la DIRECTA (sin -pooler) para copiar datos." >&2
  exit 2
fi
# libpq (psql) solo verifica el certificado si sabe en qué autoridades confiar.
if [[ "$NEON_URL" == *sslmode=verify-full* && "$NEON_URL" != *sslrootcert=* ]]; then
  NEON_URL="$NEON_URL&sslrootcert=system"
fi

workdir="$(mktemp -d)"
trap 'rm -rf "$workdir"' EXIT
# Ruta que entiende Docker Desktop en Windows (D:/...); en Linux, la normal.
workdir_docker="$(cd "$workdir" && (pwd -W 2>/dev/null || pwd))"

docker_net=()
[[ -n "${DOCKER_NETWORK:-}" ]] && docker_net=(--network "$DOCKER_NETWORK")

if [[ -n "${MYSQL_CA_FILE:-}" ]]; then
  cp "$MYSQL_CA_FILE" "$workdir/mysql-ca.pem"
else
  # Redirección de bash y no "curl -o": en Git Bash, curl.exe es un programa de
  # Windows y no siempre entiende rutas /tmp/... (curl: (23) error on write).
  curl --fail --silent --show-error --max-time 30 "$RDS_CA_URL" >"$workdir/mysql-ca.pem"
fi

# Corre una consulta en MySQL con TLS verificado (VERIFY_IDENTITY, como en el
# paso 29). La contraseña va por variable de entorno, no en la línea de comandos.
mysql_query() {
  docker run --rm "${docker_net[@]}" \
    -e MYSQL_PWD="$mysql_password" \
    -v "$workdir_docker:/work:ro" \
    "$MYSQL_IMAGE" \
    mysql --protocol=TCP --host="$mysql_host" --port="$mysql_port" --user="$mysql_user" \
    --ssl-mode=VERIFY_IDENTITY --ssl-ca=/work/mysql-ca.pem \
    --default-character-set=utf8mb4 --batch --skip-column-names \
    "$mysql_db" -e "$1"
}

# Corre psql contra Neon. -i deja pasar la entrada estándar (para \copy).
psql_run() {
  docker run --rm -i "${docker_net[@]}" \
    -e NEON_URL="$NEON_URL" -e PGTZ=UTC \
    "$POSTGRES_IMAGE" \
    sh -c 'exec psql "$NEON_URL" -v ON_ERROR_STOP=1 --quiet --no-align --tuples-only "$@"' psql "$@"
}

# --- 2. Neon debe estar vacío ----------------------------------------------
echo "1/4 Comprobando que la tabla de Neon está vacía..."
existing="$(psql_run -c 'SELECT COUNT(*) FROM products' | tr -d '[:space:]')"
if [[ "$existing" != "0" ]]; then
  echo "Neon ya tiene $existing productos: no copio nada para no mezclar datos." >&2
  echo "Si quieres repetir la copia, vacíala antes: TRUNCATE products;" >&2
  exit 1
fi

# --- 3. Exportar de MySQL ---------------------------------------------------
# --batch escribe una fila por línea, columnas separadas por tabulador, y
# escapa \t, \n y \\ igual que el formato "text" de COPY de PostgreSQL. Los
# NULL salen como la palabra NULL. Las fechas, en UTC con microsegundos.
echo "2/4 Exportando products de MySQL (RDS)..."
mysql_query "SELECT id, sku, name, description, category, price_cents, currency, stock, image_url, version,
  DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f'), DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f')
  FROM products ORDER BY id" >"$workdir/products.tsv"
echo "    $(wc -l <"$workdir/products.tsv" | tr -d ' ') filas exportadas"

# --- 4. Importar en Neon ----------------------------------------------------
# \copy es una sola operación: o entran todas las filas o ninguna.
echo "3/4 Importando en PostgreSQL (Neon)..."
psql_run -c "\\copy products ($PRODUCT_COLUMNS) FROM STDIN WITH (FORMAT text, NULL 'NULL')" \
  <"$workdir/products.tsv"

# --- 5. Comparar las dos bases ----------------------------------------------
echo "4/4 Comparando las dos bases (filas, suma de stock, suma de versiones)..."
summary_sql="SELECT CONCAT(COUNT(*), ' productos, stock total ', COALESCE(SUM(stock), 0), ', versiones ', COALESCE(SUM(version), 0)) FROM products"
in_mysql="$(mysql_query "$summary_sql" | tr -d '\r')"
in_neon="$(psql_run -c "$summary_sql" | tr -d '\r')"
echo "    MySQL: $in_mysql"
echo "    Neon:  $in_neon"

if [[ "$in_mysql" != "$in_neon" ]]; then
  echo "NO COINCIDEN. No cambies la URL en SSM; revisa antes qué falta." >&2
  exit 1
fi
echo "OK: las dos bases tienen lo mismo."
