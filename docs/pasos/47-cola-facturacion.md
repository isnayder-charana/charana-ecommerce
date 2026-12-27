# Paso 47: la cola de facturación, con reintentos y DLQ

## Qué hacemos

Hasta ahora la boleta la emitías tú con `invoice:send`. Desde hoy se emite **sola**: cuando un pedido se paga, la API publica `OrderPaid`, EventBridge lo deja en la cola **`charanatech-billing`**, y billing la lee, emite la boleta y la envía a SUNAT. Si SUNAT está caído, el mensaje **se reintenta con esperas cada vez más largas**. Si nunca se puede, termina en la **DLQ** para que alguien lo revise.

```
apps/api/src/modules/orders/application/order-events.ts   # OrderPaid lleva las líneas (único cambio que llega a producción)
apps/workers/src/shared/order-event.spec.ts               # los workers ignoran ese campo nuevo
infra/local/localstack/01-create-resources.sh             # cola charanatech-billing + DLQ (5 intentos) y su regla
apps/billing/src/
  application/bill-paid-order.use-case.ts                 # emitir + enviar
  infrastructure/messaging/order-paid.message.ts          # el contrato con la API (Zod)
  infrastructure/messaging/billing-sqs.handler.ts         # el manejador: backoff y fallos parciales
  infrastructure/messaging/sqs.ts                         # ChangeMessageVisibility y el corredor local
  infrastructure/container.ts                             # arma todo con los adaptadores reales
  local.ts                                                # en tu PC: lee la cola de LocalStack
  lambda/handler.ts                                       # la misma pieza como Lambda (no se despliega)
```

## Las decisiones, una por una

### 1. El evento lleva las líneas del pedido

Una boleta lista cada producto, pero `OrderPaid` solo traía el total. Ahora trae también `lines` (nombre, cantidad y precio unitario). Así billing no tiene que preguntarle nada a la API ni leer su base: el evento es una **"foto" completa** del pedido pagado.

Es el **único cambio de los pasos 44 a 48 que llega a producción**, porque está en la API. Es inofensivo: el campo es opcional, solo va en `OrderPaid`, y los workers lo ignoran (Zod descarta los campos que no conoce; hay un test que lo comprueba). En AWS no existe la cola de billing, así que nadie lo lee.

### 2. Una cola propia, con 5 intentos

`charanatech-billing` tiene su DLQ, como las demás colas, pero con **5 intentos en vez de 3**. Un correo que falla 3 veces probablemente tiene un problema real. En cambio, SUNAT puede estar caído varios minutos. La regla de EventBridge solo le manda `OrderPaid`.

### 3. Esperas crecientes (backoff exponencial)

Cuando un mensaje falla, SQS lo vuelve a mostrar al terminar su `VisibilityTimeout` (30 s). Si SUNAT está caído, reintentar cada 30 s solo lo satura más. Por eso, al fallar, billing **esconde el mensaje** con `ChangeMessageVisibility`, y cada vez más tiempo:

| Intento | Espera antes del siguiente |
| ------- | -------------------------- |
| 1       | 10 s                       |
| 2       | 30 s                       |
| 3       | 90 s                       |
| 4       | 270 s (4,5 min)            |
| 5       | → DLQ                      |

`ApproximateReceiveCount`, que SQS cuenta solo, dice en qué intento vamos. La espera tiene un tope de 15 minutos: SQS permitiría hasta 12 horas, pero con más espera un SUNAT ya recuperado tardaría demasiado en notarse.

### 4. Qué se reintenta y qué no

El manejador usa el resultado del paso 46:

| Qué pasó                                  | El mensaje           |
| ----------------------------------------- | -------------------- |
| Boleta aceptada o rechazada               | Se borra: terminó    |
| SUNAT caído, credenciales, tiempo agotado | Falla, con backoff   |
| Base de datos caída u otro error          | Falla, con backoff   |
| Mensaje inválido (no es un OrderPaid)     | Falla, sin backoff   |

Un **rechazo no se reintenta**: la boleta queda `REJECTED` en la base y el mensaje se borra. Reenviar la misma boleta daría el mismo rechazo. Un mensaje inválido tampoco se arregla esperando, así que no lleva backoff: va directo a gastar sus 5 intentos y llega pronto a la DLQ.

### 5. Duplicados: SQS entrega "al menos una vez"

El mismo `OrderPaid` puede llegar dos veces. Aquí no hace falta una tabla de "eventos procesados" como en los workers (paso 23), porque la base de billing ya lo impide: `UNIQUE(order_id)` evita una segunda boleta (paso 45), y una boleta ya aceptada no se reenvía (paso 46). Lo probé enviando el mismo pedido dos veces: el segundo mensaje dice `ya resuelta`.

### 6. El mismo manejador en Lambda y en tu PC

`createBillingSqsHandler` recibe un `SQSEvent` y devuelve `batchItemFailures`: la forma exacta de una Lambda conectada a SQS con `ReportBatchItemFailures`. En tu PC, `local.ts` hace lo que en AWS hace el event source mapping: pide mensajes, llama al manejador y borra los que salieron bien. `lambda/handler.ts` muestra cómo se conectaría en AWS, pero **no se despliega**: Terraform no lo conoce y `deploy.yml` no construye billing.

## Hazlo en tu PC

Todo en **Git Bash**, **de uno en uno**.

### 1. Traer la rama

```bash
cd /d/Projects/charanatech
git switch main && git pull
git switch claude/project-thread-rh000x
git pull
pnpm install
```

### 2. Variables nuevas de billing

Copia al final de `apps/billing/.env` el bloque `# Cola de pedidos pagados (paso 47)` de `.env.example`, o reemplaza el archivo:

```bash
cp apps/billing/.env.example apps/billing/.env
```

### 3. Reiniciar LocalStack (crea la cola nueva)

```bash
docker compose restart localstack
docker compose up -d --wait
```

Comprueba que la cola existe:

```bash
docker compose exec localstack awslocal sqs list-queues
```

Esperado: entre las demás, `charanatech-billing` y `charanatech-billing-dlq`.

### 4. Los tests

```bash
pnpm --filter @charanatech/billing test
pnpm --filter @charanatech/api test
pnpm --filter @charanatech/workers test
```

Esperado: `88 passed` en billing; la API y los workers con un test nuevo cada uno.

### 5. Toda la tienda encendida

```bash
pnpm dev
```

`pnpm dev` ahora también enciende el simulador de SUNAT y billing. En el log debe aparecer `[billing] Escuchando charanatech-billing`.

En **otra terminal**, enciende el reenvío de avisos de Stripe (paso 20). Sin él, la API nunca se entera del pago: el pedido se queda en "Pendiente de pago" y billing no recibe nada.

```bash
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.expired --forward-to localhost:3000/api/payments/webhook
```

Compra algo en <http://localhost:3001> con la tarjeta `4242 4242 4242 4242`. Unos segundos después del pago:

```
[billing] B001-0000000N del pedido … (intento 1): ACCEPTED · 0 La Boleta numero B001-0000000N, ha sido aceptada
```

### 6. SUNAT caído

Detén `pnpm dev` (Ctrl+C). Cambia `SIM_FAILURE_RATE=1` en `apps/sunat-simulator/.env`, vuelve a correr `pnpm dev` y compra otra cosa. Verás:

```
[billing] B001-… (intento 1): SUNAT no respondió bien, se reintentará · 0109 …
[billing]   próximo intento en 10 s
[billing] B001-… (intento 2): SUNAT no respondió bien, se reintentará · 0109 …
[billing]   próximo intento en 30 s
```

Antes del tercer intento, detén `pnpm dev`, vuelve a poner `SIM_FAILURE_RATE=0` y enciéndelo otra vez. El mensaje sigue esperando en la cola, así que el siguiente intento sale `ACCEPTED`, con `attempts` mayor que 0 en la base. Si dejas que pasen los 5 intentos sin arreglarlo (unos 7 minutos), el mensaje pasa a la DLQ:

```bash
docker compose exec localstack awslocal sqs get-queue-attributes \
  --queue-url http://localhost:4566/000000000000/charanatech-billing-dlq \
  --attribute-names ApproximateNumberOfMessages
```

## Qué decir en una entrevista

> "La facturación es un consumidor más de los eventos de pedidos: EventBridge enruta `OrderPaid` a su cola SQS. El manejador tiene la forma de una Lambda con partial batch response. Los fallos temporales de SUNAT se reintentan con backoff exponencial usando `ChangeMessageVisibility` sobre el contador de recepciones de SQS, y después de 5 intentos el mensaje va a una DLQ. Los rechazos no se reintentan, y la idempotencia la da la base: `UNIQUE(order_id)` y no reenviar boletas ya resueltas."

## Siguiente paso

Paso 48: ver la boleta en "Mis pedidos" (solo en local), una prueba completa automática y el README.
