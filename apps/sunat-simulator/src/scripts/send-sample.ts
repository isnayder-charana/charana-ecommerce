import * as soap from 'soap';
import { fflateZip } from '../infrastructure/fflate-zip.js';
import { boletaXml } from '../testing/boleta.js';

/**
 * Cliente de PRUEBA: envía una boleta al simulador que está corriendo y muestra
 * el CDR. Sirve para ver el protocolo sin el resto de la tienda:
 *
 *   pnpm --filter @charanatech/sunat-simulator send-sample [número]
 *
 * El cliente de verdad (con reintentos y base de datos) es apps/billing.
 */
const url = process.env.SUNAT_URL ?? 'http://localhost:8085/billService';
const number = Number(process.argv[2] ?? 1);
const id = `B001-${String(number).padStart(8, '0')}`;
const baseName = `20000000001-03-${id}`;

// 1. node-soap descarga el WSDL y crea un método por cada operación: sendBillAsync.
const client = await soap.createClientAsync(`${url}?wsdl`, {}, url);
// 2. WS-Security: agrega <wsse:UsernameToken> al <soap:Header> de cada mensaje.
client.setSecurity(new soap.WSSecurity('20000000001MODDATOS', 'moddatos'));

try {
  // 3. La boleta va como XML → ZIP → base64.
  const contentFile = fflateZip.writeSingle(`${baseName}.xml`, boletaXml({ id }));
  const [result] = await client.sendBillAsync({ fileName: `${baseName}.zip`, contentFile });
  console.log('Sobre enviado:\n', client.lastRequest?.replace(/(Password[^>]*>)[^<]*/, '$1***'));
  // 4. La respuesta trae el CDR: base64 → ZIP → XML.
  console.log(
    '\nCDR recibido:\n',
    fflateZip.readEntry(result.applicationResponse, `R-${baseName}.xml`),
  );
} catch (error) {
  const fault = (error as { root?: { Envelope?: { Body?: { Fault?: unknown } } } }).root?.Envelope
    ?.Body?.Fault;
  console.error('SOAP Fault:', fault ?? (error as Error).message);
  process.exitCode = 1;
}
