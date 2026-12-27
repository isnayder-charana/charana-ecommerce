import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ana, fakeAdapter } from '@/features/auth/test-helpers';
import { anInvoice, anOrder } from '@/test/fixtures';
import type { InvoiceLookup } from './invoice';
import { getOrderInvoice } from './invoice.actions';
import { OrderInvoice } from './order-invoice';
import { ordersWrapper } from './test-utils';

// La Server Action corre en el servidor de Next: aquí la reemplazamos.
vi.mock('./invoice.actions', () => ({ getOrderInvoice: vi.fn() }));
const lookup = vi.mocked(getOrderInvoice);

const paid = anOrder({
  status: 'PAID',
  history: [
    { status: 'PENDING_PAYMENT', at: '2026-11-13T23:13:00.000Z' },
    { status: 'PAID', at: '2026-11-13T23:14:00.000Z' },
  ],
});

function renderCard(order = paid) {
  return render(<OrderInvoice user={ana} order={order} />, {
    wrapper: ordersWrapper(fakeAdapter(ana).adapter),
  });
}

beforeEach(() => lookup.mockReset());

describe('Boleta electrónica en el detalle del pedido', () => {
  it('aceptada: número, estado, totales con IGV, respuesta de SUNAT y los dos XML', async () => {
    lookup.mockResolvedValue({ kind: 'invoice', invoice: anInvoice() });
    renderCard();

    expect(await screen.findByText('Boleta B001-00000012')).toBeInTheDocument();
    expect(screen.getByText('Aceptada (SUNAT simulado)')).toBeInTheDocument();
    expect(screen.getByText('$ 152.53')).toBeInTheDocument(); // op. gravada
    expect(screen.getByText('$ 27.45')).toBeInTheDocument(); // IGV
    expect(screen.getByText('$ 179.98')).toBeInTheDocument();
    expect(screen.getByText(/ha sido aceptada/)).toBeInTheDocument();

    await userEvent.click(screen.getByText('Ver constancia de SUNAT (CDR)'));
    expect(screen.getByText('<ApplicationResponse>…</ApplicationResponse>')).toBeVisible();
    expect(screen.getByText('Ver XML enviado (UBL 2.1)')).toBeInTheDocument();
    expect(lookup).toHaveBeenCalledWith(expect.any(String), paid.id);
  });

  it('sin BILLING_URL (Vercel) no muestra nada', async () => {
    lookup.mockResolvedValue({ kind: 'disabled' });
    const { container } = renderCard();
    await waitFor(() => expect(lookup).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('un pedido sin pagar no tiene boleta: ni pregunta', () => {
    const { container } = renderCard(anOrder());
    expect(lookup).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it.each<[string, InvoiceLookup, RegExp]>([
    ['todavía no existe', { kind: 'none' }, /Emitiendo tu boleta/],
    ['billing no responde', { kind: 'error' }, /No pudimos consultar la boleta/],
    [
      'SUNAT no respondió',
      {
        kind: 'invoice',
        invoice: anInvoice({
          status: 'PENDING',
          attempts: 2,
          sunat: null,
          xml: null,
          cdrXml: null,
        }),
      },
      /SUNAT no respondió \(2 intentos\)/,
    ],
    [
      'rechazada',
      {
        kind: 'invoice',
        invoice: anInvoice({
          status: 'REJECTED',
          sunat: { code: '2001', message: 'RUC no existe' },
          cdrXml: null,
        }),
      },
      /Rechazada por SUNAT/,
    ],
  ])('%s', async (_name, result, text) => {
    lookup.mockResolvedValue(result);
    renderCard();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('un solo intento fallido se dice en singular', async () => {
    lookup.mockResolvedValue({
      kind: 'invoice',
      invoice: anInvoice({ status: 'PENDING', attempts: 1, sunat: null }),
    });
    renderCard();
    expect(await screen.findByText(/\(1 intento\)/)).toBeInTheDocument();
  });
});
