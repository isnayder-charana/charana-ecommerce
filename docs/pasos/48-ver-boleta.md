# Paso 48: ver la boleta en "Mis pedidos" (solo en local)

## Qué hacemos

La boleta ya se emite y se envía a SUNAT sola (paso 47), pero solo se veía en la base o en el log. Desde hoy:

1. billing responde **`GET /invoices/{orderId}`** con la boleta, el XML que se envió y el CDR que devolvió SUNAT. Tiene la forma de una ruta de **API Gateway**.
2. En el detalle de un pedido pagado aparece la tarjeta **"Boleta B001-… · Aceptada (SUNAT simulado)"**, con la op. gravada, el IGV y los dos XML.
3. **`scripts/billing-e2e.sh`** prueba todo el camino en unos segundos: cola → boleta → SOAP → CDR → endpoint.

Con esto se cierra la facturación (pasos 44 a 48). **Nada llega a producción**: en Vercel no existe `BILLING_URL`, así que la tarjeta no aparece.

```
apps/billing/src/
  application/get-invoice.use-case.ts              # la boleta de un pedido (solo lectura)
  infrastructure/http/invoices.http-handler.ts     # GET /invoices/{orderId}, con la forma de API Gateway
  infrastructure/http/local-http.ts                # en tu PC hace de API Gateway (puerto 8086)
  lambda/http-handler.ts                           # la misma pieza como Lambda (no se despliega)
  local.ts                                         # ahora también enciende el puerto 8086
apps/web/src/features/orders/
  invoice.ts                                       # el contrato con billing y quién puede ver la boleta
  invoice.actions.ts                               # Server Action: lee BILLING_URL en el servidor
  order-invoice.tsx                                # la tarjeta "Boleta electrónica"
scripts/billing-e2e.sh                             # la prueba de punta a punta
```

## Las decisiones, una por una

### 1. Un manejador con la forma de API Gateway

`createInvoicesHttpHandler` recibe un `APIGatewayProxyEventV2` y devuelve `{ statusCode, headers, body }`: lo mismo que una Lambda detrás de una HTTP API de API Gateway. No usa Express ni Nest. En tu PC, `local-http.ts` hace el papel de API Gateway: convierte cada petición HTTP en ese evento y escribe la respuesta. Es la misma idea del paso 47 con SQS: **el manejador no sabe dónde corre**.

| Petición                       | Respuesta                                        |
| ------------------------------ | ------------------------------------------------ |
| `GET /invoices/{orderId}`      | `200` con la boleta en JSON (con XML y CDR)      |
| Pedido todavía sin boleta      | `404 INVOICE_NOT_FOUND`                          |
| Otra ruta, o un id con `/`, `..` o espacios | `404 NOT_FOUND`                    |
| `POST`, `DELETE`…              | `405` con `Allow: GET`                           |
| Se cayó PostgreSQL             | `500` sin detalles (el detalle va al log)        |

El servidor local escucha **solo en `127.0.0.1`**: desde otra máquina de tu red no se llega.

### 2. ¿Quién puede ver una boleta?

billing no sabe de quién es cada pedido: solo guarda boletas. Si la tienda le preguntara directo desde el navegador, cualquiera que adivine un id vería la boleta de otro. Por eso el navegador **nunca habla con billing**:

```
navegador ──token──▶ Server Action (servidor de Next)
                       1. GET /api/orders/{id} con el token → la API responde 404 si no es tuyo
                       2. solo si es tuyo: GET {BILLING_URL}/invoices/{id}
```

La API ya sabía responder "no existe" cuando el pedido es de otra persona (paso 18). Reusamos esa regla en lugar de copiarla en billing. A este patrón se le llama **BFF** (backend for frontend). En AWS, la ruta de billing iría además con **autorización IAM**, nunca abierta a internet.

### 3. `BILLING_URL` sin `NEXT_PUBLIC_`

Las variables `NEXT_PUBLIC_*` se copian al código del navegador. `BILLING_URL` no lleva ese prefijo: solo la lee el servidor de Next. Si no existe (como en Vercel), la Server Action responde `disabled` **sin llamar a nadie** y la tarjeta no se dibuja. Así el mismo código sirve en los dos lados sin un `if (local)`.

### 4. La tarjeta pregunta hasta que la boleta se resuelve

La boleta se emite unos segundos después del pago. La tarjeta pregunta cada 3 s mientras no exista o siga `PENDING`, y se detiene a los 20 intentos (~1 minuto): los reintentos de billing pueden esperar minutos (paso 47) y no tiene sentido preguntar para siempre. Si recargas la página, vuelve a preguntar.

Solo se pregunta por pedidos que **pasaron por Pagado**, aunque después se hayan cancelado: la boleta ya se emitió (anularla sería una nota de crédito, que no hacemos).

### 5. La prueba de punta a punta deja el mensaje directo en la cola

`billing-e2e.sh` inventa un pedido pagado y lo deja en `charanatech-billing` con `awslocal` (viene dentro del contenedor de LocalStack, no necesitas el AWS CLI). No lo publica en el bus de EventBridge: ahí también lo leerían los workers de correo y de envío, con un pedido que no existe en la API. El camino completo (bus → regla → cola) lo pruebas comprando en la tienda. El script además envía **el mismo mensaje dos veces** y comprueba que la boleta no cambia.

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

### 2. La variable de la tienda

Agrega al final de `apps/web/.env`:

```bash
echo 'BILLING_URL=http://localhost:8086' >> apps/web/.env
```

### 3. Los tests

```bash
pnpm --filter @charanatech/billing test
pnpm --filter @charanatech/web test
```

Esperado: `106 passed` en billing y `154 passed` en web.

### 4. La prueba de punta a punta

En una terminal:

```bash
pnpm infra:up
pnpm dev
```

En otra:

```bash
scripts/billing-e2e.sh
```

Esperado:

```
1. ¿Está todo encendido?
  OK    simulador de SUNAT (http://localhost:8085/billService)
  OK    billing (http://localhost:8086)
  OK    cola charanatech-billing
2. Pedido pagado … → cola
  OK    mensaje enviado
3. Esperando la boleta (hasta 60 s)
  OK    B001-0000000N aceptada: 0 La Boleta numero B001-0000000N, ha sido aceptada
  OK    total 11597 = gravada 9828 + IGV 1769
  OK    trae el XML enviado y el CDR de SUNAT
4. El mismo mensaje otra vez (SQS entrega al menos una vez)
  OK    sigue siendo B001-0000000N (no se emitió otra)
```

Mira la boleta entera con el `curl` que imprime al final.

### 5. En la tienda

Con `stripe listen` encendido en otra terminal (el comando está en la guía 47), compra algo en <http://localhost:3001> con la tarjeta `4242 4242 4242 4242`. En el detalle del pedido, unos segundos después de "Pagado", aparece **Boleta electrónica** con el número, "Aceptada (SUNAT simulado)", la op. gravada, el IGV y los dos XML.

Prueba también con `SIM_FAILURE_RATE=1` en `apps/sunat-simulator/.env` (y `pnpm dev` otra vez): la tarjeta dice "Enviando a SUNAT" y "SUNAT no respondió (1 intento)".

## Qué decir en una entrevista

> "El microservicio de facturación expone su lectura como una ruta con la forma de API Gateway, y el mismo manejador corre en una Lambda o detrás de un adaptador HTTP local. El navegador nunca lo llama directo: una Server Action de Next primero le pregunta a la API si el pedido es del usuario, con su token, y solo entonces pide la boleta. Así la regla de autorización vive en un solo lugar. La URL del servicio es una variable solo del servidor; sin ella, la funcionalidad se apaga sola, que es lo que pasa en producción."

## Siguiente paso

Con esto termina la facturación. Lo que sigue es el documento aparte que explica a fondo cómo se aplicó SOAP en estos cinco pasos.
