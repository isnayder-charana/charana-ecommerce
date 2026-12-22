/**
 * El CDR (Constancia de Recepción) es la respuesta de SUNAT: un XML UBL
 * "ApplicationResponse" que dice si el comprobante fue aceptado.
 * ResponseCode 0 = aceptado. Este es una versión reducida (el real va firmado).
 */
export function buildCdr(input: {
  documentId: string;
  documentName: string;
  issuerRuc: string;
  now: Date;
}): string {
  const iso = input.now.toISOString();
  const date = iso.slice(0, 10);
  const time = iso.slice(11, 19);
  return `<?xml version="1.0" encoding="UTF-8"?>
<ar:ApplicationResponse xmlns:ar="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>2.0</cbc:UBLVersionID>
  <cbc:CustomizationID>1.0</cbc:CustomizationID>
  <cbc:ID>${input.now.getTime()}</cbc:ID>
  <cbc:IssueDate>${date}</cbc:IssueDate>
  <cbc:IssueTime>${time}</cbc:IssueTime>
  <cbc:ResponseDate>${date}</cbc:ResponseDate>
  <cbc:ResponseTime>${time}</cbc:ResponseTime>
  <cbc:Note>Constancia emitida por el SIMULADOR de SUNAT de CharanaTech (sin validez tributaria)</cbc:Note>
  <cac:ReceiverParty><cac:PartyIdentification><cbc:ID>${input.issuerRuc}</cbc:ID></cac:PartyIdentification></cac:ReceiverParty>
  <cac:DocumentResponse>
    <cac:Response>
      <cbc:ReferenceID>${input.documentId}</cbc:ReferenceID>
      <cbc:ResponseCode>0</cbc:ResponseCode>
      <cbc:Description>La ${input.documentName} numero ${input.documentId}, ha sido aceptada</cbc:Description>
    </cac:Response>
    <cac:DocumentReference><cbc:ID>${input.documentId}</cbc:ID></cac:DocumentReference>
  </cac:DocumentResponse>
</ar:ApplicationResponse>
`;
}
