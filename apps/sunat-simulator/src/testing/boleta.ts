import { fflateZip } from '../infrastructure/fflate-zip.js';

/**
 * Boleta UBL 2.1 mínima para los tests (la de verdad la arma apps/billing en el paso 46).
 * Precios con IGV incluido: 118.00 → valor de venta 100.00 + IGV 18.00.
 */
export interface FixtureLine {
  description: string;
  quantity: number;
  /** Valor de venta de la línea (sin IGV), como texto: "100.00". */
  lineExtension: string;
  tax: string;
}

export function boletaXml({
  id = 'B001-00000001',
  ruc = '20000000001',
  lines = [{ description: 'Audífonos', quantity: 1, lineExtension: '100.00', tax: '18.00' }],
  lineExtension = '100.00',
  tax = '18.00',
  payable = '118.00',
}: Partial<{
  id: string;
  ruc: string;
  lines: FixtureLine[];
  lineExtension: string;
  tax: string;
  payable: string;
}> = {}): string {
  const invoiceLines = lines
    .map(
      (line, i) => `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="NIU">${line.quantity}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="USD">${line.lineExtension}</cbc:LineExtensionAmount>
    <cac:TaxTotal><cbc:TaxAmount currencyID="USD">${line.tax}</cbc:TaxAmount></cac:TaxTotal>
    <cac:Item><cbc:Description>${line.description}</cbc:Description></cac:Item>
  </cac:InvoiceLine>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:ID>${id}</cbc:ID>
  <cbc:InvoiceTypeCode>03</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>USD</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="6">${ruc}</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingSupplierParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="USD">${tax}</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="USD">${lineExtension}</cbc:LineExtensionAmount>
    <cbc:PayableAmount currencyID="USD">${payable}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${invoiceLines}
</Invoice>
`;
}

/** El XML dentro de un ZIP, en base64: lo que va en contentFile. */
export const zipped = (baseName: string, xml: string) =>
  fflateZip.writeSingle(`${baseName}.xml`, xml);
