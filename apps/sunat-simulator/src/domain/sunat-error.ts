/**
 * Los errores que el simulador devuelve, cada uno con su código. SUNAT agrupa
 * sus códigos por rangos y el simulador imita esa idea (los números concretos
 * son del simulador, no el catálogo oficial):
 *
 *   0100-1999  EXCEPCIÓN: el comprobante no se pudo procesar (credenciales,
 *              archivo mal armado, servicio caído...). No queda registrado.
 *   2000-3999  RECHAZO: se leyó, pero tiene un error de contenido.
 *
 * `kind` dice de quién es la culpa, como el `faultcode` de SOAP 1.1:
 *   client → lo que enviaste está mal (reintentar igual no sirve)
 *   server → falló SUNAT (reintentar más tarde sí puede servir)
 */
export const SUNAT_ERRORS = {
  INVALID_CREDENTIALS: {
    code: '0102',
    kind: 'client',
    message: 'Usuario o contraseña incorrectos',
  },
  SERVICE_UNAVAILABLE: {
    code: '0109',
    kind: 'server',
    message: 'El sistema no puede responder su solicitud. (El servicio no está disponible)',
  },
  INVALID_FILE_NAME: {
    code: '0151',
    kind: 'client',
    message: 'El nombre del archivo ZIP es incorrecto',
  },
  RUC_MISMATCH: {
    code: '0154',
    kind: 'client',
    message: 'El RUC del archivo no corresponde al RUC del usuario',
  },
  INVALID_ZIP: {
    code: '0156',
    kind: 'client',
    message: 'El archivo ZIP está corrupto o no contiene el XML esperado',
  },
  INVALID_XML: { code: '0306', kind: 'client', message: 'No se puede leer el XML del comprobante' },
  ALREADY_REGISTERED: {
    code: '1033',
    kind: 'client',
    message: 'El comprobante fue registrado previamente',
  },
  ID_MISMATCH: {
    code: '2001',
    kind: 'client',
    message: 'La serie y el número del XML no coinciden con el nombre del archivo',
  },
  NO_LINES: { code: '2002', kind: 'client', message: 'El comprobante no tiene líneas' },
  LINES_TOTAL_MISMATCH: {
    code: '2003',
    kind: 'client',
    message: 'La suma de las líneas no coincide con el valor de venta',
  },
  TAX_MISMATCH: {
    code: '2004',
    kind: 'client',
    message: 'El IGV no corresponde al 18 % del valor de venta',
  },
  PAYABLE_MISMATCH: {
    code: '2005',
    kind: 'client',
    message: 'El importe total no es valor de venta + IGV',
  },
} as const;

export type SunatErrorName = keyof typeof SUNAT_ERRORS;

export class SunatError extends Error {
  override readonly name = 'SunatError';
  readonly code: string;
  readonly kind: 'client' | 'server';

  constructor(error: SunatErrorName, detail?: string) {
    const { code, kind, message } = SUNAT_ERRORS[error];
    super(detail ? `${message}: ${detail}` : message);
    this.code = code;
    this.kind = kind;
  }
}
