#!/usr/bin/env sh
# Local TLS certificates for Kratos, the bridge and the auth UI.
# WebAuthn rejects IP relying-party IDs, so the stack uses localhost.
# A local CA signs a leaf server certificate; Firefox rejects self-signed
# certificates marked CA:TRUE when used as a server certificate.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
mkdir -p "$here/certs"
ext=$(mktemp)
trap 'rm -f "$ext"' EXIT

openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout "$here/certs/ca-key.pem" \
  -out "$here/certs/ca.pem" \
  -subj "/CN=KasiTek Local Dev CA" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign"

openssl req -newkey rsa:2048 -nodes \
  -keyout "$here/certs/key.pem" \
  -out "$here/certs/server.csr" \
  -subj "/CN=localhost"

cat >"$ext" <<'EOF'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,IP:127.0.0.1
EOF

openssl x509 -req -sha256 -days 365 \
  -in "$here/certs/server.csr" \
  -CA "$here/certs/ca.pem" \
  -CAkey "$here/certs/ca-key.pem" \
  -CAcreateserial \
  -extfile "$ext" \
  -out "$here/certs/cert.pem"

rm -f "$here/certs/server.csr"
chmod 644 "$here/certs/ca.pem" "$here/certs/cert.pem" "$here/certs/key.pem"
chmod 600 "$here/certs/ca-key.pem"
echo "wrote $here/certs/cert.pem and key.pem (CA: $here/certs/ca.pem)"
