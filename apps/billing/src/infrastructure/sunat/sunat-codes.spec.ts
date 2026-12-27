import { classifyCdr, classifyFault, codeFromFaultcode } from './sunat-codes.js';

describe('códigos de SUNAT', () => {
  it.each([
    ['1033', 'accepted'],
    ['2000', 'rejected'],
    ['2005', 'rejected'],
    ['3999', 'rejected'],
    ['0102', 'retry'],
    ['0109', 'retry'],
    ['0151', 'retry'],
    ['4000', 'retry'],
  ])('un Fault %s → %s', (code, outcome) => {
    expect(classifyFault(code, 'msg').outcome).toBe(outcome);
  });

  it('1033 es aceptada sin CDR', () => {
    expect(classifyFault('1033', 'ya registrado')).toEqual({
      outcome: 'accepted',
      code: '1033',
      message: 'ya registrado',
      cdrXml: null,
    });
  });

  it.each([
    ['0', 'accepted'],
    ['4001', 'accepted'],
    ['2010', 'rejected'],
    ['98', 'retry'],
  ])('un CDR con código %s → %s', (code, outcome) => {
    expect(classifyCdr(code, 'msg', '<CDR/>').outcome).toBe(outcome);
  });

  it('saca el código del faultcode', () => {
    expect(codeFromFaultcode('soap:Client.2005')).toBe('2005');
    expect(codeFromFaultcode('soap-env:Server.0109')).toBe('0109');
    expect(codeFromFaultcode('soap:Server')).toBeUndefined();
  });
});
