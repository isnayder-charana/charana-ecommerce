import type { Invoice } from '../domain/invoice.js';

/** Quién emite: la empresa (de prueba) de la tienda. */
export interface Issuer {
  ruc: string;
  name: string;
}

/** PUERTO: convierte la boleta en el XML UBL 2.1 que pide SUNAT. */
export interface InvoiceXmlBuilder {
  build(invoice: Invoice, issuer: Issuer): string;
}

/**
 * Lo que puede pasar al enviar una boleta. No son errores de programación,
 * son respuestas de negocio, y cada una lleva a algo distinto:
 *
 *   accepted → la boleta queda ACCEPTED (con o sin CDR)
 *   rejected → la boleta queda REJECTED: reenviarla igual no sirve
 *   retry    → sigue PENDING: falló algo temporal o de configuración (paso 47 reintenta)
 */
export type SunatResult =
  | { outcome: 'accepted'; code: string; message: string; cdrXml: string | null }
  | { outcome: 'rejected'; code: string; message: string }
  | { outcome: 'retry'; reason: string };

/** PUERTO: el servicio de SUNAT. El adaptador sabe de SOAP, ZIP y base64; el caso de uso no. */
export interface SunatGateway {
  /** `baseName` = RUC-03-SERIE-NÚMERO, sin extensión. */
  sendBill(baseName: string, xml: string): Promise<SunatResult>;
}
