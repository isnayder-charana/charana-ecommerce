#!/usr/bin/env bash
# Prueba de punta a punta de la facturación (pasos 44-48), SOLO EN LOCAL:
#   cola SQS → billing emite la boleta → SOAP al simulador de SUNAT → CDR → GET /invoices/{id}
#
# Antes (cada uno en su terminal, desde la raíz del repo):
#   pnpm infra:up                          # PostgreSQL + LocalStack
#   pnpm --filter @charanatech/sunat-simulator dev
#   pnpm --filter @charanatech/billing dev
#
# Uso (Git Bash):
#   scripts/billing-e2e.sh
#
# Deja el mensaje DIRECTO en la cola charanatech-billing (no en el bus de
# EventBridge) para no despertar a los otros workers con un pedido que no existe.
# El camino completo (bus → regla → cola) lo pruebas comprando en la tienda.

set -uo pipefail

BILLING_URL="${BILLING_URL:-http://localhost:8086}"
SUNAT_URL="${SUNAT_URL:-http://localhost:8085/billService}"
# awslocal viene dentro del contenedor de LocalStack: no necesitas el AWS CLI.
AWSLOCAL="${AWSLOCAL:-docker compose exec -T localstack awslocal}"
QUEUE="${BILLING_QUEUE:-charanatech-billing}"
WAIT_SECONDS="${WAIT_SECONDS:-60}"

body_file="$(mktemp)"
trap 'rm -f "$body_file"' EXIT

fail() {
  echo "  FALLA $1" >&2
  [[ -n "${2:-}" ]] && echo "        $2" >&2
  exit 1
}

# Código HTTP en la salida; el cuerpo queda en $body_file.
http() {
  : >"$body_file"
  curl --silent --connect-timeout 5 --max-time 10 \
    --output "$body_file" --write-out '%{http_code}' "$@" 2>/dev/null
  return 0
}

# Lee un campo del JSON de $body_file (con node, que ya tienes; jq no viene en Git Bash).
field() {
  node -e '
    const value = String(process.argv[1]).split(".").reduce((o, k) => o?.[k], JSON.parse(require("fs").readFileSync(process.argv[2], "utf8")));
    console.log(value ?? "");
  ' "$1" "$body_file"
}

echo "1. ¿Está todo encendido?"
[[ "$(http "$SUNAT_URL?wsdl")" == 200 ]] ||
  fail "el simulador de SUNAT no responde en $SUNAT_URL" "pnpm --filter @charanatech/sunat-simulator dev"
echo "  OK    simulador de SUNAT ($SUNAT_URL)"
[[ "$(http "$BILLING_URL/invoices/no-existe")" == 404 ]] ||
  fail "billing no responde en $BILLING_URL" "pnpm --filter @charanatech/billing dev"
echo "  OK    billing ($BILLING_URL)"
queue_url=$($AWSLOCAL sqs get-queue-url --queue-name "$QUEUE" \
  --query QueueUrl --output text 2>/dev/null) ||
  fail "no existe la cola $QUEUE en LocalStack" "reinicia LocalStack: docker compose restart localstack"
echo "  OK    cola $QUEUE"

order_id=$(node -e 'console.log(crypto.randomUUID())')
event_id=$(node -e 'console.log(crypto.randomUUID())')
# Lo mismo que entrega EventBridge a la cola: el sobre con el OrderPaid en "detail".
message=$(
  cat <<JSON
{"version":"0","id":"$event_id","source":"charanatech.orders","detail-type":"OrderPaid","detail":{"id":"$event_id","type":"OrderPaid","occurredAt":"$(date -u +%Y-%m-%dT%H:%M:%SZ)","orderId":"$order_id","customerId":"dev-ana","status":"PAID","total":{"cents":11597,"currency":"USD"},"lines":[{"productId":"p-1","sku":"CT-AUD-001","name":"Audífonos inalámbricos","quantity":1,"unitPriceCents":8999},{"productId":"p-2","sku":"CT-CAB-001","name":"Cable USB-C","quantity":2,"unitPriceCents":1299}]}}
JSON
)

echo
echo "2. Pedido pagado $order_id → cola"
$AWSLOCAL sqs send-message --queue-url "$queue_url" \
  --message-body "$message" >/dev/null || fail "no se pudo enviar el mensaje"
echo "  OK    mensaje enviado"

echo
echo "3. Esperando la boleta (hasta ${WAIT_SECONDS} s)"
status=""
for ((i = 0; i < WAIT_SECONDS; i += 2)); do
  code=$(http "$BILLING_URL/invoices/$order_id")
  if [[ "$code" == 200 ]]; then
    status=$(field status)
    [[ "$status" == ACCEPTED || "$status" == REJECTED ]] && break
  fi
  sleep 2
done
[[ "$status" == ACCEPTED ]] ||
  fail "la boleta no quedó aceptada (estado: ${status:-sin boleta})" "mira la terminal de billing"
document=$(field documentId)
echo "  OK    $document aceptada: $(field sunat.code) $(field sunat.message)"
[[ "$(field totals.payableCents)" == 11597 ]] || fail "el total no es 11597 céntimos"
echo "  OK    total $(field totals.payableCents) = gravada $(field totals.lineExtensionCents) + IGV $(field totals.taxCents)"
[[ -n "$(field cdrXml)" ]] || fail "falta el CDR"
echo "  OK    trae el XML enviado y el CDR de SUNAT"

echo
echo "4. El mismo mensaje otra vez (SQS entrega al menos una vez)"
$AWSLOCAL sqs send-message --queue-url "$queue_url" \
  --message-body "$message" >/dev/null || fail "no se pudo enviar el mensaje"
sleep 5
http "$BILLING_URL/invoices/$order_id" >/dev/null
[[ "$(field documentId)" == "$document" ]] || fail "cambió la boleta: $(field documentId)"
echo "  OK    sigue siendo $document (no se emitió otra)"

echo
echo "Todo bien. Mírala: curl $BILLING_URL/invoices/$order_id"
