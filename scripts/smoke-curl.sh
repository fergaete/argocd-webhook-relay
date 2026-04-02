#!/usr/bin/env bash

set -euo pipefail
BASE_URL="${1:-https://your-smee-server.com/hooks/argocd-push}"
if [[ -z "${GITHUB_SECRET:-}" ]]; then
  echo "Define GITHUB_SECRET (mismo valor que en webhook-relay-secrets)." >&2
  exit 1
fi
BODY='{"zen":"curl-smoke","hook_id":1}'
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$GITHUB_SECRET" -binary | xxd -p -c 256)"
curl -sS -w "\nHTTP %{http_code}\n" -X POST "$BASE_URL" \
  -H "Content-Type: application/json" \
  -H "X-GitHub-Event: ping" \
  -H "X-GitHub-Delivery: $(uuidgen 2>/dev/null || echo manual-smoke)" \
  -H "X-Hub-Signature-256: $SIG" \
  -d "$BODY"
