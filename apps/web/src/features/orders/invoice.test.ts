import { afterEach, describe, expect, it, vi } from 'vitest';
import { anInvoice, anOrder, jsonResponse } from '@/test/fixtures';
import {
  INVOICE_CHECK_MS,
  invoiceRefreshInterval,
  lookupInvoice,
  MAX_INVOICE_CHECKS,
  wasPaid,
} from './invoice';

const id = anOrder().id;
const billingUrl = 'http://localhost:8086/';

/** 1.ª llamada: la API (el pedido). 2.ª: billing (la boleta). */
function mockFetch(...responses: (Response | Error)[]) {
  const fetchMock = vi.fn(async (_url: URL | string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error('fetch inesperado');
    if (next instanceof Error) throw next;
    return next;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('lookupInvoice', () => {
  it('sin BILLING_URL no pregunta a nadie (así es en Vercel)', async () => {
    const fetchMock = mockFetch();
    expect(await lookupInvoice({ billingUrl: undefined, token: 't', orderId: id })).toEqual({
      kind: 'disabled',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('primero confirma con la API que el pedido es de quien pregunta, luego pide la boleta', async () => {
    const fetchMock = mockFetch(jsonResponse(anOrder()), jsonResponse(anInvoice()));

    expect(await lookupInvoice({ billingUrl, token: 'tok', orderId: id })).toEqual({
      kind: 'invoice',
      invoice: anInvoice(),
    });
    const [apiUrl, apiInit] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(apiUrl)).toMatch(`/orders/${id}`);
    expect(apiInit.headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(`http://localhost:8086/invoices/${id}`);
  });

  it('si el pedido no es suyo (404 de la API), billing ni se entera', async () => {
    const fetchMock = mockFetch(jsonResponse({ code: 'ORDER_NOT_FOUND' }, 404));
    expect(await lookupInvoice({ billingUrl, token: 'tok', orderId: id })).toEqual({
      kind: 'error',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('404 de billing: todavía no hay boleta', async () => {
    mockFetch(jsonResponse(anOrder()), jsonResponse({ code: 'INVOICE_NOT_FOUND' }, 404));
    expect(await lookupInvoice({ billingUrl, token: 'tok', orderId: id })).toEqual({
      kind: 'none',
    });
  });

  it.each([
    ['billing apagado', new TypeError('fetch failed')],
    ['un 500', jsonResponse({ code: 'INTERNAL' }, 500)],
    ['una forma inesperada', jsonResponse({ hola: 1 })],
  ])('error si billing responde %s', async (_name, response) => {
    mockFetch(jsonResponse(anOrder()), response);
    expect(await lookupInvoice({ billingUrl, token: 'tok', orderId: id })).toEqual({
      kind: 'error',
    });
  });

  it.each([
    ['un id con barras', { token: 'tok', orderId: '../admin' }],
    ['sin token', { token: '', orderId: id }],
  ])('rechaza %s sin llamar a nadie', async (_name, input) => {
    const fetchMock = mockFetch();
    expect(await lookupInvoice({ billingUrl, ...input })).toEqual({ kind: 'error' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('invoiceRefreshInterval', () => {
  it('pregunta mientras no hay boleta o sigue PENDING, y con un límite', () => {
    expect(invoiceRefreshInterval({ kind: 'none' }, 0)).toBe(INVOICE_CHECK_MS);
    expect(
      invoiceRefreshInterval({ kind: 'invoice', invoice: anInvoice({ status: 'PENDING' }) }, 3),
    ).toBe(INVOICE_CHECK_MS);
    expect(invoiceRefreshInterval({ kind: 'none' }, MAX_INVOICE_CHECKS)).toBe(false);
    expect(invoiceRefreshInterval({ kind: 'invoice', invoice: anInvoice() }, 0)).toBe(false);
    expect(invoiceRefreshInterval({ kind: 'disabled' }, 0)).toBe(false);
    expect(invoiceRefreshInterval(undefined, 0)).toBe(false);
  });
});

describe('wasPaid', () => {
  it('solo los pedidos que pasaron por Pagado (aunque luego se cancelaran)', () => {
    expect(wasPaid(anOrder())).toBe(false);
    expect(
      wasPaid(
        anOrder({
          history: [
            { status: 'PAID', at: '2026-11-13T23:14:00.000Z' },
            { status: 'CANCELLED', at: '2026-11-13T23:20:00.000Z' },
          ],
        }),
      ),
    ).toBe(true);
  });
});
