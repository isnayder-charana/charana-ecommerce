-- Se ejecuta solo la primera vez que arranca el contenedor (volumen vacío).

-- Base separada para los tests de integración.
-- En la imagen oficial, POSTGRES_USER (charanatech) es superusuario: puede crear
-- la "shadow database" que Prisma Migrate usa en `prisma migrate dev`.
-- En Neon (paso 41) el usuario de la app no lo es.
CREATE DATABASE charanatech_test OWNER charanatech;
