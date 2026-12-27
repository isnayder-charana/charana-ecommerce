'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/auth-provider';
import type { SessionUser } from '@/features/auth/session';
import { formatMoney } from '@/lib/money';
import {
  INVOICE_STATUS_LABELS,
  type Invoice,
  type InvoiceStatus,
  invoiceRefreshInterval,
  wasPaid,
} from './invoice';
import { getOrderInvoice } from './invoice.actions';
import { formatDate, type Order } from './order';

/**
 * "Boleta electrónica": la que billing emitió y envió a SUNAT (simulado) por SOAP.
 * Solo aparece en local, con BILLING_URL en apps/web/.env.local.
 */
export function OrderInvoice({ user, order }: { user: SessionUser; order: Order }) {
  const { getAccessToken } = useAuth();
  const { data: lookup } = useQuery({
    queryKey: ['orders', user.id, order.id, 'invoice'],
    queryFn: async () => getOrderInvoice((await getAccessToken()) ?? '', order.id),
    enabled: wasPaid(order),
    retry: false,
    // El worker de billing emite la boleta unos segundos después del pago.
    refetchInterval: (q) => invoiceRefreshInterval(q.state.data, q.state.dataUpdateCount),
  });

  if (!lookup || lookup.kind === 'disabled') return null;

  return (
    <section
      aria-labelledby="titulo-boleta"
      className="flex flex-col gap-3 rounded-card bg-surface p-4 sm:p-6"
    >
      <h2 id="titulo-boleta" className="font-bold">
        Boleta electrónica
      </h2>
      {lookup.kind === 'none' && (
        <p role="status" className="text-sm text-muted">
          Emitiendo tu boleta…
        </p>
      )}
      {lookup.kind === 'error' && (
        <p className="text-sm text-muted">
          No pudimos consultar la boleta. ¿Está encendido el servicio de facturación?
        </p>
      )}
      {lookup.kind === 'invoice' && <InvoiceCard invoice={lookup.invoice} />}
    </section>
  );
}

const BADGE: Record<InvoiceStatus, string> = {
  PENDING: 'bg-sunken text-ink',
  ACCEPTED: 'bg-deal/10 text-ink',
  REJECTED: 'bg-danger/10 text-danger',
};

function InvoiceCard({ invoice }: { invoice: Invoice }) {
  const money = (cents: number) => formatMoney(cents, invoice.currency);
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">Boleta {invoice.documentId}</span>
        <span
          className={`rounded-control px-2 py-0.5 text-xs font-semibold ${BADGE[invoice.status]}`}
        >
          {INVOICE_STATUS_LABELS[invoice.status]}
        </span>
        <span className="text-xs text-muted sm:ml-auto">{formatDate(invoice.issuedAt)}</span>
      </p>

      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Op. gravada</dt>
        <dd className="text-right tabular-nums">{money(invoice.totals.lineExtensionCents)}</dd>
        <dt className="text-muted">IGV (18 %)</dt>
        <dd className="text-right tabular-nums">{money(invoice.totals.taxCents)}</dd>
        <dt className="font-semibold">Total</dt>
        <dd className="text-right font-semibold tabular-nums">
          {money(invoice.totals.payableCents)}
        </dd>
      </dl>

      {invoice.sunat && (
        <p className="text-sm">
          <span className="text-muted">Respuesta de SUNAT:</span> {invoice.sunat.code}{' '}
          {invoice.sunat.message}
        </p>
      )}
      {invoice.status === 'PENDING' && invoice.attempts > 0 && (
        <p className="text-sm text-muted">
          SUNAT no respondió ({invoice.attempts} {invoice.attempts === 1 ? 'intento' : 'intentos'}
          ). Lo volvemos a intentar solos.
        </p>
      )}

      {invoice.xml && <XmlBlock title="Ver XML enviado (UBL 2.1)" xml={invoice.xml} />}
      {invoice.cdrXml && <XmlBlock title="Ver constancia de SUNAT (CDR)" xml={invoice.cdrXml} />}
    </>
  );
}

function XmlBlock({ title, xml }: { title: string; xml: string }) {
  return (
    <details className="rounded-control border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">{title}</summary>
      <pre className="max-h-80 overflow-auto border-t border-line bg-sunken p-3 text-xs">{xml}</pre>
    </details>
  );
}
