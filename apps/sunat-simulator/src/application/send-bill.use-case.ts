import { validateBill } from '../domain/bill-document.js';
import { DOCUMENT_TYPES, parseFileName } from '../domain/file-name.js';
import { SunatError } from '../domain/sunat-error.js';
import type { BillRegistry, Credentials, UblReader, ZipCodec } from './ports.js';
import { buildCdr } from './cdr.js';

export interface SendBillConfig {
  /** RUC de la empresa de prueba y su usuario SOL. */
  ruc: string;
  solUser: string;
  solPassword: string;
  /** 0 = nunca falla; 0.3 = 3 de cada 10 envíos responden "servicio no disponible". */
  failureRate: number;
}

export interface SendBillDeps {
  zip: ZipCodec;
  ubl: UblReader;
  registry: BillRegistry;
  /** Inyectables para que los tests no dependan del azar ni del reloj. */
  random: () => number;
  now: () => Date;
}

export interface SendBillInput {
  fileName: string;
  contentFile: string;
  credentials?: Credentials;
}

/**
 * La operación sendBill: recibe un comprobante y devuelve su CDR (constancia
 * de recepción) o lanza SunatError. El orden de los chequeos imita a SUNAT:
 * primero quién eres, luego si el archivo se puede abrir y al final el contenido.
 */
export class SendBillUseCase {
  constructor(
    private readonly config: SendBillConfig,
    private readonly deps: SendBillDeps,
  ) {}

  execute({ fileName, contentFile, credentials }: SendBillInput): { applicationResponse: string } {
    const { ruc, solUser, solPassword, failureRate } = this.config;
    if (credentials?.username !== `${ruc}${solUser}` || credentials.password !== solPassword) {
      throw new SunatError('INVALID_CREDENTIALS');
    }
    // Falla a propósito: así se ven los reintentos del cliente (paso 47).
    if (this.deps.random() < failureRate) throw new SunatError('SERVICE_UNAVAILABLE');

    const file = parseFileName(fileName);
    if (file.ruc !== ruc) throw new SunatError('RUC_MISMATCH', file.ruc);

    let xml: string;
    try {
      xml = this.deps.zip.readEntry(contentFile, `${file.baseName}.xml`);
    } catch (error) {
      throw new SunatError('INVALID_ZIP', (error as Error).message);
    }
    let bill: ReturnType<UblReader['read']>;
    try {
      bill = this.deps.ubl.read(xml);
    } catch (error) {
      throw new SunatError('INVALID_XML', (error as Error).message);
    }
    validateBill(file, bill);

    // Un número de comprobante se usa una sola vez. Si llega de nuevo, es un
    // reenvío: el cliente debe tratar 1033 como "ya estaba aceptado".
    const key = `${file.ruc}-${file.type}-${file.documentId}`;
    if (this.deps.registry.has(key)) throw new SunatError('ALREADY_REGISTERED', file.documentId);

    const cdr = buildCdr({
      documentId: file.documentId,
      documentName: DOCUMENT_TYPES[file.type],
      issuerRuc: file.ruc,
      now: this.deps.now(),
    });
    this.deps.registry.add(key, cdr);
    return { applicationResponse: this.deps.zip.writeSingle(`R-${file.baseName}.xml`, cdr) };
  }
}
