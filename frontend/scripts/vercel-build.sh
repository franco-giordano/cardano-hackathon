#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname -- "${BASH_SOURCE[0]}")/.."

aiken_release=v1.1.24
aiken_platform=aiken-x86_64-unknown-linux-musl
aiken_sha256=c378acccdaf9533f3375ea623c948d3dcb21f7e8c5ecbb741162c53653470b13
aiken_tmp=$(mktemp -d)
trap 'rm -rf -- "$aiken_tmp"' EXIT

curl --fail --silent --show-error --location --retry 3 \
  "https://github.com/aiken-lang/aiken/releases/download/$aiken_release/$aiken_platform.tar.gz" \
  --output "$aiken_tmp/aiken.tar.gz"
printf '%s  %s\n' "$aiken_sha256" "$aiken_tmp/aiken.tar.gz" | sha256sum --check
tar -xzf "$aiken_tmp/aiken.tar.gz" -C "$aiken_tmp" "$aiken_platform/aiken"

(
  cd ../on-chain
  "$aiken_tmp/$aiken_platform/aiken" build
)
cp ../on-chain/plutus.json ../blueprint/plutus.json
test -s ../blueprint/plutus.json

npm --prefix ../off-chain run build
npm run build
