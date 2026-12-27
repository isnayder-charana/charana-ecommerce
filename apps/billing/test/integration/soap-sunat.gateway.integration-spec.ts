import { draftInvoice, Invoice } from '../../src/domain/invoice.js';
import { SoapSunatGateway } from '../../src/infrastructure/sunat/soap-sunat.gateway.js';
import { ublBoletaBuilder } from '../../src/infrastructure/ubl/ubl-boleta.builder.js';

/**
 * Contra el simulador de SUNAT ENCENDIDO (apps/sunat-simulator, paso 44):
 * prueba que nuestro XML y nuestro sobre SOAP son los que el servicio espera.
 *   pnpm --filter @charanatech/sunat-simulator dev   (en otra terminal)
 */
const url = process.env.SUNAT_URL ?? 'http://localhost:8085/billService';
const issuer = { ruc: '20000000001', name: 'CHARANATECH S.A.C. (DEMO)' };
const gateway = (password = 'moddatos', target = url) =>
  new SoapSunatGateway({ url: target, username: '20000000001MODDATOS', password, timeoutMs: 5000 });

// Números altos y al azar: el simulador recuerda lo aceptado mientras esté encendido.
const number = 10_000_000 + Math.floor(Math.random() * 80_000_000);
const invoice = Invoice.fromDraft(
  draftInvoice({
    orderId: 'it-1',
    currency: 'USD',
    lines: [
      { description: 'Audífonos <Pulse>', quantity: 1, unitPriceCents: 5999 },
      { description: 'Cable USB-C', quantity: 3, unitPriceCents: 1299 },
    ],
    issuedAt: new Date(),
  }),
  'inv-it',
  number,
);
const baseName = `${issuer.ruc}-03-${invoice.documentId}`;
const xml = ublBoletaBuilder.build(invoice, issuer);

describe('SoapSunatGateway contra el simulador', () => {
  it('el simulador acepta nuestra boleta y devuelve el CDR', async () => {
    const result = await gateway().sendBill(baseName, xml);
    expect(result).toMatchObject({
      outcome: 'accepted',
      code: '0',
      message: `La Boleta numero ${invoice.documentId}, ha sido aceptada`,
      cdrXml: expect.stringContaining('<cbc:ResponseCode>0</cbc:ResponseCode>'),
    });
  });

  it('reenviarla da 1033, que cuenta como aceptada', async () => {
    expect(await gateway().sendBill(baseName, xml)).toMatchObject({
      outcome: 'accepted',
      code: '1033',
      cdrXml: null,
    });
  });

  it('una boleta que no cuadra se rechaza', async () => {
    const other = `${issuer.ruc}-03-B001-${String(number + 1).padStart(8, '0')}`;
    const tampered = xml
      .replace(invoice.documentId, `B001-${String(number + 1).padStart(8, '0')}`)
      .replace(
        /<cbc:PayableAmount currencyID="USD">[\d.]+</,
        '<cbc:PayableAmount currencyID="USD">1.00<',
      );
    expect(await gateway().sendBill(other, tampered)).toMatchObject({
      outcome: 'rejected',
      code: '2005',
    });
  });

  it('credenciales malas: se reintenta (es configuración, no la boleta)', async () => {
    expect(await gateway('otra').sendBill(baseName, xml)).toMatchObject({
      outcome: 'retry',
      reason: expect.stringContaining('0102'),
    });
  });

  it('servicio apagado: se reintenta', async () => {
    expect(
      await gateway('moddatos', 'http://localhost:1/billService').sendBill(baseName, xml),
    ).toMatchObject({
      outcome: 'retry',
    });
  });
});
