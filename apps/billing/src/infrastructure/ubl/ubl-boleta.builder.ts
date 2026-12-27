import type { InvoiceXmlBuilder, Issuer } from '../../application/ports.js';
import type { Invoice } from '../../domain/invoice.js';

/** & < > " ' no pueden ir sueltos en XML: "Cable 2m <USB-C>" rompería el documento. */
const escapeXml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c,
  );

/** 11800 → "118.00" */
const amount = (cents: number) => (cents / 100).toFixed(2);

/**
 * ADAPTADOR: la boleta en XML UBL 2.1, el formato que SUNAT exige.
 *
 * Simplificado: SUNAT pide más campos y, sobre todo, una FIRMA DIGITAL
 * (XMLDSig) dentro de <ext:UBLExtensions> hecha con el certificado de la
 * empresa. El simulador no la exige; el lugar donde iría queda marcado.
 */
export const ublBoletaBuilder: InvoiceXmlBuilder = {
  build(invoice: Invoice, issuer: Issuer): string {
    const p = invoice.toPrimitives();
    const currency = p.currency;
    const money = (cents: number) => `currencyID="${currency}">${amount(cents)}`;
    const iso = p.issuedAt.toISOString();

    // Catálogos de SUNAT: 1000/IGV/VAT = el impuesto; 10 = gravado; NIU = unidades;
    // 01 = precio unitario con impuestos; tipo de documento 6 = RUC, 0 = sin documento.
    const taxSubtotal = (taxable: number, tax: number) => `
      <cac:TaxSubtotal>
        <cbc:TaxableAmount ${money(taxable)}</cbc:TaxableAmount>
        <cbc:TaxAmount ${money(tax)}</cbc:TaxAmount>
        <cac:TaxCategory>
          <cbc:Percent>18</cbc:Percent>
          <cbc:TaxExemptionReasonCode>10</cbc:TaxExemptionReasonCode>
          <cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme>
        </cac:TaxCategory>
      </cac:TaxSubtotal>`;

    const lines = p.lines
      .map(
        (line, i) => `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="NIU">${line.quantity}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount ${money(line.lineExtensionCents)}</cbc:LineExtensionAmount>
    <cac:PricingReference>
      <cac:AlternativeConditionPrice>
        <cbc:PriceAmount ${money(line.unitPriceCents)}</cbc:PriceAmount>
        <cbc:PriceTypeCode>01</cbc:PriceTypeCode>
      </cac:AlternativeConditionPrice>
    </cac:PricingReference>
    <cac:TaxTotal>
      <cbc:TaxAmount ${money(line.taxCents)}</cbc:TaxAmount>${taxSubtotal(line.lineExtensionCents, line.taxCents)}
    </cac:TaxTotal>
    <cac:Item><cbc:Description>${escapeXml(line.description)}</cbc:Description></cac:Item>
    <cac:Price><cbc:PriceAmount ${money(Math.round(line.lineExtensionCents / line.quantity))}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`,
      )
      .join('');

    return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions>
    <ext:UBLExtension><ext:ExtensionContent><!-- Aquí iría la firma digital (XMLDSig). --></ext:ExtensionContent></ext:UBLExtension>
  </ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>2.0</cbc:CustomizationID>
  <cbc:ID>${invoice.documentId}</cbc:ID>
  <cbc:IssueDate>${iso.slice(0, 10)}</cbc:IssueDate>
  <cbc:IssueTime>${iso.slice(11, 19)}</cbc:IssueTime>
  <cbc:InvoiceTypeCode listID="0101">03</cbc:InvoiceTypeCode>
  <cbc:Note>Pedido ${escapeXml(p.orderId)}</cbc:Note>
  <cbc:DocumentCurrencyCode>${currency}</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="6">${issuer.ruc}</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName>${escapeXml(issuer.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="0">-</cbc:ID></cac:PartyIdentification>
      <cac:PartyLegalEntity><cbc:RegistrationName>CLIENTES VARIOS</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount ${money(p.taxCents)}</cbc:TaxAmount>${taxSubtotal(p.lineExtensionCents, p.taxCents)}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${money(p.lineExtensionCents)}</cbc:LineExtensionAmount>
    <cbc:TaxInclusiveAmount ${money(p.payableCents)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount ${money(p.payableCents)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${lines}
</Invoice>
`;
  },
};
