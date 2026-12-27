import { XMLParser } from 'fast-xml-parser';
import { draftInvoice, Invoice } from '../../domain/invoice.js';
import { ublBoletaBuilder } from './ubl-boleta.builder.js';

const invoice = Invoice.fromDraft(
  draftInvoice({
    orderId: 'ord-<1>',
    currency: 'USD',
    lines: [
      { description: 'Audífonos', quantity: 1, unitPriceCents: 11800 },
      { description: 'Cable "USB-C" <2 m> & más', quantity: 3, unitPriceCents: 1299 },
    ],
    issuedAt: new Date('2026-12-22T15:30:45Z'),
  }),
  'inv-1',
  12,
);
const xml = ublBoletaBuilder.build(invoice, { ruc: '20000000001', name: 'CHARANATECH & CÍA' });
const doc = new XMLParser({
  removeNSPrefix: true,
  parseTagValue: false,
  ignoreAttributes: false,
}).parse(xml).Invoice;

describe('ublBoletaBuilder', () => {
  it('identifica la boleta, la fecha y el emisor', () => {
    expect(doc.ID).toBe('B001-00000012');
    expect(doc.IssueDate).toBe('2026-12-22');
    expect(doc.IssueTime).toBe('15:30:45');
    expect(doc.InvoiceTypeCode['#text']).toBe('03');
    expect(doc.AccountingSupplierParty.Party.PartyIdentification.ID['#text']).toBe('20000000001');
    expect(doc.AccountingCustomerParty.Party.PartyLegalEntity.RegistrationName).toBe(
      'CLIENTES VARIOS',
    );
  });

  it('escribe los totales con 2 decimales y la moneda', () => {
    const totals = doc.LegalMonetaryTotal;
    // 118.00 + 3 × 12.99 = 156.97 → venta 100.00 + 33.03; IGV 18.00 + 5.94
    expect(totals.LineExtensionAmount).toEqual({ '#text': '133.03', '@_currencyID': 'USD' });
    expect(doc.TaxTotal.TaxAmount['#text']).toBe('23.94');
    expect(totals.PayableAmount['#text']).toBe('156.97');
  });

  it('una línea por producto, con precio con y sin IGV', () => {
    const [first, second] = doc.InvoiceLine;
    expect(first.InvoicedQuantity).toEqual({ '#text': '1', '@_unitCode': 'NIU' });
    expect(first.PricingReference.AlternativeConditionPrice.PriceAmount['#text']).toBe('118.00');
    expect(first.Price.PriceAmount['#text']).toBe('100.00');
    expect(second.LineExtensionAmount['#text']).toBe('33.03');
    expect(second.TaxTotal.TaxAmount['#text']).toBe('5.94');
  });

  it('escapa los caracteres especiales del texto', () => {
    expect(xml).toContain('Cable &quot;USB-C&quot; &lt;2 m&gt; &amp; más');
    expect(xml).toContain('CHARANATECH &amp; CÍA');
    expect(doc.Note).toBe('Pedido ord-<1>');
  });
});
