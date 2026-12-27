'use server';

import { type InvoiceLookup, lookupInvoice } from './invoice';

/**
 * SERVER ACTION: la boleta del pedido. BILLING_URL NO lleva NEXT_PUBLIC_: solo
 * la lee el servidor, y el navegador nunca habla directo con billing.
 */
export async function getOrderInvoice(token: unknown, orderId: unknown): Promise<InvoiceLookup> {
  if (typeof token !== 'string' || typeof orderId !== 'string') return { kind: 'error' };
  return lookupInvoice({ billingUrl: process.env.BILLING_URL, token, orderId });
}
