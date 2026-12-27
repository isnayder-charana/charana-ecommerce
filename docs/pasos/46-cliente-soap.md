# Paso 46: el cliente SOAP que envía la boleta a SUNAT

## Qué hacemos

En el paso 44 construimos el servidor SOAP (el simulador) y en el 45 la boleta con su número. Hoy los unimos: `apps/billing` convierte la boleta en **XML UBL 2.1**, la envía con **node-soap** y anota la respuesta. Lo más importante del paso es **entender cada respuesta**: cuál significa "aceptada", cuál "rechazada" y cuál "inténtalo más tarde".

```
apps/billing/src/
  application/ports.ts                         # InvoiceXmlBuilder, SunatGateway y SunatResult
  application/send-invoice.use-case.ts         # enviar y anotar la respuesta
  infrastructure/ubl/ubl-boleta.builder.ts     # la boleta en XML UBL 2.1
  infrastructure/sunat/soap-sunat.gateway.ts   # el cliente SOAP
  infrastructure/sunat/sunat-codes.ts          # la tabla de decisiones
  infrastructure/env.ts                        # dónde está SUNAT y con qué usuario
  scripts/send-demo.ts                         # emitir + enviar, para probarlo a mano
apps/billing/test/integration/soap-sunat.gateway.integration-spec.ts  # contra el simulador encendido
.github/workflows/ci.yml                       # el CI enciende el simulador para esos tests
```

## Las decisiones, una por una

### 1. El XML UBL 2.1

UBL (Universal Business Language) es un estándar internacional para documentos comerciales, y SUNAT lo adoptó para sus comprobantes. Nuestra boleta lleva lo esencial:

- quién emite (`AccountingSupplierParty`, con el RUC y `schemeID="6"`, que en el catálogo de SUNAT significa "RUC"),
- a quién (`AccountingCustomerParty`: `CLIENTES VARIOS`, sin documento, algo que SUNAT permite en boletas de montos bajos),
- el IGV (`TaxTotal`, con el código `1000`/`IGV`/`VAT` del catálogo de tributos),
- los totales (`LegalMonetaryTotal`) y una `InvoiceLine` por producto, con el precio con IGV (`PricingReference`) y sin IGV (`Price`).

Falta una pieza que SUNAT real exige: la **firma digital** (XMLDSig) dentro de `<ext:UBLExtensions>`, hecha con el certificado de la empresa. Dejamos marcado dónde iría. Los textos pasan por `escapeXml`: un producto llamado `Cable <USB-C> & más` rompería el XML si no.

### 2. node-soap arma el cliente leyendo el WSDL

```ts
const client = await soap.createClientAsync(`${url}?wsdl`, {}, url);
client.setSecurity(new soap.WSSecurity(usuario, clave));
const [respuesta] = await client.sendBillAsync({ fileName, contentFile }, { timeout });
```

Nadie escribió `sendBillAsync`: node-soap lo creó al leer el `<wsdl:operation name="sendBill">` del contrato. El WSDL se lee **una sola vez** y el cliente se reutiliza. Si esa primera lectura falla (el simulador está apagado), se descarta y se vuelve a intentar en el siguiente envío. `WSSecurity` agrega el `<wsse:UsernameToken>` al Header de cada mensaje, y `timeout` evita esperar para siempre a un SUNAT que no contesta.

### 3. Tres resultados posibles, no excepciones

El adaptador **nunca lanza** por algo que diga SUNAT. Todo termina en un `SunatResult`:

| Respuesta de SUNAT                                   | Resultado  | La boleta queda           |
| ---------------------------------------------------- | ---------- | ------------------------- |
| CDR con `ResponseCode` 0 (o 4000+, con observaciones) | `accepted` | `ACCEPTED`, con su CDR    |
| Fault `1033` "ya registrado"                         | `accepted` | `ACCEPTED`, sin CDR       |
| Fault o CDR con código 2000-3999                     | `rejected` | `REJECTED`                |
| Fault `0109` (servicio caído) u otra excepción        | `retry`    | `PENDING`, +1 intento     |
| Sin respuesta (apagado, tiempo agotado)              | `retry`    | `PENDING`, +1 intento     |

Hay dos casos que merecen explicación:

- **1033 es una buena noticia.** Significa que un envío anterior **sí llegó**, pero su respuesta se perdió (se cortó la red, se agotó el tiempo). La boleta está registrada en SUNAT, así que para nosotros está aceptada. No tenemos su CDR: en SUNAT real se pediría con otra operación (`getStatusCdr`).
- **Credenciales malas (0102) no rechazan la boleta.** La boleta está bien: lo que falla es nuestra configuración. Por eso se reintenta. Si nadie lo arregla, el paso 47 la manda a la cola de fallidos para que alguien la revise.

La regla de fondo: **solo se marca REJECTED lo que SUNAT leyó y no aceptó**. Todo lo demás sigue PENDING, porque no se registró nada.

### 4. El caso de uso no sabe de SOAP

`SendInvoiceUseCase` pide el XML a un puerto (`InvoiceXmlBuilder`), lo entrega a otro (`SunatGateway`) y aplica el resultado a la boleta: `accept`, `reject` o `recordFailedAttempt`. Si la boleta ya no está PENDING, no la reenvía: el resultado sería un 1033 inútil. ZIP, base64, Faults y CDR viven solo en el adaptador. Cambiar el simulador por el SUNAT beta sería cambiar `SUNAT_URL` y las credenciales.

### 5. Dos tipos de tests

- **Unitarios** (`soap-sunat.gateway.spec.ts`): un cliente falso devuelve cada tipo de respuesta y se comprueba la decisión. Son rápidos y cubren los casos raros, como un CDR ilegible o un WSDL que no carga.
- **De contrato** (`soap-sunat.gateway.integration-spec.ts`): el XML de verdad viaja al simulador de verdad. Si nuestro UBL o nuestro sobre no fueran lo que el servicio espera, falla aquí. El CI enciende el simulador antes de correrlos.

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

### 2. Agregar las variables de SUNAT

Copia al final de `apps/billing/.env` el bloque `# SUNAT (paso 46)` de `apps/billing/.env.example`. O, si no cambiaste nada en tu `.env`:

```bash
cp apps/billing/.env.example apps/billing/.env
```

### 3. Encender el simulador (terminal 1)

```bash
pnpm --filter @charanatech/sunat-simulator dev
```

### 4. Los tests (terminal 2)

```bash
pnpm infra:up
pnpm --filter @charanatech/billing test
pnpm --filter @charanatech/billing test:integration
```

Esperado: `Tests: 67 passed` y `Tests: 11 passed`. Los 5 nuevos de integración hablan con el simulador: en la terminal 1 verás `aceptado`, `1033`, `2005` y `0102`.

### 5. Emitir y enviar una boleta

```bash
pnpm --filter @charanatech/billing invoice:send pedido-46-a
```

Esperado:

```
Emitida B001-0000000N para pedido-46-a
SUNAT: ACCEPTED · 0 La Boleta numero B001-0000000N, ha sido aceptada
```

Si lo corres de nuevo con el mismo pedido, dirá `Ya existía` y `ya resuelta`: no se reenvía.

### 6. SUNAT caído

Detén el simulador (Ctrl+C en la terminal 1) y envía otro pedido:

```bash
pnpm --filter @charanatech/billing invoice:send pedido-46-b
```

Esperado: `SUNAT: PENDING (se puede reintentar) · sin respuesta de SUNAT: connect ECONNREFUSED…`. Enciende el simulador otra vez y repite **el mismo** comando: ahora sale `ACCEPTED`. Por ahora el reintento lo haces tú; en el paso 47 lo hará la cola SQS.

### 7. Mirar la base

```bash
docker compose exec postgres psql -U charanatech -d charanatech_billing \
  -c "SELECT number, order_id, status, attempts, sunat_code, left(cdr_xml, 40) AS cdr FROM invoices ORDER BY number"
```

Esperado: `pedido-46-b` con `ACCEPTED`, `attempts = 1` y su CDR. Las boletas del paso 45 siguen `PENDING`, porque nunca se enviaron.

## Qué decir en una entrevista

> "El cliente SOAP lo genera node-soap a partir del WSDL, con WS-Security en el Header. El adaptador nunca lanza por una respuesta de SUNAT: la traduce a aceptada, rechazada o reintentar. Solo se rechaza lo que SUNAT leyó y no aceptó (códigos 2000 a 3999). El 1033, 'ya registrado', cuenta como aceptada, porque significa que un envío anterior llegó y solo se perdió la respuesta. Cualquier excepción o falta de respuesta deja la boleta pendiente para reintentar. Tengo tests de contrato que mandan el XML real al simulador en el CI."

## Siguiente paso

Paso 47: la cola SQS. Los pedidos pagados llegarán solos por EventBridge, y los reintentos con espera creciente y la cola de fallidos (DLQ) reemplazarán al "repite el comando".
