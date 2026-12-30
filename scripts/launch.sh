#!/bin/zsh
# Puts hopSOL on mainnet, step by step. Without --live it only shows the cost and sends nothing.
#   scripts/launch.sh [--live] [--cap 10]
# Safe to run again: steps that are done are skipped.
set -e; cd "$(dirname "$0")/.."
LIVE=""; CAP=10; while [ $# -gt 0 ]; do case $1 in --live) LIVE=--live;; --cap) CAP=$2; shift;; *) echo "unknown: $1"; exit 2;; esac; shift; done
export RPC_URL="${RPC_URL:-$(sed -n 's/^RPC_UPSTREAM=//p' web/.env.local | tr -d '\"')}" ADMIN_KEY=.keys/mainnet-admin.json PROGRAM_KEY=.keys/program.json SO=target/launch/hopsol.so
KEEPER=6DwqkGXBDVeXKjGvHxdLtqpjokJD8uxoREoNRoYZMaRX WANT=afbb392e2d8013e0473942ee80e30f1585affcf26961be959f4de90ca0a43b45
[ "$(shasum -a 256 $SO | cut -c1-64)" = $WANT ] || { echo "This is not the file that was tested. Stopping."; exit 1; }
state() { bun -e 'import {Connection,Keypair} from "@solana/web3.js"; import {PROGRAM_DATA,loadVault} from "./sdk/client";
  const c=new Connection(process.env.RPC_URL!,"confirmed"); if((await c.getGenesisHash())!=="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("not mainnet");
  const me=Keypair.fromSecretKey(Uint8Array.from(await Bun.file(process.env.ADMIN_KEY!).json())).publicKey, so=Buffer.from(await Bun.file(process.env.SO!).bytes()), a=await c.getAccountInfo(PROGRAM_DATA), v=a?await loadVault(c):null;
  console.log(a?(a.data.subarray(45,45+so.length).equals(so)?"same":"other"):"none", v?"vault":"novault", v?.vault.pools.length??0, me.toBase58(), (await c.getBalance(me))/1e9);'; }
read PROG VAULT POOLS ME BAL <<< "$(state)"
echo "wallet $ME holds $BAL SOL | program: $PROG | $VAULT | pools: $POOLS"
[ "$PROG" = other ] && { echo "A different program is already there. Stopping."; exit 1; }
if [ -z "$LIVE" ]; then bun scripts/deploy.ts; echo "Nothing was sent. Add --live to launch with a cap of $CAP SOL."; exit 0; fi
[ "$PROG" = none ] && { (( BAL >= 0.17 )) || { echo "Send at least 0.2 SOL to $ME first."; exit 1; }; bun scripts/deploy.ts --live; sleep 15; read PROG VAULT POOLS ME BAL <<< "$(state)"; [ "$PROG" = same ] || { echo "The program on chain is not the tested file. Stopping."; exit 1; }; }
[ "$VAULT" = novault ] && { bun scripts/admin.ts init $KEEPER $ME --live; sleep 5; }
bun scripts/admin.ts cap $CAP --live
bun scripts/admin.ts add-pools --live; sleep 5
state; echo "Launched. New pools wait 24 hours, then deposits open."
