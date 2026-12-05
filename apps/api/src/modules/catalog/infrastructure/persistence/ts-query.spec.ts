import { toTsQuery } from './prisma-product.repository.js';

describe('toTsQuery', () => {
  it.each([
    ['Cable USB-C', 'cable:* & usb:* & c:*'],
    ['  Audífonos  ', 'audifonos:*'],
    ['ssd 1tb', 'ssd:* & 1tb:*'],
    ['batería ñandú', 'bateria:* & nandu:*'],
  ])('"%s" → "%s"', (input, expected) => {
    expect(toTsQuery(input)).toBe(expected);
  });

  it('los operadores de tsquery que escriba el usuario no llegan a la consulta', () => {
    expect(toTsQuery("cable | !usb & (c) <-> 'x':*")).toBe('cable:* & usb:* & c:* & x:*');
  });

  it.each([undefined, '', '   ', '-* "+ % _'])('sin palabras (%p) → null', (input) => {
    expect(toTsQuery(input)).toBeNull();
  });
});
