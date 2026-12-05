-- Paso 39: búsqueda de texto completo de PostgreSQL (reemplaza a FULLTEXT de MySQL).
-- Escrita a mano: Prisma no sabe declarar extensiones, funciones ni índices
-- sobre expresiones en schema.prisma (y por eso tampoco intenta borrarlos).

-- 1. "unaccent" quita las tildes: "Audífonos" → "Audifonos".
CREATE EXTENSION IF NOT EXISTS unaccent SCHEMA public;

-- 2. El "documento" de búsqueda de un producto: nombre + descripción, sin
--    tildes, partido en palabras (tsvector). Configuración 'simple': solo pasa
--    a minúsculas, sin quitar raíces ("cargadores" no se reduce a "cargador"),
--    que con nombres de productos y marcas ("USB-C", "MagSafe") confunde más
--    de lo que ayuda.
--
--    Un índice solo acepta funciones IMMUTABLE (mismo resultado siempre).
--    unaccent() es solo STABLE porque busca su diccionario por search_path;
--    al nombrar el diccionario con su esquema (public.unaccent) el resultado
--    ya no depende de nada externo y podemos declararla IMMUTABLE.
CREATE FUNCTION products_search_document(name TEXT, description TEXT)
    RETURNS tsvector
    LANGUAGE sql
    IMMUTABLE
    PARALLEL SAFE
    RETURN to_tsvector(
        'simple'::regconfig,
        public.unaccent('public.unaccent'::regdictionary, coalesce(name, '') || ' ' || coalesce(description, ''))
    );

-- 3. Índice invertido (GIN): para cada palabra, la lista de productos que la
--    contienen. Es el equivalente al índice FULLTEXT de MySQL.
CREATE INDEX "products_search_idx" ON "products" USING GIN (products_search_document("name", "description"));
