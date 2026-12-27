# apps/billing

Microservicio de **facturación electrónica** (pasos 45 a 48, **solo local**). Emite una boleta por
cada pedido pagado, la envía a SUNAT por SOAP (al simulador de `apps/sunat-simulator`) y guarda la
respuesta en **su propia base PostgreSQL** (`charanatech_billing`).

| Pieza                                                         | Qué es                                           |
| ------------------------------------------------------------- | ------------------------------------------------ |
| `src/domain/invoice.ts`                                       | La boleta: serie, número, líneas, IGV y estados  |
| `src/domain/invoice-line.ts`                                  | Cómo se separa el IGV del precio                 |
| `src/application/issue-invoice.use-case.ts`                   | Emitir una sola boleta por pedido (idempotente)  |
| `src/infrastructure/persistence/prisma-invoice.repository.ts` | Numeración sin huecos ni repetidos en PostgreSQL |
| `prisma/`                                                     | Esquema y migraciones de la base de facturación  |

```bash
pnpm --filter @charanatech/billing db:deploy        # aplica las migraciones
pnpm --filter @charanatech/billing test:integration # contra PostgreSQL (pnpm infra:up antes)
pnpm --filter @charanatech/billing invoice:demo     # emite una boleta de prueba dos veces
```

No se despliega: `deploy.yml` solo construye `api` y `workers`. Explicación en
[`docs/pasos/45-dominio-facturacion.md`](../../docs/pasos/45-dominio-facturacion.md).
