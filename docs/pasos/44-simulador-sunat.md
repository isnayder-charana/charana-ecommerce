# Paso 44: un simulador de SUNAT con SOAP

## Qué hacemos

Empieza la facturación electrónica (pasos 44 a 48, **solo en local**). Cuando un pedido se pague, un microservicio nuevo emitirá una **boleta** y la enviará a SUNAT por **SOAP**. Pero SUNAT de verdad pide un certificado digital y una cuenta SOL, así que primero construimos **un SUNAT de mentira** que habla el mismo idioma: recibe la boleta, la revisa y devuelve una constancia.

```
apps/sunat-simulator/
  wsdl/billService.wsdl                 # el contrato SOAP (léelo: está comentado)
  src/domain/sunat-error.ts             # los códigos de error y de qué lado está la culpa
  src/domain/file-name.ts               # 20000000001-03-B001-00000001.zip → RUC, tipo, serie, número
  src/domain/bill-document.ts           # las reglas: las líneas suman, IGV 18 %, total = venta + IGV
  src/application/send-bill.use-case.ts # la operación sendBill, paso a paso
  src/application/cdr.ts                # la constancia (CDR) que se devuelve
  src/infrastructure/soap-server.ts     # node-soap: publica el WSDL y atiende los sobres
  src/infrastructure/fflate-zip.ts      # ZIP en base64, ida y vuelta
  src/infrastructure/ubl-reader.ts      # lee el XML UBL de la boleta
  src/scripts/send-sample.ts            # un cliente de prueba para ver el protocolo
README.md                               # la app nueva en la estructura y la bitácora
```

## Las decisiones, una por una

### 1. SOAP en dos frases

En REST eliges la URL y el verbo (`GET /orders/12`) y mandas JSON. En SOAP hay **una sola URL** y siempre se hace `POST` con un **sobre XML** (`<soap:Envelope>`). Dentro van un `<soap:Header>` (datos sobre el mensaje, como las credenciales) y un `<soap:Body>` (la operación y sus datos). Si algo sale mal, el `Body` trae un `<soap:Fault>` en lugar de la respuesta.

Lo que SOAP agrega es un **contrato formal**, el WSDL. Por eso lo siguen usando el Estado, los bancos y SUNAT: el cliente sabe exactamente qué enviar antes de enviar nada.

### 2. El WSDL, escrito a mano

`wsdl/billService.wsdl` se lee de abajo hacia arriba: `service` dice **dónde** está, `binding` **cómo** se habla (SOAP 1.1, estilo document/literal), `portType` **qué** operaciones hay, `message` qué entra y qué sale, y `types` la forma exacta de cada XML. Lo escribimos a mano, y no copiando el de SUNAT, para que puedas leerlo entero en un par de minutos. Solo tiene `sendBill`, con los mismos nombres de SUNAT: `fileName`, `contentFile` y `applicationResponse`.

### 3. Lo que viaja: XML dentro de un ZIP dentro de base64

SUNAT no recibe el XML de la boleta suelto. Lo recibe **comprimido en un ZIP**, y ese ZIP va en **base64** (texto) porque un sobre XML no puede llevar bytes sueltos. El nombre del archivo dice quién emite y qué es: `20000000001-03-B001-00000001.zip` es el RUC, el tipo (03 = boleta) y la serie con su número. La respuesta viene igual: un ZIP en base64 con el CDR adentro.

### 4. WS-Security: las credenciales van en el Header

SUNAT no usa un token en la URL ni una cabecera HTTP `Authorization`: usa **WS-Security**, un estándar de SOAP. El cliente agrega `<wsse:Security><wsse:UsernameToken>` con el usuario (RUC + usuario SOL, por ejemplo `20000000001MODDATOS`) y la clave. El simulador acepta la empresa de prueba que SUNAT publica para su servicio beta, así que no hay ningún secreto en el código. Cuando imprime los sobres, reemplaza la clave por `***`.

### 5. Los errores son SOAP Faults con código

Cada error del simulador tiene un código y un lado (`sunat-error.ts`):

| Código    | Qué significa                         | Lado   |
| --------- | ------------------------------------- | ------ |
| 0102      | Usuario o clave incorrectos           | Client |
| 0109      | Servicio no disponible (fallo simulado) | Server |
| 0151      | Nombre del archivo incorrecto         | Client |
| 0154      | El RUC no es el del usuario           | Client |
| 0156      | ZIP roto o sin el XML esperado        | Client |
| 0306      | XML ilegible                          | Client |
| 1033      | Ese número ya se registró             | Client |
| 2001-2005 | Rechazo: la boleta no cuadra          | Client |

Viajan en el `faultcode`, como hace SUNAT: `soap:Client.0151` o `soap:Server.0109`. El lado es la pista clave para el paso 47: **Client** quiere decir que lo enviado está mal, y reenviarlo igual no sirve. **Server** quiere decir que falló el servicio, y reintentar más tarde sí puede servir. Los rangos imitan a SUNAT (excepciones por debajo de 2000, rechazos de 2000 a 3999), pero los números concretos son del simulador.

El 1033 merece una nota: si el cliente envía, se cae la red y reintenta, el segundo envío recibe 1033. El cliente debe entenderlo como "**ya estaba aceptada**", no como un error. Eso es lo que hará el paso 46.

### 6. Fallos a propósito

Con `SIM_FAILURE_RATE=0.3`, 3 de cada 10 envíos responden `0109`. Con `SIM_LATENCY_MS=5000`, cada respuesta tarda 5 segundos. Así veremos en el paso 47 que los reintentos funcionan, sin esperar a que SUNAT se caiga de verdad.

### 7. Hexagonal también aquí

El caso de uso (`send-bill.use-case.ts`) no sabe nada de SOAP, ZIP ni XML: recibe puertos (`ZipCodec`, `UblReader`, `BillRegistry`). node-soap, fflate y fast-xml-parser viven en `infrastructure/`. Las boletas aceptadas se guardan en memoria: al reiniciar el simulador, se olvidan.

### 8. Nunca llega a producción

`deploy.yml` construye solo `api` y `workers`, y Terraform no sabe que este servicio existe. El CI sí lo revisa: formato, lint, tipos y sus 38 tests, con 80 % de cobertura como el resto.

## Hazlo en tu PC

Todo en **Git Bash**, **de uno en uno**.

### 1. Traer la rama e instalar

```bash
cd /d/Projects/charanatech
git switch main && git pull
git fetch origin claude/project-thread-rh000x
git switch claude/project-thread-rh000x
pnpm install
```

### 2. Los tests

```bash
pnpm --filter @charanatech/sunat-simulator test
```

Esperado: `Tests: 38 passed`. El de `soap-server.spec.ts` levanta el servidor de verdad y le habla con un cliente node-soap.

### 3. Encender el simulador

```bash
cp apps/sunat-simulator/.env.example apps/sunat-simulator/.env
pnpm --filter @charanatech/sunat-simulator dev
```

Esperado: `Simulador de SUNAT listo: http://localhost:8085/billService`. Abre <http://localhost:8085/billService?wsdl> en el navegador: es el contrato que leen los clientes.

### 4. Enviar una boleta (en otra terminal)

```bash
cd /d/Projects/charanatech
pnpm --filter @charanatech/sunat-simulator send-sample 1
```

Esperado: el sobre que salió (con `<wsse:UsernameToken>` en el Header y `<tns:sendBill>` en el Body) y el CDR con `La Boleta numero B001-00000001, ha sido aceptada`. En la primera terminal aparece el sobre recibido, con la clave como `***`, y el sobre de respuesta.

### 5. Reenviar el mismo número

```bash
pnpm --filter @charanatech/sunat-simulator send-sample 1
```

Esperado: `SOAP Fault: { faultcode: 'soap:Client.1033', faultstring: 'El comprobante fue registrado previamente: B001-00000001' }`.

### 6. Un SUNAT caído

Detén el simulador (Ctrl+C), cambia `SIM_FAILURE_RATE=1` en `apps/sunat-simulator/.env`, vuelve a encenderlo y envía otro número:

```bash
pnpm --filter @charanatech/sunat-simulator send-sample 2
```

Esperado: `faultcode: 'soap:Server.0109'`. Deja `SIM_FAILURE_RATE=0` al terminar.

## Qué decir en una entrevista

> "Para la facturación electrónica construí primero un simulador del servicio SOAP de SUNAT con node-soap: un WSDL document/literal escrito a mano, autenticación WS-Security con UsernameToken, el comprobante como XML UBL comprimido en ZIP y enviado en base64, y SOAP Faults con códigos que separan los errores del cliente de los del servidor. Esa separación es la que después decide qué se reintenta."

## Siguiente paso

Paso 45: el microservicio `apps/billing`, con su dominio de boletas y su propia base PostgreSQL.
