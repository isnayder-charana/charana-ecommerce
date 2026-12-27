import type { SunatResult } from '../../application/ports.js';

/**
 * Qué hacer con cada código de SUNAT. Este es el corazón de los reintentos:
 *
 *   1033        "ya registrado": un envío anterior llegó pero su respuesta se
 *               perdió. Para nosotros, ACEPTADA.
 *   2000-3999   RECHAZO por contenido. Reenviar lo mismo da lo mismo: REJECTED.
 *   4000+       aceptada con observaciones (solo en el CDR).
 *   el resto    EXCEPCIÓN: no se registró nada (SUNAT caído, credenciales,
 *               archivo mal armado). La boleta sigue PENDING: se reintenta, y si
 *               nunca se arregla, termina en la cola de fallidos para revisarla.
 */
export function classifyFault(code: string, message: string): SunatResult {
  const n = Number(code);
  if (code === '1033') return { outcome: 'accepted', code, message, cdrXml: null };
  if (n >= 2000 && n <= 3999) return { outcome: 'rejected', code, message };
  return { outcome: 'retry', reason: `${code} ${message}` };
}

/** El código que viene en el CDR (ResponseCode): 0 = aceptada. */
export function classifyCdr(code: string, message: string, cdrXml: string): SunatResult {
  const n = Number(code);
  if (n >= 2000 && n <= 3999) return { outcome: 'rejected', code, message };
  if (n === 0 || n >= 4000) return { outcome: 'accepted', code, message, cdrXml };
  return { outcome: 'retry', reason: `CDR con código inesperado ${code}: ${message}` };
}

/** "soap:Client.2005" → "2005"; "soap:Server" → undefined */
export function codeFromFaultcode(faultcode: string): string | undefined {
  return /\.(\d{4})$/.exec(faultcode)?.[1];
}
