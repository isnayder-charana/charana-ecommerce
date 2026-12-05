# Paso 39: búsqueda de texto completo en PostgreSQL

## Qué hacemos

En el paso 38 la búsqueda quedó provisional, con `ILIKE`: recorre toda la tabla y "audifonos" no encuentra "Audífonos". Ahora usamos la **búsqueda de texto completo** de PostgreSQL, con un índice, y sin importar mayúsculas ni tildes. Es lo que hacía el índice `FULLTEXT` de MySQL, y un poco más.

```
apps/api/prisma/migrations/20261205210000_product_search/   # NUEVA: unaccent, función e índice GIN (SQL a mano)
apps/api/src/modules/catalog/.../prisma-product.repository.ts  # toTsQuery + consulta con $queryRaw
apps/api/src/modules/catalog/.../ts-query.spec.ts               # tests de toTsQuery (antes search-terms.spec.ts)
apps/api/test/integration/prisma-product.repository.integration-spec.ts  # 4 tests nuevos de búsqueda
```

## Las decisiones, una por una

### 1. Cómo busca PostgreSQL: `tsvector` y `tsquery`

PostgreSQL convierte cada texto en un **tsvector**: la lista de palabras que contiene, normalizadas, con su posición. "USB-C" se guarda entero y también por partes:

```
to_tsvector('simple', 'Cable USB-C a USB-C') → 'a':5 'c':4,8 'cable':1 'usb':3,7 'usb-c':2,6
```

Lo que busca el usuario se convierte en una **tsquery**: `cable:* & usb:*` significa "una palabra que empiece por *cable* **y** una que empiece por *usb*". El operador `@@` responde si un tsvector cumple una tsquery.

### 2. Configuración `simple`, no `spanish`

La configuración `spanish` quita las raíces de las palabras ("cargadores" → "cargador"), lo que ayuda con texto normal. Pero nuestros productos tienen nombres y marcas: "USB-C", "MagSafe", "1TB". Con `spanish`, algunos se recortan de formas raras. `simple` solo pasa a minúsculas, y como buscamos por prefijo (`:*`), "cargador" igual encuentra "cargadores".

### 3. Sin tildes, en los dos lados

La extensión `unaccent` quita las tildes de los productos dentro de la base. En la API hacemos lo mismo con lo que escribe el usuario (`normalize('NFD')` y quitar las marcas). Así "batería", "bateria" y "BATERIA" encuentran lo mismo.

### 4. Un índice sobre una función: por qué `IMMUTABLE`

Un **índice GIN** (*Generalized Inverted Index*) es como el índice al final de un libro: para cada palabra, la lista de productos que la contienen. Lo creamos sobre `products_search_document(name, description)`, una función nuestra.

PostgreSQL solo deja indexar funciones `IMMUTABLE` (mismo resultado siempre con los mismos datos). `unaccent()` es solo `STABLE`, porque busca su diccionario según el `search_path`, que puede cambiar. Al nombrar el diccionario con su esquema (`public.unaccent`), el resultado ya no depende de nada externo, y podemos declarar nuestra función `IMMUTABLE` con honestidad.

### 5. SQL propio solo donde hace falta, y siempre parametrizado

Prisma no sabe escribir `@@ to_tsquery(...)`, así que esa parte va con `$queryRaw`. Es una **plantilla etiquetada**: lo que va dentro de `${}` viaja como parámetro (`$1`, `$2`), nunca pegado al texto del SQL. Aun así, `toTsQuery` solo deja letras y números, así que los operadores de tsquery (`&`, `|`, `!`, `<->`) que alguien escriba no cambian la búsqueda: hay un test que lo prueba.

El SQL propio solo devuelve los **ids** que coinciden. El orden por nombre, las páginas y el total los sigue haciendo Prisma con esos ids, igual que antes.

### 6. Prisma no ve "deriva"

Extensiones, funciones e índices sobre expresiones no se pueden declarar en `schema.prisma`. Lo importante es que Prisma tampoco intente **borrarlos**. Lo comprobé: después de aplicar la migración, `prisma migrate dev --create-only` genera una migración vacía.

### 7. Las palabras cortas ahora cuentan

MySQL ignoraba las palabras de menos de 3 letras. PostgreSQL no: en "USB-C" la "c" también se busca (como prefijo). Por eso desaparece el filtro de longitud.

### 8. ¿Y `ILIKE` o `pg_trgm`?

- `ILIKE '%cable%'` no puede usar un índice normal: con muchos productos recorre toda la tabla.
- La extensión `pg_trgm` permite índices para `ILIKE` y tolera errores de tipeo ("cabel"). Es buena opción para autocompletar; para buscar palabras completas, el texto completo es más preciso. OpenSearch (fase 5) queda para búsquedas más avanzadas.

## Hazlo en tu PC

Todo en **Git Bash**.

### 1. Traer la rama

```bash
cd /d/Projects/charanatech
git fetch origin
git switch claude/project-thread-htkioi
git pull
pnpm install
```

### 2. Aplicar la migración

```bash
cd apps/api
pnpm db:deploy
```

Esperado: `Applying migration 20261205210000_product_search` y `All migrations have been successfully applied.`

### 3. Ver el índice (opcional)

```bash
docker compose exec postgres psql -U charanatech -c '\d products'
```

Al final de la lista de índices verás `"products_search_idx" gin (products_search_document(name::text, description))`.

Y para ver la búsqueda "por dentro":

```bash
docker compose exec postgres psql -U charanatech -c \
  "SELECT name FROM products WHERE products_search_document(name, description) @@ to_tsquery('simple', 'bateria:*')"
```

Esperado: `Audífonos inalámbricos Pulse` (su descripción dice "batería", con tilde).

### 4. Los tests

```bash
pnpm test
pnpm test:integration
cd ../..
```

Esperado: 203 unitarios y 27 de integración en la API, todos en verde.

### 5. Probar la tienda

```bash
pnpm dev
```

En `http://localhost:3000` busca "audifonos" (sin tilde) y "USB-C": ahora sí encuentran.

### 6. Cuando fusiones el pull request: rechaza el Deploy

Igual que en el paso 38: producción sigue en RDS (MySQL) hasta el paso 42.

## Qué aprendimos

- PostgreSQL trae búsqueda de texto completo: `tsvector` (lo que dice el texto), `tsquery` (lo que se busca) y `@@` (¿coincide?).
- Un índice GIN sobre una expresión hace rápida esa búsqueda; la expresión debe ser `IMMUTABLE`.
- Cuando el ORM no llega, SQL propio y parametrizado, en el adaptador y con tests de integración. El dominio sigue sin saber nada.
