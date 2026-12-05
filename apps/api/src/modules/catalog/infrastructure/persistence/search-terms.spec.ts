import { toSearchTerms } from './prisma-product.repository.js';

describe('toSearchTerms', () => {
  it.each([
    ['Cable USB-C', ['cable', 'usb']],
    ['  audífonos  ', ['audífonos']],
    ['ssd 1tb', ['ssd', '1tb']],
    ['100%_off', ['100', 'off']],
  ])('"%s" → %p', (input, expected) => {
    expect(toSearchTerms(input)).toEqual(expected);
  });

  it.each([undefined, '', 'a b', '-* "+'])('sin palabras útiles (%p) → []', (input) => {
    expect(toSearchTerms(input)).toEqual([]);
  });
});
