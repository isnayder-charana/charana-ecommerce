import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { type BillServiceClient, SoapSunatGateway } from './soap-sunat.gateway.js';

const BASE = '20000000001-03-B001-00000001';
const config = {
  url: 'http://sunat.test/billService',
  username: 'u',
  password: 'p',
  timeoutMs: 1234,
};

const cdr = (code: string, description = 'La Boleta numero B001-00000001, ha sido aceptada') =>
  `<ar:ApplicationResponse xmlns:ar="x" xmlns:cac="y" xmlns:cbc="z"><cac:DocumentResponse><cac:Response><cbc:ResponseCode>${code}</cbc:ResponseCode><cbc:Description>${description}</cbc:Description></cac:Response></cac:DocumentResponse></ar:ApplicationResponse>`;
const zipped = (name: string, text: string) =>
  Buffer.from(zipSync({ [name]: strToU8(text) })).toString('base64');
const fault = (faultcode: string, faultstring = 'mensaje') =>
  Object.assign(new Error(faultstring), {
    root: { Envelope: { Body: { Fault: { faultcode, faultstring } } } },
  });

/** Una fábrica de clientes que anota con qué la llamaron. */
function counting(create: () => Promise<BillServiceClient>) {
  const fn = Object.assign(
    async (wsdlUrl: string, endpoint: string) => {
      fn.calls.push([wsdlUrl, endpoint]);
      return create();
    },
    { calls: [] as [string, string][] },
  );
  return fn;
}

function gatewayWith(sendBill: BillServiceClient['sendBillAsync']) {
  const calls: { args: Parameters<BillServiceClient['sendBillAsync']> }[] = [];
  const securities: unknown[] = [];
  const client: BillServiceClient = {
    setSecurity: (s) => securities.push(s),
    sendBillAsync: (...args) => {
      calls.push({ args });
      return sendBill(...args);
    },
  };
  const factory = counting(async () => client);
  return { gateway: new SoapSunatGateway(config, factory), calls, securities, factory };
}

describe('SoapSunatGateway', () => {
  it('envía el XML comprimido en base64 con WS-Security y lee el CDR', async () => {
    const { gateway, calls, securities, factory } = gatewayWith(async () => [
      { applicationResponse: zipped(`R-${BASE}.xml`, cdr('0')) },
    ]);

    const result = await gateway.sendBill(BASE, '<Invoice/>');

    expect(result).toMatchObject({
      outcome: 'accepted',
      code: '0',
      message: expect.stringContaining('aceptada'),
    });
    expect(factory.calls).toEqual([
      ['http://sunat.test/billService?wsdl', 'http://sunat.test/billService'],
    ]);
    expect(securities).toHaveLength(1);
    const [args, options] = calls[0]?.args ?? [];
    if (!args) throw new Error('no se llamó a sendBill');
    expect(args.fileName).toBe(`${BASE}.zip`);
    expect(
      strFromU8(
        unzipSync(Buffer.from(args.contentFile, 'base64'))[`${BASE}.xml`] ?? new Uint8Array(),
      ),
    ).toBe('<Invoice/>');
    expect(options).toEqual({ timeout: 1234 });
  });

  it('crea el cliente una sola vez', async () => {
    const { gateway, factory } = gatewayWith(async () => [
      { applicationResponse: zipped(`R-${BASE}.xml`, cdr('0')) },
    ]);
    await gateway.sendBill(BASE, '<Invoice/>');
    await gateway.sendBill(BASE, '<Invoice/>');
    expect(factory.calls).toHaveLength(1);
  });

  it('un CDR de rechazo deja la boleta rechazada', async () => {
    const { gateway } = gatewayWith(async () => [
      { applicationResponse: zipped(`R-${BASE}.xml`, cdr('2010', 'no cuadra')) },
    ]);
    expect(await gateway.sendBill(BASE, '<Invoice/>')).toEqual({
      outcome: 'rejected',
      code: '2010',
      message: 'no cuadra',
    });
  });

  it.each([
    ['un ZIP sin el CDR esperado', zipped('otro.xml', cdr('0'))],
    ['un CDR sin ResponseCode', zipped(`R-${BASE}.xml`, '<ApplicationResponse/>')],
  ])('%s es un fallo temporal', async (_, applicationResponse) => {
    const { gateway } = gatewayWith(async () => [{ applicationResponse }]);
    expect(await gateway.sendBill(BASE, '<Invoice/>')).toMatchObject({
      outcome: 'retry',
      reason: expect.stringContaining('CDR ilegible'),
    });
  });

  it.each([
    ['soap:Client.1033', 'accepted'],
    ['soap:Client.2005', 'rejected'],
    ['soap:Server.0109', 'retry'],
    ['soap:Client.0102', 'retry'],
  ])('un Fault %s → %s', async (faultcode, outcome) => {
    const { gateway } = gatewayWith(async () => {
      throw fault(faultcode);
    });
    expect((await gateway.sendBill(BASE, '<Invoice/>')).outcome).toBe(outcome);
  });

  it('un Fault sin código se reintenta', async () => {
    const { gateway } = gatewayWith(async () => {
      throw fault('soap:Server', 'Error interno');
    });
    expect(await gateway.sendBill(BASE, '<Invoice/>')).toEqual({
      outcome: 'retry',
      reason: 'soap:Server Error interno',
    });
  });

  it('sin respuesta (red, tiempo agotado) se reintenta', async () => {
    const { gateway } = gatewayWith(async () => {
      throw new Error('timeout of 1234ms exceeded');
    });
    expect(await gateway.sendBill(BASE, '<Invoice/>')).toEqual({
      outcome: 'retry',
      reason: 'sin respuesta de SUNAT: timeout of 1234ms exceeded',
    });
  });

  it('si no puede leer el WSDL, reintenta y la próxima vez vuelve a intentarlo', async () => {
    const client: BillServiceClient = {
      setSecurity: () => {},
      sendBillAsync: async () => [{ applicationResponse: zipped(`R-${BASE}.xml`, cdr('0')) }],
    };
    let first = true;
    const factory = counting(async () => {
      if (first) {
        first = false;
        throw new Error('connect ECONNREFUSED 127.0.0.1:8085');
      }
      return client;
    });
    const gateway = new SoapSunatGateway(config, factory);

    expect(await gateway.sendBill(BASE, '<Invoice/>')).toMatchObject({ outcome: 'retry' });
    expect(await gateway.sendBill(BASE, '<Invoice/>')).toMatchObject({ outcome: 'accepted' });
    expect(factory.calls).toHaveLength(2);
  });
});
