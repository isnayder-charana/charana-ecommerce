# apps/sunat-simulator

Un servicio **SOAP** que imita al `billService` de SUNAT (operación `sendBill`), para probar la
facturación electrónica en tu PC sin certificado ni cuenta SOL. **Solo corre en local**: el
despliegue (`.github/workflows/deploy.yml`) no lo construye y Terraform no lo conoce.

```bash
pnpm --filter @charanatech/sunat-simulator dev          # http://localhost:8085/billService
pnpm --filter @charanatech/sunat-simulator send-sample 1 # envía una boleta de prueba
```

| Pieza                                   | Qué es                                                     |
| --------------------------------------- | ---------------------------------------------------------- |
| `wsdl/billService.wsdl`                 | El contrato SOAP, comentado parte por parte                |
| `src/domain/`                           | Nombre del archivo, reglas de la boleta y códigos de error |
| `src/application/send-bill.use-case.ts` | La operación `sendBill` y el CDR que devuelve              |
| `src/infrastructure/soap-server.ts`     | node-soap: WSDL + WS-Security + SOAP Faults                |

Explicación completa en [`docs/pasos/44-simulador-sunat.md`](../../docs/pasos/44-simulador-sunat.md).
