import type { BillRegistry } from '../application/ports.js';

/** ADAPTADOR: comprobantes aceptados en memoria. Al reiniciar el simulador, se olvidan. */
export class InMemoryBillRegistry implements BillRegistry {
  private readonly bills = new Map<string, string>();

  has(key: string): boolean {
    return this.bills.has(key);
  }

  add(key: string, cdrXml: string): void {
    this.bills.set(key, cdrXml);
  }

  get size(): number {
    return this.bills.size;
  }
}
