#!/usr/bin/env bash
set -euo pipefail
NET=${1:-testnet}
SRC=${2:-default}
WASM=${3:-contracts/voting/target/wasm32-unknown-unknown/release/voting_contract.wasm}
CID=$(stellar contract deploy --wasm "$WASM" --source "$SRC" --network "$NET" | tail -n 1)
node -e "const fs=require('fs');const d=JSON.parse(fs.readFileSync('contracts/deployments.registry.json','utf8'));d[process.argv[1]].voting=process.argv[2];fs.writeFileSync('contracts/deployments.registry.json',JSON.stringify(d,null,2)+'\n')" "$NET" "$CID"
