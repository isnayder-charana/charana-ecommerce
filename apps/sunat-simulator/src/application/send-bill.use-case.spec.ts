import { SunatError } from '../domain/sunat-error.js';
import { fflateZip } from '../infrastructure/fflate-zip.js';
import { InMemoryBillRegistry } from '../infrastructure/in-memory-registry.js';
import { fastXmlUblReader } from '../infrastructure/ubl-reader.js';
import { boletaXml, zipped } from '../testing/boleta.js';
import { type SendBillInput, SendBillUseCase } from './send-bill.use-case.js';

const FILE = '20000000001-03-B001-00000001';
const credentials = { username: '20000000001MODDATOS', password: 'moddatos' };

function setup({ failureRate = 0, random = (): number => 0.5 } = {}) {
  const registry = new InMemoryBillRegistry();
  const useCase = new SendBillUseCase(
    { ruc: '20000000001', solUser: 'MODDATOS', solPassword: 'moddatos', failureRate },
    {
      zip: fflateZip,
      ubl: fastXmlUblReader,
      registry,
      random,
      now: () => new Date('2026-12-22T15:30:00Z'),
    },
  );
  return { useCase, registry };
}

const valid: SendBillInput = {
  fileName: `${FILE}.zip`,
  contentFile: zipped(FILE, boletaXml()),
  credentials,
};

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof SunatError) return error.code;
    throw error;
  }
  return undefined;
};

describe('SendBillUseCase', () => {
  it('acepta la boleta y devuelve el CDR comprimido', () => {
    const { useCase, registry } = setup();
    const { applicationResponse } = useCase.execute(valid);

    const cdr = fflateZip.readEntry(applicationResponse, `R-${FILE}.xml`);
    expect(cdr).toContain('<cbc:ResponseCode>0</cbc:ResponseCode>');
    expect(cdr).toContain('La Boleta numero B001-00000001, ha sido aceptada');
    expect(cdr).toContain('<cbc:ResponseDate>2026-12-22</cbc:ResponseDate>');
    expect(registry.size).toBe(1);
  });

  it.each([
    ['sin WS-Security', undefined],
    ['con otro usuario', { ...credentials, username: '20000000001OTRO' }],
    ['con otra clave', { ...credentials, password: 'x' }],
  ])('responde 0102 %s', (_, creds) => {
    expect(codeOf(() => setup().useCase.execute({ ...valid, credentials: creds }))).toBe('0102');
  });

  it('falla con 0109 cuando toca un fallo simulado', () => {
    const { useCase } = setup({ failureRate: 0.3, random: () => 0.1 });
    expect(codeOf(() => useCase.execute(valid))).toBe('0109');
  });

  it('responde 0154 si el archivo es de otro RUC', () => {
    const name = '20999999999-03-B001-1';
    const input = { ...valid, fileName: `${name}.zip`, contentFile: zipped(name, boletaXml()) };
    expect(codeOf(() => setup().useCase.execute(input))).toBe('0154');
  });

  it('responde 0156 si el ZIP no trae el XML con el mismo nombre', () => {
    const input = { ...valid, contentFile: zipped('otro-nombre', boletaXml()) };
    expect(codeOf(() => setup().useCase.execute(input))).toBe('0156');
  });

  it('responde 0156 si el contenido no es un ZIP', () => {
    const input = { ...valid, contentFile: Buffer.from('hola').toString('base64') };
    expect(codeOf(() => setup().useCase.execute(input))).toBe('0156');
  });

  it('responde 0306 si el XML no es una boleta legible', () => {
    const input = {
      ...valid,
      contentFile: zipped(FILE, '<Invoice><cbc:ID>B001-1</cbc:ID></Invoice>'),
    };
    expect(codeOf(() => setup().useCase.execute(input))).toBe('0306');
  });

  it('rechaza con el código de la regla que falla', () => {
    const input = { ...valid, contentFile: zipped(FILE, boletaXml({ payable: '120.00' })) };
    expect(codeOf(() => setup().useCase.execute(input))).toBe('2005');
  });

  it('responde 1033 si el mismo número llega dos veces', () => {
    const { useCase } = setup();
    useCase.execute(valid);
    expect(codeOf(() => useCase.execute(valid))).toBe('1033');
  });
});
