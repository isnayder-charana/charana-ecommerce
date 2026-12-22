import * as soap from 'soap';
import { SendBillUseCase } from '../application/send-bill.use-case.js';
import { boletaXml, zipped } from '../testing/boleta.js';
import { fflateZip } from './fflate-zip.js';
import { InMemoryBillRegistry } from './in-memory-registry.js';
import { SERVICE_PATH, startSoapServer } from './soap-server.js';
import { fastXmlUblReader } from './ubl-reader.js';

/**
 * Prueba de punta a punta del protocolo: un cliente SOAP de verdad (node-soap)
 * lee el WSDL por HTTP, arma el sobre con WS-Security y llama a sendBill.
 */
const FILE = '20000000001-03-B001-00000007';

describe('servidor SOAP del simulador', () => {
  let running: Awaited<ReturnType<typeof startSoapServer>>;
  const logs: string[] = [];
  let failureRate = 0;

  beforeAll(async () => {
    const sendBill = new SendBillUseCase(
      { ruc: '20000000001', solUser: 'MODDATOS', solPassword: 'moddatos', failureRate: 0 },
      {
        zip: fflateZip,
        ubl: fastXmlUblReader,
        registry: new InMemoryBillRegistry(),
        random: () => (failureRate > 0 ? 0 : 1),
        now: () => new Date(),
      },
    );
    // Truco del test: cambiar failureRate sin reiniciar el servidor.
    Object.defineProperty((sendBill as unknown as { config: object }).config, 'failureRate', {
      get: () => failureRate,
    });
    running = await startSoapServer(0, { sendBill, logXml: true, log: (line) => logs.push(line) });
  });

  afterAll(() => running.close());
  beforeEach(() => {
    failureRate = 0;
  });

  async function client(username = '20000000001MODDATOS', password = 'moddatos') {
    // El tercer parámetro reemplaza la dirección del WSDL (allí dice puerto 8085).
    const c = await soap.createClientAsync(`${running.url}?wsdl`, {}, running.url);
    c.setSecurity(new soap.WSSecurity(username, password));
    return c;
  }

  const faultOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return (error as { root?: { Envelope?: { Body?: { Fault?: unknown } } } }).root?.Envelope
        ?.Body?.Fault;
    }
    throw new Error('se esperaba un SOAP Fault');
  };

  it('publica el WSDL en ?wsdl', async () => {
    const res = await fetch(`${running.url}?wsdl`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<wsdl:operation name="sendBill">');
    expect(SERVICE_PATH).toBe('/billService');
  });

  it('acepta una boleta y responde el CDR', async () => {
    const c = await client();
    const [result] = await c.sendBillAsync({
      fileName: `${FILE}.zip`,
      contentFile: zipped(FILE, boletaXml({ id: 'B001-00000007' })),
    });

    const cdr = fflateZip.readEntry(result.applicationResponse, `R-${FILE}.xml`);
    expect(cdr).toContain('La Boleta numero B001-00000007, ha sido aceptada');
    // El sobre que envió el cliente llevaba WS-Security, pero el log no muestra la clave.
    const received = logs.find((line) => line.startsWith('--- received ---')) ?? '';
    expect(received).toContain('UsernameToken');
    expect(received).not.toContain('moddatos');
  });

  it('responde un Fault Client.1033 al reenviar el mismo número', async () => {
    const c = await client();
    const fault = await faultOf(
      c.sendBillAsync({
        fileName: `${FILE}.zip`,
        contentFile: zipped(FILE, boletaXml({ id: 'B001-00000007' })),
      }),
    );
    expect(fault).toMatchObject({ faultcode: 'soap:Client.1033' });
  });

  it('responde un Fault Client.0102 con credenciales malas', async () => {
    const c = await client('20000000001MODDATOS', 'otra');
    const fault = await faultOf(c.sendBillAsync({ fileName: `${FILE}.zip`, contentFile: 'x' }));
    expect(fault).toMatchObject({
      faultcode: 'soap:Client.0102',
      faultstring: 'Usuario o contraseña incorrectos',
    });
  });

  it('responde un Fault Server.0109 cuando simula una caída', async () => {
    failureRate = 1;
    const c = await client();
    const fault = await faultOf(c.sendBillAsync({ fileName: `${FILE}.zip`, contentFile: 'x' }));
    expect(fault).toMatchObject({ faultcode: 'soap:Server.0109' });
  });
});
