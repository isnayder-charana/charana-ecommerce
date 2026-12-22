import { XMLParser } from 'fast-xml-parser';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import * as soap from 'soap';
import type { SunatGateway, SunatResult } from '../../application/ports.js';
import { classifyCdr, classifyFault, codeFromFaultcode } from './sunat-codes.js';

export interface SoapSunatConfig {
  /** Dirección del servicio, por ejemplo http://localhost:8085/billService. El WSDL está en ?wsdl. */
  url: string;
  /** Usuario WS-Security = RUC + usuario SOL. */
  username: string;
  password: string;
  /** Cuánto esperar la respuesta. Pasado ese tiempo, es un fallo temporal. */
  timeoutMs: number;
}

/** Lo que usamos del cliente que genera node-soap a partir del WSDL. */
export interface BillServiceClient {
  setSecurity(security: unknown): void;
  sendBillAsync(
    args: { fileName: string; contentFile: string },
    options?: { timeout?: number },
  ): Promise<[{ applicationResponse: string }, ...unknown[]]>;
}
export type ClientFactory = (wsdlUrl: string, endpoint: string) => Promise<BillServiceClient>;

const defaultFactory: ClientFactory = async (wsdlUrl, endpoint) =>
  (await soap.createClientAsync(wsdlUrl, {}, endpoint)) as unknown as BillServiceClient;

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

/** Lo que trae un SOAP Fault de SOAP 1.1, si el error lo es. */
function faultOf(error: unknown): { faultcode: string; faultstring: string } | undefined {
  const fault = (error as { root?: { Envelope?: { Body?: { Fault?: Record<string, unknown> } } } })
    ?.root?.Envelope?.Body?.Fault;
  if (!fault || typeof fault.faultcode !== 'string') return undefined;
  return { faultcode: fault.faultcode, faultstring: String(fault.faultstring ?? '') };
}

/**
 * ADAPTADOR: habla con SUNAT (o el simulador) por SOAP, con node-soap.
 *
 * 1. node-soap lee el WSDL UNA vez y crea el método sendBillAsync.
 * 2. La boleta viaja como XML → ZIP → base64, con WS-Security en el Header.
 * 3. La respuesta es un CDR (base64 → ZIP → XML) o un SOAP Fault con código.
 * Nunca lanza por un problema de SUNAT: todo termina en un SunatResult.
 */
export class SoapSunatGateway implements SunatGateway {
  private client?: Promise<BillServiceClient>;

  constructor(
    private readonly config: SoapSunatConfig,
    private readonly createClient: ClientFactory = defaultFactory,
  ) {}

  async sendBill(baseName: string, xml: string): Promise<SunatResult> {
    const contentFile = Buffer.from(zipSync({ [`${baseName}.xml`]: strToU8(xml) })).toString(
      'base64',
    );
    let response: { applicationResponse: string };
    try {
      const client = await this.getClient();
      [response] = await client.sendBillAsync(
        { fileName: `${baseName}.zip`, contentFile },
        { timeout: this.config.timeoutMs },
      );
    } catch (error) {
      const fault = faultOf(error);
      if (fault) {
        const code = codeFromFaultcode(fault.faultcode);
        return code
          ? classifyFault(code, fault.faultstring)
          : { outcome: 'retry', reason: `${fault.faultcode} ${fault.faultstring}` };
      }
      // Sin Fault: no hubo respuesta SOAP (servicio apagado, tiempo agotado, red).
      return { outcome: 'retry', reason: `sin respuesta de SUNAT: ${(error as Error).message}` };
    }
    return this.readCdr(baseName, response.applicationResponse);
  }

  /** El cliente se crea la primera vez. Si falla (SUNAT apagado), se intenta de nuevo la próxima. */
  private getClient(): Promise<BillServiceClient> {
    this.client ??= this.createClient(`${this.config.url}?wsdl`, this.config.url).then((client) => {
      client.setSecurity(new soap.WSSecurity(this.config.username, this.config.password));
      return client;
    });
    this.client.catch(() => {
      this.client = undefined;
    });
    return this.client;
  }

  private readCdr(baseName: string, applicationResponse: string): SunatResult {
    try {
      const files = unzipSync(Buffer.from(applicationResponse, 'base64'));
      const entry = files[`R-${baseName}.xml`];
      if (!entry) throw new Error(`el ZIP no contiene R-${baseName}.xml`);
      const cdrXml = strFromU8(entry);
      const response = parser.parse(cdrXml)?.ApplicationResponse?.DocumentResponse?.Response;
      if (typeof response?.ResponseCode !== 'string') throw new Error('falta ResponseCode');
      return classifyCdr(response.ResponseCode, String(response.Description ?? ''), cdrXml);
    } catch (error) {
      return { outcome: 'retry', reason: `CDR ilegible: ${(error as Error).message}` };
    }
  }
}
