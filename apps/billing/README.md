# apps/billing

Microservicio de **facturación electrónica** (pasos 45 a 48, **solo local**). Emite una boleta por
cada pedido pagado, la envía a SUNAT por SOAP (al simulador de `apps/sunat-simulator`) y guarda la
respuesta en **su propia base PostgreSQL** (`charanatech_billing`).

| Pieza                                                         | Qué es                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| `src/domain/invoice.ts`                                       | La boleta: serie, número, líneas, IGV y estados         |
| `src/domain/invoice-line.ts`                                  | Cómo se separa el IGV del precio                        |
| `src/application/issue-invoice.use-case.ts`                   | Emitir una sola boleta por pedido (idempotente)         |
| `src/infrastructure/persistence/prisma-invoice.repository.ts` | Numeración sin huecos ni repetidos en PostgreSQL        |
| `src/application/send-invoice.use-case.ts`                    | Enviar la boleta y anotar lo que respondió SUNAT        |
| `src/infrastructure/ubl/ubl-boleta.builder.ts`                | La boleta en XML UBL 2.1                                |
| `src/infrastructure/sunat/soap-sunat.gateway.ts`              | El cliente SOAP (node-soap + WS-Security)               |
| `src/infrastructure/sunat/sunat-codes.ts`                     | Qué código se acepta, se rechaza o se reintenta         |
| `src/infrastructure/messaging/billing-sqs.handler.ts`         | El manejador de la cola: backoff y fallos parciales     |
| `src/infrastructure/http/invoices.http-handler.ts`            | `GET /invoices/{orderId}` con la forma de API Gateway   |
| `src/local.ts` / `src/lambda/`                                | Corredor local (LocalStack + puerto 8086) y las Lambdas |
| `prisma/`                                                     | Esquema y migraciones de la base de facturación         |

```bash
pnpm --filter @charanatech/billing dev              # escucha la cola de LocalStack y atiende http://localhost:8086
pnpm --filter @charanatech/billing db:deploy        # aplica las migraciones
pnpm --filter @charanatech/billing test:integration # contra PostgreSQL (pnpm infra:up antes)
pnpm --filter @charanatech/billing invoice:demo     # emite una boleta de prueba dos veces
pnpm --filter @charanatech/billing invoice:send     # la emite y la envía al simulador (encendido)
```

No se despliega: `deploy.yml` solo construye `api` y `workers`. Explicación en
[`docs/pasos/45-dominio-facturacion.md`](../../docs/pasos/45-dominio-facturacion.md).
