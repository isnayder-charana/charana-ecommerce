import { SendBillUseCase } from './application/send-bill.use-case.js';
import { loadEnv } from './infrastructure/env.js';
import { fflateZip } from './infrastructure/fflate-zip.js';
import { InMemoryBillRegistry } from './infrastructure/in-memory-registry.js';
import { startSoapServer } from './infrastructure/soap-server.js';
import { fastXmlUblReader } from './infrastructure/ubl-reader.js';

/** Punto de entrada: arma el caso de uso con sus adaptadores y levanta el servicio SOAP. */
const env = loadEnv(process.env);
const sendBill = new SendBillUseCase(
  {
    ruc: env.SIM_RUC,
    solUser: env.SIM_SOL_USER,
    solPassword: env.SIM_SOL_PASSWORD,
    failureRate: env.SIM_FAILURE_RATE,
  },
  {
    zip: fflateZip,
    ubl: fastXmlUblReader,
    registry: new InMemoryBillRegistry(),
    random: Math.random,
    now: () => new Date(),
  },
);

const { url } = await startSoapServer(env.PORT, {
  sendBill,
  latencyMs: env.SIM_LATENCY_MS,
  logXml: env.SIM_LOG_XML,
});
console.log(`Simulador de SUNAT listo: ${url} (contrato en ${url}?wsdl)`);
console.log(
  `RUC ${env.SIM_RUC}, usuario ${env.SIM_RUC}${env.SIM_SOL_USER}, fallos ${env.SIM_FAILURE_RATE * 100} %`,
);
