-- Facturación (paso 45): el microservicio apps/billing es dueño de su propia base.
-- No comparte tablas con el catálogo: si un día se separa a otro servidor, nada cambia.
-- Se ejecuta solo la primera vez que arranca el contenedor (volumen vacío); si tu
-- volumen ya existía, la guía del paso 45 crea estas bases a mano.
CREATE DATABASE charanatech_billing OWNER charanatech;
CREATE DATABASE charanatech_billing_test OWNER charanatech;
