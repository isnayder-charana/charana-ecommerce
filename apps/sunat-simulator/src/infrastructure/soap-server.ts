import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as soap from 'soap';
import type { Credentials } from '../application/ports.js';
import type { SendBillUseCase } from '../application/send-bill.use-case.js';
import { SunatError } from '../domain/sunat-error.js';

/** El contrato del servicio. Vive fuera de src/ para que lo encuentren src (tests) y dist. */
export const WSDL = readFileSync(new URL('../../wsdl/billService.wsdl', import.meta.url), 'utf8');
export const SERVICE_PATH = '/billService';

export interface SoapServerOptions {
  sendBill: SendBillUseCase;
  /** Espera antes de responder: para probar los tiempos agotados del cliente. */
  latencyMs?: number;
  /** Imprime cada sobre SOAP que entra y sale (la contraseña se oculta). */
  logXml?: boolean;
  log?: (line: string) => void;
}

/**
 * Lo que llega en <soap:Header><wsse:Security>. node-soap ya lo convirtió a objeto:
 * la contraseña puede venir como texto o como { $value, attributes } si trae Type.
 */
function credentialsFrom(headers: unknown): Credentials | undefined {
  const token = (headers as { Security?: { UsernameToken?: Record<string, unknown> } } | undefined)
    ?.Security?.UsernameToken;
  if (!token) return undefined;
  const value = (field: unknown) =>
    typeof field === 'object' && field !== null ? (field as { $value?: unknown }).$value : field;
  const username = value(token.Username);
  const password = value(token.Password);
  if (typeof username !== 'string' || typeof password !== 'string') return undefined;
  return { username, password };
}

/**
 * SunatError → SOAP Fault (SOAP 1.1). El código viaja en el faultcode, como hace
 * SUNAT: "soap:Client.0151" (culpa de quien envía) o "soap:Server.0109" (culpa del servidor).
 */
function toFault(error: unknown) {
  if (error instanceof SunatError) {
    const side = error.kind === 'client' ? 'Client' : 'Server';
    return {
      Fault: {
        faultcode: `soap:${side}.${error.code}`,
        faultstring: error.message,
        statusCode: 500,
      },
    };
  }
  return {
    Fault: {
      faultcode: 'soap:Server',
      faultstring: 'Error interno del simulador',
      statusCode: 500,
    },
  };
}

const hidePassword = (xml: string) =>
  xml.replace(/(<(?:\w+:)?Password\b[^>]*>)[^<]*(<\/)/g, '$1***$2');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Levanta el servicio SOAP. `port` 0 = uno libre al azar (lo usan los tests). */
export async function startSoapServer(
  port: number,
  { sendBill, latencyMs = 0, logXml = false, log = console.log }: SoapServerOptions,
): Promise<{ server: Server; url: string; close: () => Promise<void> }> {
  // La forma de este objeto sigue al WSDL: service (billService) → port (BillServicePort) → operación.
  const services = {
    billService: {
      BillServicePort: {
        async sendBill(
          args: { fileName: string; contentFile: string },
          _cb: unknown,
          headers: unknown,
        ) {
          if (latencyMs > 0) await sleep(latencyMs);
          try {
            const response = sendBill.execute({ ...args, credentials: credentialsFrom(headers) });
            log(`sendBill ${args.fileName}: aceptado`);
            return response;
          } catch (error) {
            const fault = toFault(error);
            log(`sendBill ${args.fileName}: ${fault.Fault.faultcode} ${fault.Fault.faultstring}`);
            throw fault;
          }
        },
      },
    },
  };

  const server = createServer();
  const soapServer = soap.listen(server, SERVICE_PATH, services, WSDL);
  if (logXml) {
    soapServer.log = (type: string, data: unknown) => {
      if (type === 'received' || type === 'replied')
        log(`--- ${type} ---\n${hidePassword(String(data))}`);
    };
  }
  await new Promise<void>((resolve) => server.listen(port, resolve));
  const { port: actualPort } = server.address() as AddressInfo;
  return {
    server,
    url: `http://localhost:${actualPort}${SERVICE_PATH}`,
    close: () =>
      new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
